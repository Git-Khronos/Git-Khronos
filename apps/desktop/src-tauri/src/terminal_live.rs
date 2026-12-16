//! Optional live terminals. A pin identifies a private tmux server, not a command
//! or a renderer-supplied socket. Only an explicit start can create a session.
use crate::{AppError, TerminalInfo, TerminalLaunch, TerminalLaunchSpec};
use git_khronos_git_core::ToolProfile;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, WebviewWindow};

#[derive(Debug, PartialEq, Eq, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum LiveTerminalState {
    Missing,
    Running,
    Attached,
    Unavailable,
}

fn unavailable() -> AppError {
    AppError {
        kind: "liveTerminalUnavailable".into(),
        message: "The private tmux session could not be verified.".into(),
        hint: Some(
            "Check that tmux is installed and retry. A background job may still be running.".into(),
        ),
    }
}

fn root(window: &WebviewWindow, repo_id: &str) -> Result<PathBuf, AppError> {
    if window.label() != "main" {
        return Err(unavailable());
    }
    Ok(crate::repository_session(repo_id, &window.state())?
        .path
        .clone())
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn live_terminal_state(
    repo_id: String,
    pin_id: String,
    window: WebviewWindow,
) -> Result<LiveTerminalState, AppError> {
    let path = root(&window, &repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        Server::for_pin(window.app_handle(), &path, &pin_id)
            .and_then(|server| server.state())
            .unwrap_or(LiveTerminalState::Unavailable)
    })
    .await
    .map_err(crate::background_task_error)
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn end_live_terminal(
    repo_id: String,
    pin_id: String,
    window: WebviewWindow,
) -> Result<(), AppError> {
    let path = root(&window, &repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        Server::for_pin(window.app_handle(), &path, &pin_id)?.end()
    })
    .await
    .map_err(crate::background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
pub async fn set_live_terminal_pinned(
    repo_id: String,
    pin_id: String,
    pinned: bool,
    window: WebviewWindow,
) -> Result<(), AppError> {
    let path = root(&window, &repo_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        Server::for_pin(window.app_handle(), &path, &pin_id)?.pin(pinned)
    })
    .await
    .map_err(crate::background_task_error)?
}

#[tauri::command(rename_all = "camelCase")]
#[specta::specta]
#[allow(clippy::too_many_arguments)]
pub async fn open_live_terminal(
    binary: Option<bool>,
    repo_id: String,
    pin_id: String,
    attach: bool,
    profile: Option<ToolProfile>,
    cwd: Option<String>,
    rows: u16,
    cols: u16,
    request_id: Option<String>,
    window: WebviewWindow,
) -> Result<TerminalInfo, AppError> {
    let app = window.app_handle().clone();
    let path = root(&window, &repo_id)?;
    if request_id.as_ref().is_some_and(|id| id.len() > 64) {
        return Err(unavailable());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let server = Server::for_pin(&app, &path, &pin_id)?;
        let directory = if attach {
            // Profile and stored directory changes must not restart a surviving job.
            server.require_detached()?;
            server.cwd(&path).map(PathBuf::from).unwrap_or(path)
        } else {
            let directory = crate::terminal_directory::resolve(&path, cwd.as_deref())?;
            let program = profile.map_or(TerminalLaunch::Default, TerminalLaunch::Configured);
            let launch = crate::terminal_launch_spec(program, &path)?;
            server.start(launch, &directory, rows, cols)?;
            directory
        };
        // Failure here leaves the started job available to reattach. A retry
        // cannot silently create a second copy, even if the PTY reply was lost.
        crate::open_terminal_pty(
            repo_id,
            rows,
            cols,
            request_id,
            server.client(),
            directory,
            Some(pin_id),
            binary.unwrap_or(false),
            app,
        )
    })
    .await
    .map_err(crate::background_task_error)?
}

pub(super) fn live_cwd(app: &AppHandle, root: &Path, pin_id: &str) -> Option<String> {
    Server::for_pin(app, root, pin_id).ok()?.cwd(root)
}

struct Server {
    tmux: &'static str,
    socket: PathBuf,
    name: String,
}

impl Server {
    fn for_pin(app: &AppHandle, root: &Path, pin_id: &str) -> Result<Self, AppError> {
        let data = app.path().app_local_data_dir().map_err(|_| unavailable())?;
        Self::new(&data, root, pin_id)
    }

