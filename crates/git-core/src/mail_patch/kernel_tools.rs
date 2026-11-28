//! Explicit, bounded execution of a trusted checkout's Linux kernel helpers.
use super::{
    AppError, CancellationToken, Command, Duration, MailPatchRequest, MailPatchWhitespaceReport,
    Path, PrivateMailFile, StderrCapture, Stdio, Write, capture_cancellable_command,
    configure_process_tree, ensure_success, fs, git_cancellation, io_error, refused,
    reviewed_series, submission_messages, valid_bare_address, without_lazy_fetch,
};
use std::collections::HashSet;

#[derive(Debug, serde::Serialize, specta::Type)]
pub struct KernelMailRecipientSuggestions {
    pub report: String,
    pub addresses: Vec<String>,
}

fn suggested_mailbox(line: &str) -> Option<&str> {
    let line = line.trim();
    let (address, suffix) = if let Some((name, mailbox)) = line.split_once('<') {
        if name.contains('>') {
            return None;
        }
        mailbox.split_once('>')?
    } else if let Some((mailbox, suffix)) = line.split_once(char::is_whitespace) {
        (mailbox, suffix)
    } else {
        (line, "")
    };
    let suffix = suffix.trim();
    (valid_bare_address(address)
        && (suffix.is_empty() || (suffix.starts_with('(') && suffix.ends_with(')'))))
    .then_some(address)
}

#[derive(Clone, Copy)]
enum KernelPatchTool {
    Checkpatch,
    Maintainers,
}

impl KernelPatchTool {
    fn script(self) -> &'static str {
        match self {
            Self::Checkpatch => "checkpatch.pl",
            Self::Maintainers => "get_maintainer.pl",
        }
    }

    fn args(self) -> &'static [&'static str] {
        match self {
            Self::Checkpatch => &[
                "--no-tree",
                "--no-fix",
                "--no-fix-inplace",
                "--patch",
                "--show-types",
                "--color=never",
            ],
            Self::Maintainers => &[
                "--email",
                "--nointeractive",
                "--nogit",
                "--nogit-fallback",
                "--nogit-blame",
                "--nofixes",
                "--remove-duplicates",
                "--multiline",
                "--norolestats",
                "--roles",
            ],
        }
    }
}

/// Run the checkout's own Perl checker only after explicit user approval.
pub fn check_kernel_mail_patches(
    path: &Path,
    request: &MailPatchRequest,
    trust_checkout: bool,
) -> Result<MailPatchWhitespaceReport, AppError> {
    run_kernel_patch_tool(path, request, trust_checkout, KernelPatchTool::Checkpatch)
        .map(|(report, _)| report)
}

/// Return review-only suggestions; no addresses are applied to any messages.
pub fn suggest_kernel_mail_recipients(
    path: &Path,
    request: &MailPatchRequest,
    trust_checkout: bool,
) -> Result<KernelMailRecipientSuggestions, AppError> {
    let (report, addresses) =
        run_kernel_patch_tool(path, request, trust_checkout, KernelPatchTool::Maintainers)?;
    Ok(KernelMailRecipientSuggestions {
        report: report.findings,
        addresses,
    })
}

