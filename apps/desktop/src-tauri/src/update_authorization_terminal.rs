//! WSL terminal transport for the OS-owned polkit authorization prompt.
//! The renderer never provides commands, paths, passwords, or installer results.
use std::{
    ffi::OsStr,
    io::{self, IsTerminal, Read, Write},
    os::fd::AsRawFd,
    os::unix::{
        ffi::{OsStrExt, OsStringExt},
        fs::{FileTypeExt, MetadataExt},
        net::{UnixListener, UnixStream},
        process::{CommandExt, ExitStatusExt},
    },
    path::{Path, PathBuf},
    process::{Child, Command, ExitStatus, Stdio},
    thread,
    time::{Duration, Instant},
};

const HELPER: &str = "--owned-update-authorization-terminal";
pub(crate) const TERMINAL: &str = "/usr/bin/x-terminal-emulator";
pub(crate) const AGENT: &str = "/usr/bin/pkttyagent";
const MAX_PACKAGE_PATH: usize = 4096;
const AGENT_REGISTERED: [u8; 2] = [4, 0];

fn terminal_command(executable: &Path, socket: &Path) -> Command {
    let mut command = Command::new(TERMINAL);
    command
        .arg("-e")
        .arg(executable)
        .arg(HELPER)
        .arg(socket)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    command
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TerminalBackend {
    Configured,
    WslgX11,
}

fn local_x11_socket(display: &str) -> Option<PathBuf> {
    let display = display.strip_prefix(':')?;
    let (number, screen) = display.split_once('.').unwrap_or((display, "0"));
    let number = number.parse::<u16>().ok()?;
    screen.parse::<u16>().ok()?;
    Some(PathBuf::from(format!("/tmp/.X11-unix/X{number}")))
}

fn preferred_terminal_backend() -> TerminalBackend {
    let alacritty = std::fs::canonicalize(TERMINAL)
        .ok()
        .is_some_and(|path| path.file_name() == Some(OsStr::new("alacritty")));
    let local_x11 = std::env::var("DISPLAY")
        .ok()
        .and_then(|display| local_x11_socket(&display))
        .and_then(|socket| std::fs::metadata(socket).ok())
        .is_some_and(|entry| entry.file_type().is_socket());
    if alacritty && local_x11 && Path::new("/mnt/wslg").is_dir() {
        TerminalBackend::WslgX11
    } else {
        TerminalBackend::Configured
    }
}

fn select_backend(command: &mut Command, backend: TerminalBackend) {
    if backend == TerminalBackend::WslgX11 {
        // The WSLg Wayland connection can disappear in the authorization
        // terminal even while the desktop app stays open. Prefer the local
        // XWayland bridge for this Alacritty process only.
        command
            .env_remove("WAYLAND_DISPLAY")
            .env_remove("WAYLAND_SOCKET")
            .env("WINIT_UNIX_BACKEND", "x11");
    }
}

fn package_command(package: &Path) -> Option<Command> {
    let mut command = Command::new("/usr/bin/pkexec");
    command.arg("--disable-internal-agent").stdin(Stdio::null());
    match package.file_name()?.as_encoded_bytes() {
        b"package.deb" => command.args(["/usr/bin/dpkg", "--refuse-downgrade", "-i"]),
        b"package.rpm" => command.args(["/usr/bin/rpm", "-U"]),
        _ => return None,
    };
    command.arg(package);
    Some(command)
}

#[expect(
    unsafe_code,
    reason = "read kernel credentials for the connected socket"
)]
fn same_app_peer(stream: &UnixStream) -> io::Result<bool> {
    let mut credentials = std::mem::MaybeUninit::<libc::ucred>::uninit();
    let mut size = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
    // SO_PEERCRED reports the kernel-authenticated Unix socket peer.
    let result = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            credentials.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if result != 0 {
        return Err(io::Error::last_os_error());
    }
    if size as usize != std::mem::size_of::<libc::ucred>() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let credentials = unsafe { credentials.assume_init() };
    if credentials.uid != crate::effective_uid() || credentials.pid <= 0 {
        return Ok(false);
    }
    let local = std::fs::metadata("/proc/self/exe")?;
    let peer = std::fs::metadata(format!("/proc/{}/exe", credentials.pid))?;
    Ok(local.dev() == peer.dev() && local.ino() == peer.ino())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TerminalStage {
    Setup,
    Launch,
    Connect,
    Dispatch,
    Reply,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum HelperReply {
    Exit(u8),
    AgentRegistrationFailed,
    InstallerLaunchFailed,
    InstallerInterrupted,
}

impl HelperReply {
    fn encode(self) -> [u8; 2] {
        match self {
            Self::Exit(code) => [0, code],
            Self::AgentRegistrationFailed => [1, 0],
            Self::InstallerLaunchFailed => [2, 0],
            Self::InstallerInterrupted => [3, 0],
        }
    }

    fn read(stream: &mut impl Read, mut progress: impl FnMut(&'static str)) -> io::Result<Self> {
        let mut frame = [0; 2];
        stream.read_exact(&mut frame)?;
        if frame == AGENT_REGISTERED {
            progress("WSL polkit agent registered; waiting for authorization or the installer");
            stream.read_exact(&mut frame)?;
        }
        match frame {
            [0, code] => Ok(Self::Exit(code)),
            [1, 0] => Ok(Self::AgentRegistrationFailed),
            [2, 0] => Ok(Self::InstallerLaunchFailed),
            [3, 0] => Ok(Self::InstallerInterrupted),
            _ => Err(io::ErrorKind::InvalidData.into()),
        }
    }

    fn result(self) -> (io::Result<ExitStatus>, String) {
        let (status, diagnostic) = match self {
            Self::Exit(code) => (
                Ok(ExitStatus::from_raw(i32::from(code) << 8)),
                format!("System installer returned exit status {code}"),
            ),
            Self::AgentRegistrationFailed => (
                Ok(ExitStatus::from_raw(127 << 8)),
                "WSL terminal opened, but polkit agent registration failed".into(),
            ),
            Self::InstallerLaunchFailed => (
                Err(io::ErrorKind::Other.into()),
                "WSL polkit agent registered, but the installer process could not start".into(),
            ),
            Self::InstallerInterrupted => (
                Err(io::ErrorKind::Other.into()),
                "The installer process ended without an exit code".into(),
            ),
        };
        (status, diagnostic)
    }
}

fn dispatch_in_terminal(
    package: &Path,
    backend: TerminalBackend,
    mut progress: impl FnMut(&'static str),
) -> Result<HelperReply, (TerminalStage, io::Error)> {
    let setup = |error| (TerminalStage::Setup, error);
    let connect = |error| (TerminalStage::Connect, error);
    let dispatch = |error| (TerminalStage::Dispatch, error);
    let directory = tempfile::tempdir().map_err(setup)?;
    let socket = directory.path().join("authorization");
    let listener = UnixListener::bind(&socket).map_err(setup)?;
    listener.set_nonblocking(true).map_err(setup)?;
    let executable = std::env::current_exe().map_err(setup)?;
    progress(match backend {
        TerminalBackend::Configured => "Launching the WSL authorization terminal",
        TerminalBackend::WslgX11 => "Launching the WSL authorization terminal through local X11",
    });
    let mut command = terminal_command(&executable, &socket);
    select_backend(&mut command, backend);
    let mut terminal = command
        .spawn()
        .map_err(|error| (TerminalStage::Launch, error))?;
    // The terminal may delegate to a GUI server and exit before the helper
    // connects. Reap the launcher without using its status as installer proof.
    thread::spawn(move || {
        let _ = terminal.wait();
    });
    let connect_seconds = if backend == TerminalBackend::WslgX11 {
        4
    } else {
        8
    };
    let deadline = Instant::now() + Duration::from_secs(connect_seconds);
    let mut stream = loop {
        match listener.accept() {
            Ok((stream, _)) if same_app_peer(&stream).unwrap_or(false) => break stream,
            Ok(_) => {
                if Instant::now() >= deadline {
                    return Err(connect(io::ErrorKind::NotFound.into()));
                }
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                if Instant::now() >= deadline {
                    // A late helper never gets a package path and cannot install.
                    return Err(connect(io::Error::new(
                        io::ErrorKind::NotFound,
                        "The authorization window did not connect.",
                    )));
                }
                thread::sleep(Duration::from_millis(25));
            }
            Err(error) => return Err(connect(error)),
        }
    };
    progress("Trusted WSL authorization helper connected");
    let bytes = package.as_os_str().as_bytes();
    if bytes.len() > MAX_PACKAGE_PATH {
        return Err(dispatch(io::ErrorKind::InvalidInput.into()));
    }
    stream
        .set_write_timeout(Some(Duration::from_secs(2)))
        .map_err(dispatch)?;
    stream
        .write_all(&(bytes.len() as u32).to_be_bytes())
        .map_err(dispatch)?;
    stream.write_all(bytes).map_err(dispatch)?;
    drop(listener);
    // The user may take time to authorize. Disconnecting after dispatch
    // is uncertain unless the package database proves the installed version.
    HelperReply::read(&mut stream, progress).map_err(|error| (TerminalStage::Reply, error))
}

fn with_terminal_fallback<T, E>(
    preferred: TerminalBackend,
    mut dispatch: impl FnMut(TerminalBackend) -> Result<T, (TerminalStage, E)>,
) -> Result<T, (TerminalStage, E)> {
    match dispatch(preferred) {
        Err((TerminalStage::Launch | TerminalStage::Connect, _))
            if preferred == TerminalBackend::WslgX11 =>
        {
            // The first listener and its private socket have been dropped.
            // No trusted helper connected, so that attempt never received a
            // path. Never try another terminal after connecting or dispatch.
            dispatch(TerminalBackend::Configured)
        }
        result => result,
    }
}

pub(crate) fn install(
    package: &Path,
    mut progress: impl FnMut(&'static str),
) -> (io::Result<ExitStatus>, String) {
    let preferred = preferred_terminal_backend();
    match with_terminal_fallback(preferred, |backend| {
        if preferred != backend {
            progress(
                "No authorization helper connected through X11; trying the configured display",
            );
        }
        dispatch_in_terminal(package, backend, &mut progress)
    }) {
        Ok(reply) => reply.result(),
        Err((stage, error)) => {
            let diagnostic = match stage {
                TerminalStage::Setup => "Could not prepare WSL authorization handoff",
                TerminalStage::Launch => "Could not launch the WSL authorization terminal",
                TerminalStage::Connect => {
                    "The WSL authorization helper did not establish a trusted connection"
                }
                TerminalStage::Dispatch => {
                    "Could not deliver the update request to the WSL authorization helper"
                }
                TerminalStage::Reply => {
                    "The WSL authorization helper did not return a valid installer result"
                }
            };
            (Err(error), diagnostic.into())
        }
    }
}

struct TerminalAgent(Child);

impl Drop for TerminalAgent {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn self_process_identity() -> io::Result<String> {
    let stat = std::fs::read_to_string("/proc/self/stat")?;
    let start = stat
        .rsplit_once(") ")
        .and_then(|(_, fields)| fields.split_whitespace().nth(19))
        .and_then(|field| field.parse::<u64>().ok())
        .filter(|start| *start != 0)
        .ok_or(io::ErrorKind::InvalidData)?;
    Ok(format!("{},{start}", std::process::id()))
}

#[expect(unsafe_code, reason = "configure the authorization child before exec")]
fn start_agent() -> io::Result<TerminalAgent> {
    let (mut signal, child_signal) = UnixStream::pair()?;
    signal.set_read_timeout(Some(Duration::from_secs(4)))?;
    let fd = child_signal.as_raw_fd();
    let mut command = Command::new(AGENT);
    command.args([
        "--process",
        &self_process_identity()?,
        "--notify-fd",
        &fd.to_string(),
    ]);
    // Only this child inherits the registration endpoint. No credentials or
    // terminal data ever travel over the socket.
    unsafe {
        command.pre_exec(move || {
            let flags = libc::fcntl(fd, libc::F_GETFD);
            if flags < 0 || libc::fcntl(fd, libc::F_SETFD, flags & !libc::FD_CLOEXEC) < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    let mut agent = TerminalAgent(command.spawn()?);
    drop(child_signal);
    if signal.read(&mut [0])? != 0 || agent.0.try_wait()?.is_some() {
        return Err(io::ErrorKind::NotConnected.into());
    }
    Ok(agent)
}

fn run_helper(socket: &Path) -> io::Result<()> {
    if !io::stdin().is_terminal() || !io::stderr().is_terminal() {
        return Err(io::ErrorKind::NotConnected.into());
    }
    let mut stream = UnixStream::connect(socket)?;
    if !same_app_peer(&stream)? {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    stream.set_read_timeout(Some(Duration::from_secs(4)))?;
    let mut len = [0; 4];
    stream.read_exact(&mut len)?;
    let len = u32::from_be_bytes(len) as usize;
    if len == 0 || len > MAX_PACKAGE_PATH {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut bytes = vec![0; len];
    stream.read_exact(&mut bytes)?;
    let path = PathBuf::from(std::ffi::OsString::from_vec(bytes));
    if !path.is_absolute() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut command = package_command(&path).ok_or(io::ErrorKind::InvalidData)?;
    // Use an explicitly registered process agent. pkexec's internal fallback
    // may display a prompt but cannot complete authorization outside a
    // desktop login session on affected polkit versions.
    let _agent = match start_agent() {
        Ok(agent) => agent,
        Err(_) => {
            eprintln!("The system authentication agent could not register for this update.");
            return stream.write_all(&HelperReply::AgentRegistrationFailed.encode());
        }
    };
    stream.write_all(&AGENT_REGISTERED)?;
    let reply = match command.status() {
        Ok(status) => status
            .code()
            .and_then(|code| u8::try_from(code).ok())
            .map_or(HelperReply::InstallerInterrupted, HelperReply::Exit),
        Err(_) => HelperReply::InstallerLaunchFailed,
    };
    stream.write_all(&reply.encode())
}

pub fn helper_entry() -> Option<i32> {
    let mut args = std::env::args_os().skip(1);
    if args.next()?.as_os_str() != OsStr::new(HELPER) {
        return None;
    }
    let Some(socket) = args.next().filter(|_| args.next().is_none()) else {
        return Some(2);
    };
    Some(match run_helper(Path::new(&socket)) {
        Ok(()) => 0,
        Err(_) => {
            eprintln!(
                "The Git Khronos authorization window could not complete the update request."
            );
            1
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn application_update_x11_override_only_accepts_a_local_display_and_changes_its_child() {
        assert_eq!(
            local_x11_socket(":0.1").as_deref(),
            Some(Path::new("/tmp/.X11-unix/X0")),
        );
        for invalid in ["", "remote:0", ":../name", ":2.screen", ":0.0.0"] {
            assert!(local_x11_socket(invalid).is_none());
        }
        let mut launcher =
            terminal_command(Path::new("/private/app"), Path::new("/private/socket"));
        select_backend(&mut launcher, TerminalBackend::Configured);
        assert_eq!(launcher.get_envs().count(), 0);
        select_backend(&mut launcher, TerminalBackend::WslgX11);
        let vars = launcher
            .get_envs()
            .collect::<std::collections::BTreeMap<_, _>>();
        assert_eq!(vars.get(OsStr::new("WAYLAND_DISPLAY")), Some(&None));
        assert_eq!(vars.get(OsStr::new("WAYLAND_SOCKET")), Some(&None));
        assert_eq!(
            vars.get(OsStr::new("WINIT_UNIX_BACKEND")),
            Some(&Some(OsStr::new("x11")))
        );
        assert_eq!(vars.len(), 3);
    }

    #[test]
    fn application_update_terminal_fallback_cannot_replay_a_dispatched_installer() {
        for stage in [
            TerminalStage::Setup,
            TerminalStage::Launch,
            TerminalStage::Connect,
            TerminalStage::Dispatch,
            TerminalStage::Reply,
        ] {
            let mut tried = Vec::new();
            let result = with_terminal_fallback(TerminalBackend::WslgX11, |backend| {
                tried.push(backend);
                if backend == TerminalBackend::WslgX11 {
                    Err((stage, ()))
                } else {
                    Ok(7)
                }
            });
            if matches!(stage, TerminalStage::Launch | TerminalStage::Connect) {
                assert_eq!(
                    tried,
                    [TerminalBackend::WslgX11, TerminalBackend::Configured]
                );
                assert_eq!(result, Ok(7));
            } else {
                assert_eq!(tried, [TerminalBackend::WslgX11]);
                assert_eq!(result, Err((stage, ())));
            }
        }
        let mut calls = 0;
        let result = with_terminal_fallback(TerminalBackend::Configured, |_| {
            calls += 1;
            Err::<(), _>((TerminalStage::Connect, ()))
        });
        assert_eq!(calls, 1);
        assert_eq!(result, Err((TerminalStage::Connect, ())));
    }

    #[test]
    fn application_update_terminal_reply_distinguishes_agent_launch_and_exit() {
        for reply in [
            HelperReply::AgentRegistrationFailed,
            HelperReply::InstallerLaunchFailed,
            HelperReply::InstallerInterrupted,
            HelperReply::Exit(0),
            HelperReply::Exit(1),
            HelperReply::Exit(127),
        ] {
            assert_eq!(
                HelperReply::read(&mut &reply.encode()[..], |_| {}).unwrap(),
                reply
            );
        }
        assert_eq!(
            HelperReply::read(&mut &[1_u8][..], |_| {})
                .unwrap_err()
                .kind(),
            io::ErrorKind::UnexpectedEof
        );
        assert_eq!(
            HelperReply::read(&mut &[1_u8, 9][..], |_| {})
                .unwrap_err()
                .kind(),
            io::ErrorKind::InvalidData
        );

        let (status, diagnostic) = HelperReply::AgentRegistrationFailed.result();
        assert_eq!(status.unwrap().code(), Some(127));
        assert!(diagnostic.contains("agent registration failed"));
        let (status, diagnostic) = HelperReply::InstallerLaunchFailed.result();
        assert!(status.is_err());
        assert!(diagnostic.contains("installer process could not start"));
        let (status, diagnostic) = HelperReply::Exit(1).result();
        assert_eq!(status.unwrap().code(), Some(1));
        assert_eq!(diagnostic, "System installer returned exit status 1");
    }

    #[test]
    fn application_update_terminal_progress_is_not_an_installer_result() {
        let mut stages = Vec::new();
        let frames = [AGENT_REGISTERED, HelperReply::Exit(0).encode()].concat();
        let outcome =
            HelperReply::read(&mut frames.as_slice(), |stage| stages.push(stage)).unwrap();
        assert_eq!(outcome, HelperReply::Exit(0));
        assert_eq!(stages.len(), 1);
        assert!(stages[0].contains("waiting for authorization"));
        assert_eq!(
            HelperReply::read(&mut AGENT_REGISTERED.as_slice(), |_| {})
                .unwrap_err()
                .kind(),
            io::ErrorKind::UnexpectedEof,
        );
    }

    #[test]
    fn application_update_authorization_terminal_validates_kernel_peer_credentials() {
        let (left, right) = UnixStream::pair().unwrap();
        assert!(same_app_peer(&left).unwrap());
        assert!(same_app_peer(&right).unwrap());
    }

    #[test]
    fn application_update_authorization_terminal_passes_literal_paths_without_a_shell() {
        let executable = Path::new("/test/app 'quoted' $(unexpanded)");
        let socket = Path::new("/test/private socket");
        let launcher = terminal_command(executable, socket);
        assert_eq!(launcher.get_program(), TERMINAL);
        assert_eq!(
            launcher.get_args().collect::<Vec<_>>(),
            [
                OsStr::new("-e"),
                executable.as_os_str(),
                OsStr::new(HELPER),
                socket.as_os_str()
            ]
        );
        let package = Path::new("/private path/package.deb");
        let command = package_command(package).unwrap();
        assert_eq!(command.get_program(), "/usr/bin/pkexec");
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                OsStr::new("--disable-internal-agent"),
                OsStr::new("/usr/bin/dpkg"),
                OsStr::new("--refuse-downgrade"),
                OsStr::new("-i"),
                package.as_os_str()
            ]
        );
        assert!(package_command(Path::new("/private/other.deb")).is_none());
    }
}