    fn new(data: &Path, root: &Path, pin_id: &str) -> Result<Self, AppError> {
        if pin_id.is_empty()
            || pin_id.len() > 128
            || !pin_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
        {
            return Err(unavailable());
        }
        let identity = serde_json::to_string(&(data, root, pin_id)).map_err(|_| unavailable())?;
        let name = git_khronos_git_core::draft_recovery::recovery_text_sha256(&identity)?;
        let (tmux, base) = platform::backend()?;
        Ok(Self {
            tmux,
            socket: base.join(&name),
            name,
        })
    }

    fn args(&self) -> Vec<String> {
        vec![
            "-S".into(),
            self.socket.to_string_lossy().into_owned(),
            "-f".into(),
            "/dev/null".into(),
        ]
    }

    fn client(&self) -> TerminalLaunchSpec {
        let mut arguments = self.args();
        arguments.extend([
            "attach-session".into(),
            "-E".into(),
            "-t".into(),
            format!("={}", self.name),
        ]);
        TerminalLaunchSpec {
            executable: self.tmux.into(),
            arguments,
            label: "Live terminal".into(),
        }
    }

    fn command(&self) -> std::process::Command {
        let mut command = git_khronos_git_core::host_command(self.tmux);
        command
            .args(self.args())
            .env_remove("TMUX")
            .env_remove("TMUX_PANE");
        for key in git_khronos_git_core::GIT_CONTEXT_ENVIRONMENT_VARIABLES {
            command.env_remove(key);
        }
        command
    }

    fn state(&self) -> Result<LiveTerminalState, AppError> {
        if !platform::socket_exists(&self.socket, false)? {
            return Ok(LiveTerminalState::Missing);
        }
        let response = run(self.command().args([
            "list-sessions",
            "-F",
            "#{session_name} #{session_attached}",
        ]))?;
        if !response.0 {
            // tmux can leave its socket inode after the server exits.
            return if platform::stale(&self.socket) {
                Ok(LiveTerminalState::Missing)
            } else {
                Err(unavailable())
            };
        }
        let text = response
            .1
            .strip_prefix(&self.name)
            .and_then(|s| s.strip_prefix(' '))
            .ok_or_else(unavailable)?;
        match text.parse::<u32>().map_err(|_| unavailable())? {
            0 => Ok(LiveTerminalState::Running),
            _ => Ok(LiveTerminalState::Attached),
        }
    }

    fn require_detached(&self) -> Result<(), AppError> {
        match self.state()? {
            LiveTerminalState::Running => Ok(()),
            LiveTerminalState::Missing => Err(AppError {
                kind: "liveTerminalEnded".into(),
                message: "The live session has ended.".into(),
                hint: Some("Start a fresh shell if needed.".into()),
            }),
            _ => Err(unavailable()),
        }
    }

    fn cwd(&self, root: &Path) -> Option<String> {
        if !platform::socket_exists(&self.socket, false).ok()? {
            return None;
        }
        let (ok, cwd) = run(self.command().args([
            "display-message",
            "-p",
            "-t",
            &format!("={}:", self.name),
            "#{pane_current_path}",
        ]))
        .ok()?;
        (ok && Path::new(&cwd).starts_with(root)).then_some(cwd)
    }

    fn end(&self) -> Result<(), AppError> {
        match self.state()? {
            LiveTerminalState::Missing => return Ok(()),
            LiveTerminalState::Attached | LiveTerminalState::Running => (),
            LiveTerminalState::Unavailable => return Err(unavailable()),
        }
        if run(self
            .command()
            .args(["kill-session", "-t", &format!("={}", self.name)]))?
        .0 || self.state()? == LiveTerminalState::Missing
        {
            Ok(())
        } else {
            Err(unavailable())
        }
    }

    fn pin(&self, pinned: bool) -> Result<(), AppError> {
        if self.state()? != LiveTerminalState::Attached {
            return Err(unavailable());
        }
        if run(self.command().args([
            "set-option",
            "-t",
            &format!("={}:", self.name),
            "destroy-unattached",
            if pinned { "off" } else { "on" },
        ]))?
        .0
        {
            Ok(())
        } else {
            Err(unavailable())
        }
    }