fn run_kernel_patch_tool(
    path: &Path,
    request: &MailPatchRequest,
    trust_checkout: bool,
    tool: KernelPatchTool,
) -> Result<(MailPatchWhitespaceReport, Vec<String>), AppError> {
    if !trust_checkout {
        return Err(refused(format!(
            "Confirm that you trust this checkout before executing its {} script.",
            tool.script()
        )));
    }
    if request.submission_version.is_none() {
        return Err(refused(
            "Review an email submission series before running a kernel patch tool.",
        ));
    }
    git_cancellation::inspect_within(Duration::from_secs(30), || {
        without_lazy_fetch(|| {
            let root = fs::canonicalize(path).map_err(io_error)?;
            let scripts = root.join("scripts");
            let script = scripts.join(tool.script());
            let own_entry = |path: &Path, directory: bool| {
                fs::symlink_metadata(path).is_ok_and(|entry| {
                    if directory {
                        entry.is_dir()
                    } else {
                        entry.is_file()
                    }
                })
            };
            if !own_entry(&root.join("MAINTAINERS"), false)
                || !own_entry(&root.join("Kconfig"), false)
                || !own_entry(&scripts, true)
                || !own_entry(&script, false)
            {
                return Err(refused(format!(
                    "This tool requires a Linux kernel checkout with a regular scripts/{} file.",
                    tool.script()
                )));
            }
            let series = reviewed_series(path, request)?;
            let messages = submission_messages(&series);
            let cover = usize::from(request.cover_letter.is_some());
            if messages.len() != cover + request.oids.len() {
                return Err(refused(
                    "The reviewed mailbox did not contain the expected patch messages.",
                ));
            }
            let mut findings = String::new();
            let mut addresses = Vec::new();
            let mut seen = HashSet::new();
            let mut clean = true;
            for (index, message) in messages.iter().skip(cover).enumerate() {
                git_cancellation::inspection_checkpoint()?;
                let (input, mut file) = PrivateMailFile::allocate()?;
                file.write_all(message).map_err(io_error)?;
                drop(file);
                let mut command = Command::new("perl");
                command
                    .current_dir(&root)
                    .arg(&script)
                    .args(tool.args())
                    .arg(&input.0)
                    .env_remove("PERL5OPT")
                    .env_remove("PERL5LIB")
                    .env("GIT_TERMINAL_PROMPT", "0")
                    .env("GIT_NO_LAZY_FETCH", "1")
                    .env("GIT_ALLOW_PROTOCOL", "")
                    .stdin(Stdio::null())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::piped());
                configure_process_tree(&mut command);
                let captured = capture_cancellable_command(
                    command,
                    &CancellationToken::default(),
                    Some(64 * 1024),
                    StderrCapture::Limited(16 * 1024),
                )
                .map_err(|error| {
                    if error.kind == "gitUnavailable" {
                        AppError::new(
                            "kernelPatchToolUnavailable",
                            "Could not start Perl for the kernel patch tool.",
                            Some("Install Perl and ensure it is on PATH."),
                        )
                    } else {
                        error
                    }
                })?;
                if captured.truncated {
                    return Err(refused(
                        "Kernel patch tool output exceeded the display limit. Review and check a smaller series.",
                    ));
                }
                let output = captured.output;
                if !output.status.success()
                    && !(matches!(tool, KernelPatchTool::Checkpatch)
                        && output.status.code() == Some(1))
                {
                    ensure_success("run the kernel patch tool", &output)?;
                }
                let patch_clean = output.status.success();
                let stdout = String::from_utf8_lossy(&output.stdout);
                if matches!(tool, KernelPatchTool::Maintainers) {
                    for address in stdout.lines().filter_map(suggested_mailbox) {
                        if seen.insert(address.to_ascii_lowercase()) {
                            addresses.push(address.to_owned());
                        }
                    }
                }
                clean &= patch_clean;
                if !patch_clean
                    || !output.stderr.is_empty()
                    || matches!(tool, KernelPatchTool::Maintainers)
                {
                    use std::fmt::Write as _;
                    let _ = writeln!(
                        findings,
                        "Patch {}/{} ({})",
                        index + 1,
                        request.oids.len(),
                        request.oids[index]
                    );
                    if output.stdout.is_empty() && matches!(tool, KernelPatchTool::Maintainers) {
                        findings.push_str("No recipients suggested. Check MAINTAINERS and the subsystem instructions.\n");
                    }
                    findings.push_str(&stdout);
                    findings.push_str(&String::from_utf8_lossy(&output.stderr));
                    if !findings.ends_with('\n') {
                        findings.push('\n');
                    }
                }
                if findings.len() > 128 * 1024 {
                    return Err(refused(
                        "Kernel patch tool results exceed the display limit. Review and check a smaller series.",
                    ));
                }
            }
            Ok((MailPatchWhitespaceReport { clean, findings }, addresses))
        })
    })
}
