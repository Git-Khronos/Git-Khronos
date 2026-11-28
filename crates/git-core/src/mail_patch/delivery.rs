//! Review envelope inputs from the exact validated submission bytes.
//! No message is sent by this module.
use super::{
    AppError, MailPatchRequest, Path, record_oid, refused, reviewed_submission_messages,
    submission_filename, valid_bare_address,
};

#[cfg(unix)]
use super::Duration;

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailDeliveryEnvelope {
    pub sender: String,
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub messages: Vec<MailDeliveryMessage>,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailDeliveryMessage {
    pub filename: String,
    /// Subject as generated in the patch, before mail transport encoding.
    pub subject: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum MailSmtpTls {
    StartTls,
    ImplicitTls,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MailSmtpTransport {
    pub host: String,
    pub port: u16,
    pub tls: MailSmtpTls,
    pub username: Option<String>,
}

impl MailSmtpTransport {
    pub fn validate(&self) -> Result<(), AppError> {
        let dns_label = |label: &str| {
            !label.is_empty()
                && label.len() <= 63
                && label.as_bytes()[0].is_ascii_alphanumeric()
                && label.as_bytes()[label.len() - 1].is_ascii_alphanumeric()
                && label
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        };
        if self.host.len() > 253 || !self.host.split('.').all(dns_label) || self.port == 0 {
            return Err(refused(
                "Enter an SMTP hostname and port from 1 to 65535. Do not enter a URL or command.",
            ));
        }
        if let Some(username) = &self.username
            && (username.is_empty()
                || username.len() > 254
                || username
                    .chars()
                    .any(|ch| ch.is_control() || ch.is_whitespace()))
        {
            return Err(refused(
                "Enter an SMTP username without spaces or control characters, or leave it empty for unauthenticated SMTP.",
            ));
        }
        Ok(())
    }
}

#[cfg(unix)]
enum MailTransport<'a> {
    Offline,
    Sendmail(&'a Path),
    Smtp(&'a MailSmtpTransport),
}

/// Verify the intended envelope against every reviewed message before a
/// transport can be selected. The transport must still enforce this envelope
/// when handing each message to sendmail or SMTP.
pub fn review_mail_delivery_envelope(
    path: &Path,
    request: &MailPatchRequest,
    sender: &str,
) -> Result<MailDeliveryEnvelope, AppError> {
    reviewed_envelope_and_messages(path, request, sender).map(|(envelope, _)| envelope)
}

fn reviewed_envelope_and_messages(
    path: &Path,
    request: &MailPatchRequest,
    sender: &str,
) -> Result<(MailDeliveryEnvelope, Vec<Vec<u8>>), AppError> {
    if !valid_bare_address(sender) {
        return Err(refused("Enter one bare sender email address."));
    }
    let recipients = request
        .recipients
        .as_ref()
        .filter(|addresses| !addresses.to.is_empty())
        .ok_or_else(|| {
            refused("Review at least one explicit To address before preparing delivery.")
        })?;
    recipients.validate()?;
    let messages = reviewed_submission_messages(path, request)?;
    let mut summaries = Vec::with_capacity(messages.len());
    for (index, message) in messages.iter().enumerate() {
        let fields = envelope_fields(message)?;
        // Require exact approved address lists, not just absence of known
        // unsafe characters. CLI To flags do not suppress To from a message.
        if fields.to != recipients.to || fields.cc != recipients.cc {
            return Err(refused(
                "A generated message has different recipients from the reviewed To and Cc lists.",
            ));
        }
        summaries.push(MailDeliveryMessage {
            filename: submission_filename(index, request.cover_letter.is_some()),
            subject: fields.subject,
        });
    }
    Ok((
        MailDeliveryEnvelope {
            sender: sender.to_owned(),
            to: recipients.to.clone(),
            cc: recipients.cc.clone(),
            messages: summaries,
        },
        messages,
    ))
}

/// Run the installed Git mail tool without an SMTP server, repository
/// configuration, or delivery-capable sendmail command.
#[cfg(unix)]
pub fn dry_run_mail_delivery(
    path: &Path,
    request: &MailPatchRequest,
    sender: &str,
) -> Result<MailDeliveryEnvelope, AppError> {
    prepare_mail_delivery(path, request, sender).map(|prepared| prepared.envelope)
}

/// An owned single-use delivery plan. The checked bytes stay private and
/// the caller cannot substitute file paths between review and delivery.
#[cfg(unix)]
pub struct PreparedMailDelivery {
    envelope: MailDeliveryEnvelope,
    workspace: PreviewWorkspace,
    program_path: std::ffi::OsString,
}

#[cfg(unix)]
pub fn prepare_mail_delivery(
    path: &Path,
    request: &MailPatchRequest,
    sender: &str,
) -> Result<PreparedMailDelivery, AppError> {
    let (envelope, messages) = reviewed_envelope_and_messages(path, request, sender)?;
    let workspace = PreviewWorkspace::create()?;
    for (item, bytes) in envelope.messages.iter().zip(messages) {
        // Paths are generated under this private directory, not taken from the renderer.
        std::fs::write(workspace.0.join(&item.filename), bytes).map_err(super::io_error)?;
    }
    let prepared = PreparedMailDelivery {
        envelope,
        workspace,
        program_path: std::env::var_os("PATH").unwrap_or_else(|| "/usr/bin:/bin".into()),
    };
    let captured = prepared.run(Duration::from_secs(20), MailTransport::Offline)?;
    if !captured.output.status.success() || captured.truncated {
        return Err(refused(
            "Git could not complete a bounded send-email dry run. Check that git-send-email is installed and review a smaller series. Nothing was sent.",
        ));
    }
    verify_dry_run(&captured.output.stdout, &prepared.envelope)?;
    Ok(prepared)
}

#[cfg(unix)]
impl PreparedMailDelivery {
    pub fn envelope(&self) -> &MailDeliveryEnvelope {
        &self.envelope
    }

    /// Refuse a stale checkout or a changed/removed private snapshot.
    pub fn recheck(&self, path: &Path, request: &MailPatchRequest) -> Result<(), AppError> {
        let current = reviewed_submission_messages(path, request)?;
        if current.len() != self.envelope.messages.len() {
            return Err(refused(
                "The reviewed message count changed. Nothing was sent.",
            ));
        }
        for (item, bytes) in self.envelope.messages.iter().zip(current) {
            if std::fs::read(self.workspace.0.join(&item.filename)).map_err(super::io_error)?
                != bytes
            {
                return Err(refused(
                    "The reviewed message bytes changed. Nothing was sent.",
                ));
            }
        }
        Ok(())
    }

    pub fn require_system_transport() -> Result<(), AppError> {
        Self::require_transport(Path::new("/usr/sbin/sendmail"))
    }

    fn require_transport(transport: &Path) -> Result<(), AppError> {
        use std::os::unix::fs::PermissionsExt;
        if !std::fs::metadata(transport)
            .is_ok_and(|info| info.is_file() && info.permissions().mode() & 0o111 != 0)
        {
            return Err(refused(
                "No executable system sendmail was found at /usr/sbin/sendmail. Export the patches and use your mail tool instead.",
            ));
        }
        Ok(())
    }

    /// Pass the verified series to the system MTA. Never retries; the
    /// consuming receiver prevents repeating the same native approval.
    pub fn deliver(self) -> Result<usize, AppError> {
        self.deliver_through(Path::new("/usr/sbin/sendmail"))
    }

    pub(super) fn deliver_through(self, transport: &Path) -> Result<usize, AppError> {
        Self::require_transport(transport)?;
        self.deliver_via(MailTransport::Sendmail(transport))
    }

    /// Uses Git's SMTP implementation in an isolated environment. The
    /// caller must provide an operation-scoped askpass context for accounts.
    pub fn deliver_smtp(self, transport: &MailSmtpTransport) -> Result<usize, AppError> {
        transport.validate()?;
        self.deliver_via(MailTransport::Smtp(transport))
    }

    fn deliver_via(self, transport: MailTransport<'_>) -> Result<usize, AppError> {
        let uncertain = || {
            AppError::new(
                "mailDeliveryUnconfirmed",
                "Git did not confirm delivery of the complete series. Some messages may already have been accepted.",
                Some(
                    "Check the mail transport before sending anything again. Git Khronos does not retry automatically.",
                ),
            )
        };
        let captured = self
            .run(Duration::from_secs(90), transport)
            .map_err(|_| uncertain())?;
        if !captured.output.status.success() || captured.truncated {
            return Err(uncertain());
        }
        Ok(self.envelope.messages.len())
    }

    fn run(
        &self,
        deadline: Duration,
        transport: MailTransport<'_>,
    ) -> Result<super::CapturedCommand, AppError> {
        use super::{
            Command, StderrCapture, Stdio, capture_cancellable_command, configure_process_tree,
            git_cancellation,
        };
        let mut command = Command::new("git");
        let workspace = &self.workspace.0;
        command
            .current_dir(workspace)
            .env_clear()
            .env("PATH", &self.program_path)
            .env("HOME", workspace)
            .env("XDG_CONFIG_HOME", workspace)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env(
                "GIT_CEILING_DIRECTORIES",
                workspace.parent().unwrap_or(Path::new("/")),
            )
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("LC_ALL", "C")
            .args([
                "send-email",
                "--no-format-patch",
                "--no-validate",
                "--confirm=never",
                "--no-thread",
                "--suppress-cc=all",
            ])
            .arg(format!("--from={}", self.envelope.sender))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let cancellation = match transport {
            MailTransport::Offline => {
                command.args(["--dry-run", "--smtp-server=/dev/null"]);
                None
            }
            MailTransport::Sendmail(path) => {
                let mut option = std::ffi::OsString::from("--smtp-server=");
                option.push(path);
                command.arg(option);
                None
            }
            MailTransport::Smtp(settings) => {
                command
                    .arg(format!("--smtp-server={}", settings.host))
                    .arg(format!("--smtp-server-port={}", settings.port))
                    .arg(match settings.tls {
                        MailSmtpTls::StartTls => "--smtp-encryption=tls",
                        MailSmtpTls::ImplicitTls => "--smtp-encryption=ssl",
                    })
                    .args(["--smtp-debug=0", "--envelope-sender=auto"]);
                if let Some(username) = &settings.username {
                    command
                        .arg(format!("--smtp-user={username}"))
                        .env("GIT_KHRONOS_MAIL_SMTP_ASKPASS", "1");
                    super::authentication::configure(&mut command)
                } else {
                    command.arg("--no-smtp-auth");
                    super::authentication::configure(&mut command)
                }
            }
        }
        .unwrap_or_default();
        for address in &self.envelope.to {
            command.arg(format!("--to={address}"));
        }
        for address in &self.envelope.cc {
            command.arg(format!("--cc={address}"));
        }
        for item in &self.envelope.messages {
            command.arg(workspace.join(&item.filename));
        }
        configure_process_tree(&mut command);
        git_cancellation::inspect_within(deadline, || {
            capture_cancellable_command(
                command,
                &cancellation,
                Some(1024 * 1024),
                StderrCapture::Limited(8192),
            )
        })
    }
}

#[cfg(unix)]
struct PreviewWorkspace(std::path::PathBuf);

#[cfg(unix)]
impl PreviewWorkspace {
    fn create() -> Result<Self, AppError> {
        use std::os::unix::fs::DirBuilderExt;
        let mut random = [0u8; 16];
        getrandom::fill(&mut random)
            .map_err(|_| refused("Could not create private mail preview storage."))?;
        let suffix: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
        let path = std::env::temp_dir()
            .canonicalize()
            .map_err(super::io_error)?
            .join(format!("git-khronos-send-email-preview-{suffix}"));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&path)
            .map_err(super::io_error)?;
        Ok(Self(path))
    }
}

#[cfg(unix)]
impl Drop for PreviewWorkspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(any(unix, test))]
fn verify_dry_run(output: &[u8], expected: &MailDeliveryEnvelope) -> Result<(), AppError> {
    let rejected = || {
        refused("Git's dry run did not confirm the exact reviewed mail envelope. Nothing was sent.")
    };
    let output = std::str::from_utf8(output).map_err(|_| rejected())?;
    let records = output
        .split("Dry-OK. Log says:\n")
        .skip(1)
        .collect::<Vec<_>>();
    if records.len() != expected.messages.len() {
        return Err(rejected());
    }
    let mut recipients = expected
        .to
        .iter()
        .chain(&expected.cc)
        .map(String::as_str)
        .collect::<Vec<_>>();
    recipients.sort_unstable();
    for (record, message) in records.into_iter().zip(&expected.messages) {
        let (argv, rest) = record.split_once('\n').ok_or_else(rejected)?;
        let prefix = "Sendmail: /dev/null -i ";
        let mut actual = argv
            .strip_prefix(prefix)
            .ok_or_else(rejected)?
            .split_ascii_whitespace()
            .collect::<Vec<_>>();
        actual.sort_unstable();
        if actual != recipients || !rest.lines().any(|line| line == "Result: OK") {
            return Err(rejected());
        }
        let fields = envelope_fields(rest.as_bytes())?;
        if fields.sender.as_deref() != Some(expected.sender.as_str())
            || fields.to != expected.to
            || fields.cc != expected.cc
            || fields.subject != message.subject
        {
            return Err(rejected());
        }
    }
    Ok(())
}

struct EnvelopeFields {
    sender: Option<String>,
    to: Vec<String>,
    cc: Vec<String>,
    subject: String,
}

fn envelope_fields(message: &[u8]) -> Result<EnvelopeFields, AppError> {
    // Separate patch files retain Git's optional format-patch mbox separator.
    let message = match message.iter().position(|byte| *byte == b'\n') {
        Some(end) if record_oid(&message[..end]).is_some() => &message[end + 1..],
        _ => message,
    };
    let rejected =
        || refused("The generated message headers cannot be reviewed safely for delivery.");
    let end = message
        .windows(2)
        .take(64 * 1024)
        .position(|window| window == b"\n\n")
        .ok_or_else(rejected)?;
    let headers = std::str::from_utf8(&message[..end]).map_err(|_| rejected())?;
    let mut fields: Vec<(&str, String)> = Vec::new();
    for line in headers.split('\n') {
        if line.chars().any(|ch| ch.is_control() && ch != '\t') {
            return Err(rejected());
        }
        if line.starts_with([' ', '\t']) {
            let (_, field) = fields.last_mut().ok_or_else(rejected)?;
            field.push(' ');
            field.push_str(line.trim());
        } else {
            let (name, value) = line.split_once(':').ok_or_else(rejected)?;
            if name.is_empty()
                || !name
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            {
                return Err(rejected());
            }
            fields.push((name, value.trim().into()));
        }
    }
    let mut sender = None;
    let mut to = None;
    let mut cc = None;
    let mut subject = None;
    for (name, value) in fields {
        let lowercase = name.to_ascii_lowercase();
        let target = match lowercase.as_str() {
            "to" => &mut to,
            "cc" => &mut cc,
            "from" => {
                if sender.replace(value).is_some() {
                    return Err(rejected());
                }
                continue;
            }
            "subject" => {
                if value.is_empty() || subject.replace(value).is_some() {
                    return Err(rejected());
                }
                continue;
            }
            "bcc" | "apparently-to" => return Err(rejected()),
            _ if lowercase.starts_with("resent-") => return Err(rejected()),
            _ => continue,
        };
        let addresses: Vec<_> = value.split(',').map(str::trim).map(str::to_owned).collect();
        if addresses.iter().any(|address| !valid_bare_address(address))
            || target.replace(addresses).is_some()
        {
            return Err(rejected());
        }
    }
    Ok(EnvelopeFields {
        sender,
        to: to.unwrap_or_default(),
        cc: cc.unwrap_or_default(),
        subject: subject.ok_or_else(rejected)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smtp_accepts_dns_endpoint_and_rejects_command_or_url_values() {
        let settings = MailSmtpTransport {
            host: "mail.example.test".into(),
            port: 587,
            tls: MailSmtpTls::StartTls,
            username: Some("name@example.test".into()),
        };
        assert!(settings.validate().is_ok());
        for host in [
            "/usr/sbin/sendmail",
            "smtp://mail.example.test",
            "mail.example.test:587",
            "-mail.example.test",
            "mail..example.test",
            "",
            "mail example.test",
        ] {
            assert!(
                MailSmtpTransport {
                    host: host.into(),
                    ..settings.clone()
                }
                .validate()
                .is_err()
            );
        }
        assert!(
            MailSmtpTransport {
                port: 0,
                ..settings.clone()
            }
            .validate()
            .is_err()
        );
        assert!(
            MailSmtpTransport {
                username: Some("line\nbreak".into()),
                ..settings
            }
            .validate()
            .is_err()
        );
    }

    #[test]
    fn reviews_folded_headers_and_leaves_body_recipients_out() {
        let reviewed = envelope_fields(b"Subject: [PATCH] example\nTo: first@example.test,\n\tsecond@example.test\nCc: peer@example.test\n\nCc: stable@example.test").unwrap();
        assert_eq!(reviewed.to, ["first@example.test", "second@example.test"]);
        assert_eq!(reviewed.cc, ["peer@example.test"]);
        assert_eq!(reviewed.subject, "[PATCH] example");
    }

    #[test]
    fn dry_run_requires_exact_sender_recipients_and_subjects() {
        let expected = MailDeliveryEnvelope {
            sender: "sender@example.test".into(),
            to: vec!["first@example.test".into()],
            cc: vec!["second@example.test".into()],
            messages: vec![MailDeliveryMessage {
                filename: "0001.patch".into(),
                subject: "[PATCH] reviewed".into(),
            }],
        };
        let output = "Dry-OK. Log says:\nSendmail: /dev/null -i first@example.test second@example.test\nFrom: sender@example.test\nTo: first@example.test\nCc: second@example.test\nSubject: [PATCH] reviewed\n\nResult: OK\n";
        assert!(verify_dry_run(output.as_bytes(), &expected).is_ok());
        for (from, to) in [
            ("-i first@", "-i surprise@example.test first@"),
            ("Subject: [PATCH] reviewed", "Subject: [PATCH] changed"),
            ("From: sender@", "From: changed@"),
            ("Result: OK", "Result: failure"),
        ] {
            assert!(verify_dry_run(output.replace(from, to).as_bytes(), &expected).is_err());
        }
    }

    #[test]
    fn rejects_ambiguous_or_unsupported_delivery_headers() {
        for message in [
            "Subject: test\nTo: a@example.test\nto: b@example.test\n\n",
            "Subject: test\nTO: a@example.test\nBcc: b@example.test\n\n",
            "Subject: test\nTo: a@example.test\nResent-To: b@example.test\n\n",
            "Subject: test\nTo: A <a@example.test>\n\n",
            "Subject: test\nTo: a@example.test\n no delimiter",
        ] {
            assert!(envelope_fields(message.as_bytes()).is_err(), "{message}");
        }
    }
}