    fn start(
        &self,
        launch: TerminalLaunchSpec,
        directory: &Path,
        rows: u16,
        cols: u16,
    ) -> Result<(), AppError> {
        if self.state()? != LiveTerminalState::Missing {
            return Err(unavailable());
        }
        platform::check_program(&launch.executable)?;
        platform::socket_exists(&self.socket, true)?;
        let mut command = self.command();
        command
            .current_dir(directory)
            .env("TERM", "xterm-256color")
            .env("COLORTERM", "truecolor")
            .args([
                "new-session",
                "-d",
                "-s",
                &self.name,
                "-x",
                &cols.max(2).to_string(),
                "-y",
                &rows.max(2).to_string(),
                "--",
            ]);
        // tmux treats a *single* argument as shell text. Ensure even a bare
        // program takes the direct-argv path, not /bin/sh -c.
        if launch.arguments.is_empty() {
            if launch.executable.contains('=') {
                return Err(unavailable());
            }
            command.args(["/usr/bin/env", "--"]);
        }
        for mut arg in std::iter::once(launch.executable).chain(launch.arguments) {
            // A final semicolon separates tmux commands unless escaped.
            if arg.ends_with(';') {
                arg.insert(arg.len() - 1, '\\');
            }
            command.arg(arg);
        }
        // Only these literal separators introduce control commands. Keep our
        // chrome, shortcuts, clipboard, and environment separate from tmux.
        let target = format!("={}:", self.name);
        for (option, value) in [
            ("status", "off"),
            ("prefix", "None"),
            ("update-environment", ""),
        ] {
            command.args([";", "set-option", "-t", &target, option, value]);
        }
        command.args([";", "set-option", "-s", "set-clipboard", "off"]);
        // Never pass -A: a duplicate start must fail rather than attach or replace.
        if !run(&mut command)?.0 {
            return Err(unavailable());
        }
        self.require_detached()
    }
}

// Control commands return only a status, an identity, or a single directory.
// Do not forward profile arguments, pane output, or command diagnostics to logs.
fn run(command: &mut std::process::Command) -> Result<(bool, String), AppError> {
    use std::io::Read;
    use std::process::Stdio;
    use std::time::{Duration, Instant};
    let mut child = command
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| unavailable())?;
    let deadline = Instant::now() + Duration::from_secs(3);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut text = String::new();
                child
                    .stdout
                    .take()
                    .ok_or_else(unavailable)?
                    .take(8193)
                    .read_to_string(&mut text)
                    .map_err(|_| unavailable())?;
                if text.len() > 8192 {
                    return Err(unavailable());
                }
                if text.ends_with('\n') {
                    text.pop();
                }
                return Ok((status.success(), text));
            }
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(5)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(unavailable());
            }
        }
    }
}

#[cfg(any(target_os = "linux", target_os = "macos"))]
mod platform {
    use super::*;
    use std::fs;
    use std::io::ErrorKind;
    use std::os::unix::fs::{DirBuilderExt, FileTypeExt, MetadataExt};

    fn uid() -> u32 {
        // SAFETY: geteuid takes no arguments and has no preconditions.
        #[expect(unsafe_code)]
        unsafe {
            libc::geteuid()
        }
    }

    pub(super) fn backend() -> Result<(&'static str, PathBuf), AppError> {
        #[cfg(target_os = "linux")]
        let candidates = ["/usr/bin/tmux", "/usr/local/bin/tmux"];
        #[cfg(target_os = "macos")]
        let candidates = [
            "/opt/homebrew/bin/tmux",
            "/usr/local/bin/tmux",
            "/usr/bin/tmux",
        ];
        let tmux = candidates
            .into_iter()
            .find(|p| {
                fs::metadata(p).is_ok_and(|meta| {
                    meta.is_file()
                        && meta.mode() & 0o111 != 0
                        && meta.mode() & 0o002 == 0
                        && (meta.uid() == 0 || meta.uid() == uid())
                })
            })
            .ok_or_else(unavailable)?;
        Ok((tmux, PathBuf::from(format!("/tmp/gk-live-v1-{}", uid()))))
    }

    pub(super) fn check_program(program: &str) -> Result<(), AppError> {
        let path = Path::new(program);
        if path.is_absolute()
            && fs::metadata(path).is_ok_and(|m| m.is_file() && m.mode() & 0o111 != 0)
        {
            return Ok(());
        }
        Err(AppError {
            kind: "liveTerminalProgram".into(),
            message: "The selected program is missing or not executable.".into(),
            hint: Some("Check the terminal profile before starting a new session.".into()),
        })
    }

    pub(super) fn socket_exists(path: &Path, create_parent: bool) -> Result<bool, AppError> {
        let base = path.parent().ok_or_else(unavailable)?;
        if create_parent
            && let Err(error) = fs::DirBuilder::new().mode(0o700).create(base)
            && error.kind() != ErrorKind::AlreadyExists
        {
            return Err(unavailable());
        }
        match base.symlink_metadata() {
            Err(e) if e.kind() == ErrorKind::NotFound && !create_parent => return Ok(false),
            Ok(meta) if meta.is_dir() && meta.uid() == uid() && meta.mode() & 0o777 == 0o700 => (),
            _ => return Err(unavailable()),
        }
        match path.symlink_metadata() {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
            Ok(meta) if meta.file_type().is_socket() && meta.uid() == uid() => Ok(true),
            _ => Err(unavailable()),
        }
    }

    pub(super) fn stale(socket: &Path) -> bool {
        std::os::unix::net::UnixStream::connect(socket)
            .is_err_and(|e| matches!(e.kind(), ErrorKind::NotFound | ErrorKind::ConnectionRefused))
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
mod platform {
    use super::*;
    pub(super) fn backend() -> Result<(&'static str, PathBuf), AppError> {
        Err(unavailable())
    }
    pub(super) fn check_program(_: &str) -> Result<(), AppError> {
        Err(unavailable())
    }
    pub(super) fn socket_exists(_: &Path, _: bool) -> Result<bool, AppError> {
        Err(unavailable())
    }
    pub(super) fn stale(_: &Path) -> bool {
        false
    }
}

#[cfg(all(test, any(target_os = "linux", target_os = "macos")))]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::{PermissionsExt, symlink};
    use std::time::{Duration, Instant};

    fn fixture(temp: &Path) -> Server {
        Server {
            tmux: "/usr/bin/tmux",
            socket: temp.join("private/s"),
            name: "owned".into(),
        }
    }

    #[test]
    fn observing_a_lost_session_never_creates_a_directory_or_a_job() {
        let temp = tempfile::tempdir().unwrap();
        let server = fixture(temp.path());
        assert_eq!(server.state().unwrap(), LiveTerminalState::Missing);
        assert!(server.require_detached().is_err());
        assert!(server.pin(true).is_err());
        server.end().unwrap();
        assert!(!server.socket.parent().unwrap().exists());
        let client = server.client();
        assert!(client.arguments.iter().any(|a| a == "attach-session"));
        assert!(
            !client
                .arguments
                .iter()
                .any(|a| a == "new-session" || a == "-A")
        );
        assert!(Server::new(temp.path(), temp.path(), "../escape").is_err());
    }

    #[test]
    fn private_socket_must_be_owned_and_never_resolved_through_a_link() {
        let temp = tempfile::tempdir().unwrap();
        let server = fixture(temp.path());
        let dir = server.socket.parent().unwrap();
        fs::create_dir(dir).unwrap();
        fs::set_permissions(dir, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(server.state().is_err());
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).unwrap();
        let marker = temp.path().join("unrelated");
        fs::write(&marker, b"preserve").unwrap();
        symlink(&marker, &server.socket).unwrap();
        assert!(server.state().is_err());
        assert!(server.end().is_err());
        assert_eq!(fs::read(&marker).unwrap(), b"preserve");
        fs::remove_file(&server.socket).unwrap();
        fs::remove_dir(dir).unwrap();
        symlink(temp.path(), dir).unwrap();
        assert!(server.state().is_err());
    }

    fn wait_for(condition: impl Fn() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !condition() {
            assert!(
                Instant::now() < deadline,
                "timed out waiting for the owned terminal"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn attach_and_probe(server: &Server, directory: &Path, sequence: usize) -> u32 {
        use portable_pty::{CommandBuilder, NativePtySystem, PtySize, PtySystem};
        use std::io::Write;
        server.require_detached().unwrap();
        let launch = server.client();
        let pair = NativePtySystem::default()
            .openpty(PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .unwrap();
        let mut command = CommandBuilder::new(launch.executable);
        command.args(launch.arguments);
        crate::configure_terminal_command(&mut command, directory);
        command.env_remove("TMUX");
        command.env_remove("TMUX_PANE");
        let mut writer = pair.master.take_writer().unwrap();
        let mut client = pair.slave.spawn_command(command).unwrap();
        drop(pair.slave);
        wait_for(|| server.state().unwrap() == LiveTerminalState::Attached);
        assert!(server.require_detached().is_err());
        server.pin(true).unwrap();
        writer.write_all(b"probe\r").unwrap();
        let record = directory.join("probes");
        wait_for(|| fs::read_to_string(&record).is_ok_and(|text| text.lines().count() >= sequence));
        crate::stop_terminal_child(client.as_mut()).unwrap();
        wait_for(|| server.state().unwrap() == LiveTerminalState::Running);
        let text = fs::read_to_string(record).unwrap();
        let entries = text.lines().collect::<Vec<_>>();
        assert_eq!(entries.len(), sequence);
        let (pid, counter) = entries[sequence - 1].split_once(':').unwrap();
        assert_eq!(counter, sequence.to_string());
        pid.parse().unwrap()
    }

    #[test]
    fn owned_tmux_preserves_arguments_and_refuses_duplicate_or_wrong_checkout() {
        if platform::backend().is_err() || !Path::new("/usr/bin/python3").is_file() {
            assert!(
                std::env::var_os("GIT_KHRONOS_REQUIRE_LIVE_FIXTURE").is_none(),
                "The platform check requires a supported tmux and /usr/bin/python3"
            );
            eprintln!("Needs tmux and Python 3 for the live PTY fixture");
            return;
        }
        // The default Darwin temp directory can exceed the Unix socket path limit.
        let temp = tempfile::tempdir_in("/tmp").unwrap();
        let root = temp.path().canonicalize().unwrap();
        let wd = root.join("fixture #{session_name} ;");
        fs::create_dir(&wd).unwrap();
        let mut server = Server::new(&root, &wd, "pin").unwrap();
        let mut linked = Server::new(&root, &root.join("other"), "pin").unwrap();
        assert_ne!(server.name, linked.name);
        assert_ne!(server.name, Server::new(&root, &wd, "second").unwrap().name);
        assert_ne!(server.name, Server::new(&wd, &wd, "pin").unwrap().name);
        // Keep even the production per-user socket directory untouched.
        server.socket = fixture(&root).socket;
        linked.socket = server.socket.clone();
        let expected = [
            "",
            "literal value",
            ";",
            "a;b",
            "double\\;",
            "#{pane_pid}",
            "line\nbreak",
        ];
        let recorder = concat!(
            "import json,os,signal,sys\n",
            "signal.alarm(40)\n",
            "with open('argv','x') as out: print(json.dumps(sys.argv[1:]),file=out)\n",
            "for index,line in enumerate(sys.stdin,1):\n",
            "    if line.strip() != 'probe': sys.exit(1)\n",
            "    with open('probes','a') as out: print(f'{os.getpid()}:{index}',file=out)\n",
        );
        let launch = || TerminalLaunchSpec {
            executable: "/usr/bin/python3".into(),
            arguments: ["-I", "-c", recorder]
                .into_iter()
                .chain(expected)
                .map(str::to_owned)
                .collect(),
            label: "owned".into(),
        };
        server.start(launch(), &wd, 24, 80).unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        let args = loop {
            if let Some(args) = fs::read(wd.join("argv"))
                .ok()
                .and_then(|b| serde_json::from_slice::<Vec<String>>(&b).ok())
            {
                break args;
            }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(10));
        };
        assert_eq!(args, expected);
        for (key, value) in [
            ("set-clipboard", "off"),
            ("update-environment", ""),
            ("prefix", "None"),
            ("status", "off"),
        ] {
            let (ok, output) = run(server.command().args([
                "show-options",
                "-v",
                "-t",
                &format!("={}:", server.name),
                key,
            ]))
            .unwrap();
            assert!(ok);
            assert_eq!(output, value, "{key}");
        }
        assert_eq!(server.state().unwrap(), LiveTerminalState::Running);
        assert_eq!(server.cwd(&root).as_deref(), wd.to_str());
        assert!(server.cwd(&root.join("other")).is_none());
        assert!(server.start(launch(), &wd, 24, 80).is_err());
        assert!(linked.end().is_err());
        assert!(linked.require_detached().is_err());
        let first = attach_and_probe(&server, &wd, 1);
        // Recreate the client from checkout and pin only, not a retained PTY.
        let mut restored = Server::new(&root, &wd, "pin").unwrap();
        restored.socket = fixture(&root).socket;
        assert_eq!(attach_and_probe(&restored, &wd, 2), first);
        restored.end().unwrap();
        server.end().unwrap();
        assert_eq!(server.state().unwrap(), LiveTerminalState::Missing);
    }
}
