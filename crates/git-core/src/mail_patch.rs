use super::*;
use std::fs::OpenOptions;
use std::time::{SystemTime, UNIX_EPOCH};

mod delivery;
pub use delivery::{
    MailDeliveryEnvelope, MailDeliveryMessage, MailSmtpTls, MailSmtpTransport,
    review_mail_delivery_envelope,
};
#[cfg(unix)]
pub use delivery::{PreparedMailDelivery, dry_run_mail_delivery, prepare_mail_delivery};
mod kernel_tools;
pub use kernel_tools::{
    KernelMailRecipientSuggestions, check_kernel_mail_patches, suggest_kernel_mail_recipients,
};

const MAX_MAIL_PATCH_BYTES: usize = 16 * 1024 * 1024;
const MAX_MAIL_PATCH_COMMITS: usize = 500;
const MAX_METADATA_BYTES: usize = 4 * 1024 * 1024;
const MAIL_RECORD_DATE: &[u8] = b" Mon Sep 17 00:00:00 2001";

/// Commands run with replacement objects disabled so exported history always
/// matches the stored commits. The archival format uses plain quoting for
/// round trips with git am; the separate submission format uses mboxrd.
const FORMAT_PATCH_ARGS: &[&str] = &[
    "--no-replace-objects",
    "format-patch",
    "--stdout",
    "-k",
    "--no-cover-letter",
    "--no-signoff",
    "--no-to",
    "--no-cc",
    "--no-add-header",
    "--no-thread",
    "--no-attach",
    "--no-signature",
    "--no-from",
    "--no-base",
    "--no-notes",
    "--no-numbered",
    "--binary",
    "--full-index",
    "--no-renames",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--unified=3",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--no-relative",
    "--ignore-submodules=none",
    "--submodule=short",
    "--no-show-signature",
    "--pretty=email",
    "--encoding=UTF-8",
    "--quiet",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MailPatchRequest {
    pub oids: Vec<String>,
    pub bytes: usize,
    pub fingerprint: String,
    #[serde(default)]
    pub submission_version: Option<u32>,
    #[serde(default)]
    pub request_for_comments: Option<bool>,
    #[serde(default)]
    pub cover_letter: Option<String>,
    #[serde(default)]
    pub recipients: Option<MailPatchRecipients>,
    #[serde(default)]
    pub in_reply_to: Option<String>,
    #[serde(default)]
    pub revision_notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(deny_unknown_fields)]
pub struct MailPatchRecipients {
    pub to: Vec<String>,
    pub cc: Vec<String>,
}

impl MailPatchRecipients {
    fn validate(&self) -> Result<(), AppError> {
        if self.to.len().saturating_add(self.cc.len()) > 32 {
            return Err(refused("Enter at most 32 To and Cc addresses."));
        }
        let mut seen = HashSet::new();
        for address in self.to.iter().chain(&self.cc) {
            if !valid_bare_address(address) {
                return Err(refused(
                    "Enter bare email addresses only, without names, quoted fields, or header text.",
                ));
            }
            if !seen.insert(address.to_ascii_lowercase()) {
                return Err(refused(
                    "An address appears more than once across To and Cc.",
                ));
            }
        }
        Ok(())
    }
}

fn valid_bare_address(address: &str) -> bool {
    address.len() <= 254
        && address.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && local.len() <= 64
                && local.split('.').all(|part| {
                    !part.is_empty()
                        && part.bytes().all(|b| {
                            b.is_ascii_alphanumeric() || b"!#$%&'*+-/=?^_`{|}~".contains(&b)
                        })
                })
                && domain.split('.').all(|label| {
                    !label.is_empty()
                        && label.len() <= 63
                        && !label.starts_with('-')
                        && !label.ends_with('-')
                        && label
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                })
        })
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchCommit {
    pub oid: String,
    pub author_name: String,
    pub author_email: String,
    pub subject: String,
    pub root: bool,
    pub empty: bool,
    pub has_sign_off: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchReview {
    pub request: MailPatchRequest,
    pub commits: Vec<MailPatchCommit>,
    pub base_commit: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchMessagePreview {
    pub filename: String,
    pub text: String,
    pub bytes: usize,
    pub truncated: bool,
    pub lossy: bool,
}

fn refused(message: impl Into<String>) -> AppError {
    AppError::new(
        "mailPatchRefused",
        message,
        Some(
            "Choose consecutive non-merge commits, refresh the history and prepare a fresh review. No existing file is replaced.",
        ),
    )
}

fn fingerprint(bytes: &[u8]) -> Result<String, AppError> {
    gix::objs::compute_hash(gix::hash::Kind::Sha1, gix::objs::Kind::Blob, bytes)
        .map(|hash| hash.to_string())
        .map_err(|error| refused(format!("Could not identify mail-patch contents: {error}")))
}

fn normalized_selection(oids: &[String]) -> Result<Vec<String>, AppError> {
    if oids.is_empty() || oids.len() > MAX_MAIL_PATCH_COMMITS {
        return Err(refused(format!(
            "Select between 1 and {MAX_MAIL_PATCH_COMMITS} commits for a mail-patch series."
        )));
    }
    let mut seen = HashSet::new();
    oids.iter()
        .map(|oid| {
            validate_commit_oid(oid)?;
            let oid = oid.to_ascii_lowercase();
            if !seen.insert(oid.clone()) {
                return Err(refused(
                    "Each commit can appear only once in a mail-patch series.",
                ));
            }
            Ok(oid)
        })
        .collect()
}

fn empty_tree(oid: &str) -> &'static str {
    if oid.len() == 64 {
        "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321"
    } else {
        "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
    }
}

fn read_commits(
    path: &Path,
    oids: &[String],
) -> Result<(Vec<MailPatchCommit>, Option<String>), AppError> {
    let mut args = vec![
        "-c",
        "trailer.separators=:",
        "--no-replace-objects",
        "log",
        "--no-walk=unsorted",
        "--no-show-signature",
        "--no-notes",
        "--encoding=UTF-8",
        "-z",
        "--format=%H%x1f%P%x1f%T%x1f%an%x1f%ae%x1f%s%x1f%(trailers:key=Signed-off-by,valueonly,unfold=true)",
    ];
    args.extend(oids.iter().map(String::as_str));
    let (output, truncated) = run_git_with_stdout_limit(path, &args, MAX_METADATA_BYTES)?;
    ensure_success("read the selected mail-patch commits", &output)?;
    if truncated {
        return Err(refused(
            "Selected commit metadata is too large to review completely.",
        ));
    }
    let text = String::from_utf8(output.stdout)
        .map_err(|_| refused("Selected commit metadata is not valid UTF-8."))?;
    let records: Vec<&str> = text
        .split('\0')
        .filter(|record| !record.is_empty())
        .collect();
    if records.len() != oids.len() {
        return Err(refused(
            "Git did not report every selected commit exactly once.",
        ));
    }
    let shallow = run_git(path, &["rev-parse", "--is-shallow-repository"])?;
    ensure_success("inspect mail-patch history depth", &shallow)?;
    let shallow = shallow.stdout != b"false\n";
    let mut commits = Vec::with_capacity(oids.len());
    let mut previous_tree = String::new();
    let mut base = None;
    for (index, (record, expected)) in records.iter().zip(oids).enumerate() {
        let fields: Vec<&str> = record.trim_start_matches('\n').split('\x1f').collect();
        let [
            oid,
            parents,
            tree,
            author_name,
            author_email,
            subject,
            sign_offs,
        ] = fields[..]
        else {
            return Err(refused(
                "Selected commit metadata could not be read unambiguously.",
            ));
        };
        if oid != expected {
            return Err(refused(
                "Git reported a different commit than the one selected.",
            ));
        }
        let parents: Vec<&str> = parents.split_whitespace().collect();
        if parents.len() > 1 {
            return Err(refused(
                "Mail patches cannot represent merge commits. Select only ordinary commits.",
            ));
        }
        if parents.is_empty() && shallow {
            return Err(refused(
                "A selected commit sits at a shallow history boundary. Deepen the history through local Git before exporting.",
            ));
        }
        let parent_tree = if index == 0 {
            match parents.first() {
                Some(parent) => {
                    base = Some((*parent).to_string());
                    let resolved = run_git(
                        path,
                        &[
                            "--no-replace-objects",
                            "rev-parse",
                            "--verify",
                            &format!("{parent}^{{tree}}"),
                        ],
                    )?;
                    ensure_success("read the mail-patch base tree", &resolved)?;
                    String::from_utf8_lossy(&resolved.stdout).trim().to_string()
                }
                None => empty_tree(oid).to_string(),
            }
        } else {
            if parents.first() != Some(&oids[index - 1].as_str()) {
                return Err(refused(
                    "Select consecutive commits from oldest to newest, each the direct child of the previous one.",
                ));
            }
            previous_tree.clone()
        };
        previous_tree = tree.to_string();
        commits.push(MailPatchCommit {
            oid: oid.into(),
            author_name: author_name.into(),
            author_email: author_email.into(),
            subject: subject.into(),
            root: parents.is_empty(),
            empty: tree == parent_tree,
            has_sign_off: !sign_offs.trim().is_empty(),
        });
    }
    Ok((commits, base))
}

fn record_oid(line: &[u8]) -> Option<&[u8]> {
    let oid = line
        .strip_prefix(b"From ")?
        .strip_suffix(MAIL_RECORD_DATE)?;
    (matches!(oid.len(), 40 | 64) && oid.iter().all(|byte| byte.is_ascii_hexdigit())).then_some(oid)
}

fn record_oids(series: &[u8]) -> Vec<&[u8]> {
    series
        .split(|byte| *byte == b'\n')
        .filter_map(record_oid)
        .collect()
}

// The transient description is private, outside the repository, and never
// installed as branch configuration.
struct PrivateMailFile(PathBuf);

impl PrivateMailFile {
    fn create(text: &str) -> Result<Self, AppError> {
        let (subject, body) = text.split_once("\n\n").ok_or_else(|| {
            refused("Enter a cover letter subject, a blank line, and the message body.")
        })?;
        if text.len() > 32 * 1024
            || text
                .chars()
                .any(|ch| ch.is_control() && !matches!(ch, '\n' | '\t'))
            || subject.trim().is_empty()
            || subject.len() > 160
            || subject.chars().any(char::is_control)
            || body.trim().is_empty()
        {
            return Err(refused(
                "Use one cover letter subject line (up to 160 bytes) and a nonempty body, within 32 KiB total.",
            ));
        }
        let (draft, mut output) = Self::allocate()?;
        writeln!(output, "{subject}\n").map_err(io_error)?;
        // Unlike commit bodies, Git writes the description into the mail
        // verbatim. Apply the submission mailbox's quoting to this input.
        for line in body.lines() {
            if line.trim_start_matches('>').starts_with("From ") {
                output.write_all(b">").map_err(io_error)?;
            }
            writeln!(output, "{line}").map_err(io_error)?;
        }
        Ok(draft)
    }
    fn allocate() -> Result<(Self, fs::File), AppError> {
        let mut random = [0u8; 16];
        getrandom::fill(&mut random)
            .map_err(|error| refused(format!("Could not create a private mail file: {error}")))?;
        let key: String = random.iter().map(|byte| format!("{byte:02x}")).collect();
        let path = fs::canonicalize(std::env::temp_dir())
            .map_err(io_error)?
            .join(format!("git-khronos-mail-private-{key}"));
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let output = options.open(&path).map_err(io_error)?;
        Ok((Self(path), output))
    }
}

impl Drop for PrivateMailFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

struct FormattedSeries {
    commits: Vec<MailPatchCommit>,
    base_commit: Option<String>,
    bytes: Vec<u8>,
}

fn normalized_message_id(input: &str) -> Result<&str, AppError> {
    let bare = input
        .strip_prefix('<')
        .and_then(|value| value.strip_suffix('>'))
        .unwrap_or(input);
    if bare.len() > 254
        || !bare.split_once('@').is_some_and(|(left, right)| {
            !left.is_empty()
                && !right.is_empty()
                && left
                    .bytes()
                    .chain(right.bytes())
                    .all(|b| b.is_ascii_graphic() && !b"@<>(),:;\\\"[]".contains(&b))
        })
    {
        return Err(refused(
            "Enter one Message-ID from the original message, with or without angle brackets.",
        ));
    }
    Ok(bare)
}

fn create_series(
    path: &Path,
    oids: &[String],
    submission_version: Option<u32>,
    cover_letter: Option<&str>,
    recipients: Option<&MailPatchRecipients>,
    in_reply_to: Option<&str>,
    request_for_comments: bool,
) -> Result<FormattedSeries, AppError> {
    git_cancellation::inspect_within(Duration::from_secs(45), || {
        without_lazy_fetch(|| {
            git_cancellation::inspection_checkpoint()?;
            format_series(
                path,
                oids,
                submission_version,
                cover_letter,
                recipients,
                in_reply_to,
                request_for_comments,
            )
        })
    })
    .map_err(|error| {
        if error.kind == "gitInspectionTimeout" {
            AppError::new(
                "mailPatchPreparationTimeout",
                "Preparing the patch series exceeded the time limit. Nothing was exported.",
                Some("Retry with a smaller series, or use local Git for a large export."),
            )
        } else {
            error
        }
    })
}

fn format_series(
    path: &Path,
    oids: &[String],
    submission_version: Option<u32>,
    cover_letter: Option<&str>,
    recipients: Option<&MailPatchRecipients>,
    in_reply_to: Option<&str>,
    request_for_comments: bool,
) -> Result<FormattedSeries, AppError> {
    if request_for_comments && submission_version.is_none() {
        return Err(refused(
            "Choose email submission format to mark a series as a request for comments.",
        ));
    }
    exchange_files::require_local_exchange_objects(path)?;
    let (commits, base) = read_commits(path, oids)?;
    let range;
    let base_argument;
    let reroll_argument;
    // Submission mailboxes escape apparent record separators in message
    // bodies; plain archival exports retain git am round-trip behavior.
    let quoting = if submission_version.is_some() {
        "format.mboxrd=true"
    } else {
        "format.mboxrd=false"
    };
    let mut args = vec!["-c", quoting];
    args.extend_from_slice(FORMAT_PATCH_ARGS);
    if let Some(version) = submission_version {
        if !(1..=999).contains(&version) {
            return Err(refused("Choose a submission version between 1 and 999."));
        }
        let base = base.as_deref().ok_or_else(|| {
            refused("A submission series needs a base commit. Exclude the root commit.")
        })?;
        args.retain(|argument| !matches!(*argument, "-k" | "--no-base" | "--no-numbered"));
        base_argument = format!("--base={base}");
        let subject = if request_for_comments {
            "--subject-prefix=RFC PATCH"
        } else {
            "--subject-prefix=PATCH"
        };
        args.extend([subject, &base_argument]);
        args.push(if oids.len() > 1 {
            "--numbered"
        } else {
            "--no-numbered"
        });
        if version > 1 {
            reroll_argument = format!("--reroll-count={version}");
            args.push(&reroll_argument);
        }
    }
    let recipient_arguments = if let Some(recipients) = recipients {
        if submission_version.is_none() {
            return Err(refused(
                "Recipient headers are available only in email submission format.",
            ));
        }
        recipients.validate()?;
        recipients
            .to
            .iter()
            .map(|address| format!("--to={address}"))
            .chain(
                recipients
                    .cc
                    .iter()
                    .map(|address| format!("--cc={address}")),
            )
            .collect::<Vec<_>>()
    } else {
        Vec::new()
    };
    args.extend(recipient_arguments.iter().map(String::as_str));
    let reply_arg;
    if let Some(message_id) = in_reply_to {
        if submission_version.is_none() {
            return Err(refused(
                "A reply Message-ID is supported only in email submission format.",
            ));
        }
        reply_arg = format!("--in-reply-to={}", normalized_message_id(message_id)?);
        args.push(&reply_arg);
    }
    let last = oids.last().map(String::as_str).unwrap_or_default();
    if cover_letter.is_some() && submission_version.is_none() {
        return Err(refused(
            "A cover letter is available only in email submission format.",
        ));
    }
    if cover_letter.is_some()
        && !detect_git()
            .version
            .is_some_and(|version| version_at_least(&version, "2.43.0"))
    {
        return Err(refused(
            "Cover-letter export needs Git 2.43 or newer. Upgrade Git or export without a cover letter.",
        ));
    }
    let draft = cover_letter.map(PrivateMailFile::create).transpose()?;
    let description;
    if let Some(draft) = &draft {
        let file = draft
            .0
            .to_str()
            .ok_or_else(|| refused("The temporary cover draft path must be valid UTF-8."))?;
        description = format!("--description-file={file}");
        args.extend([
            "--cover-letter",
            "--numbered",
            "--cover-from-description=subject",
            &description,
        ]);
    }
    match &base {
        Some(base) => {
            range = format!("{base}..{last}");
            args.push(&range);
        }
        None => args.extend(["--root", last]),
    }
    let (output, truncated) = if draft.is_some() {
        let time = run_git(
            path,
            &[
                "--no-replace-objects",
                "show",
                "-s",
                "--no-show-signature",
                "--no-notes",
                "--format=%ct",
                last,
            ],
        )?;
        ensure_success("read the selected tip timestamp", &time)?;
        let epoch = String::from_utf8_lossy(&time.stdout)
            .trim()
            .parse::<u64>()
            .map_err(|_| refused("Git returned an invalid tip timestamp for the cover letter."))?;
        let mut command = git_in(path);
        command
            .args(&args)
            .env("GIT_COMMITTER_DATE", format!("@{epoch} +0000"))
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("LC_ALL", "C")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        configure_process_tree(&mut command);
        run_cancellable_command_with_stdout_limit(
            command,
            &CancellationToken::default(),
            Some(MAX_MAIL_PATCH_BYTES),
        )?
    } else {
        run_git_with_stdout_limit(path, &args, MAX_MAIL_PATCH_BYTES)?
    };
    if truncated {
        return Err(refused(
            "The complete mail-patch series exceeds 16 MiB; use local Git for larger exports.",
        ));
    }
    ensure_success("format the selected commits as mail patches", &output)?;
    let reported = record_oids(&output.stdout);
    let reported = if draft.is_some() {
        let Some((cover, patches)) = reported.split_first() else {
            return Err(refused("Git did not produce a complete cover letter."));
        };
        if *cover != last.as_bytes() {
            return Err(refused(
                "Git did not produce the expected cover letter for the selected tip.",
            ));
        }
        patches
    } else {
        &reported
    };
    if !output.stdout.starts_with(b"From ")
        || reported.len() != oids.len()
        || reported
            .iter()
            .zip(oids)
            .any(|(found, oid)| *found != oid.as_bytes())
    {
        if omitted_only_empty_commits(path, oids, reported)? {
            return Err(AppError::new(
                "mailPatchEmptyCommitsUnsupported",
                "This Git version leaves empty commits out of mail patches, so the series would be incomplete.",
                Some(
                    "Deselect the empty commits or upgrade Git (2.43 includes them), then prepare a fresh review. No file was written.",
                ),
            ));
        }
        return Err(refused(
            "The generated series does not separate exactly the selected commits. A commit message may contain a line that Git would treat as a new patch; use local Git for that series.",
        ));
    }
    Ok(FormattedSeries {
        commits,
        base_commit: base,
        bytes: output.stdout,
    })
}

/// True when Git reported the selection in order except for commits that change nothing.
fn omitted_only_empty_commits(
    path: &Path,
    oids: &[String],
    reported: &[&[u8]],
) -> Result<bool, AppError> {
    let mut found = reported.iter().peekable();
    let mut omitted = Vec::new();
    for oid in oids {
        if found.peek().is_some_and(|next| **next == oid.as_bytes()) {
            found.next();
        } else {
            omitted.push(oid);
        }
    }
    if found.next().is_some() || omitted.is_empty() {
        return Ok(false);
    }
    for oid in omitted {
        let output = run_git(path, &["show", "-s", "--format=%T %P", oid, "--"])?;
        ensure_success("inspect an omitted commit", &output)?;
        let text = String::from_utf8_lossy(&output.stdout);
        let mut fields = text.split_whitespace();
        let tree = fields.next().unwrap_or_default();
        let parent_tree = match fields.next() {
            Some(parent) => {
                let tree = run_git(
                    path,
                    &["rev-parse", "--verify", &format!("{parent}^{{tree}}")],
                )?;
                ensure_success("inspect an omitted commit's parent", &tree)?;
                String::from_utf8_lossy(&tree.stdout).trim().to_owned()
            }
            None => return Ok(false),
        };
        if fields.next().is_some() || tree != parent_tree {
            return Ok(false);
        }
    }
    Ok(true)
}

pub fn review_mail_patch_export(path: &Path, oids: &[String]) -> Result<MailPatchReview, AppError> {
    review_mail_patch_export_with_version(path, oids, None)
}

pub fn review_mail_patch_export_with_version(
    path: &Path,
    oids: &[String],
    submission_version: Option<u32>,
) -> Result<MailPatchReview, AppError> {
    review_mail_patch_export_with_cover(path, oids, submission_version, None)
}

pub fn review_mail_patch_export_with_cover(
    path: &Path,
    oids: &[String],
    submission_version: Option<u32>,
    cover_letter: Option<String>,
) -> Result<MailPatchReview, AppError> {
    review_mail_patch_submission(
        path,
        oids,
        submission_version,
        cover_letter,
        None,
        None,
        false,
    )
}

pub fn review_mail_patch_submission(
    path: &Path,
    oids: &[String],
    submission_version: Option<u32>,
    cover_letter: Option<String>,
    recipients: Option<MailPatchRecipients>,
    in_reply_to: Option<String>,
    request_for_comments: bool,
) -> Result<MailPatchReview, AppError> {
    review_mail_patch_submission_with_notes(
        path,
        oids,
        submission_version,
        cover_letter,
        recipients,
        in_reply_to,
        request_for_comments,
        None,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn review_mail_patch_submission_with_notes(
    path: &Path,
    oids: &[String],
    submission_version: Option<u32>,
    cover_letter: Option<String>,
    recipients: Option<MailPatchRecipients>,
    in_reply_to: Option<String>,
    request_for_comments: bool,
    revision_notes: Option<String>,
) -> Result<MailPatchReview, AppError> {
    let oids = normalized_selection(oids)?;
    let in_reply_to = in_reply_to
        .as_deref()
        .map(normalized_message_id)
        .transpose()?
        .map(str::to_owned);
    let mut series = create_series(
        path,
        &oids,
        submission_version,
        cover_letter.as_deref(),
        recipients.as_ref(),
        in_reply_to.as_deref(),
        request_for_comments,
    )?;
    add_single_patch_revision_notes(
        &mut series.bytes,
        oids.len(),
        submission_version,
        cover_letter.is_some(),
        revision_notes.as_deref(),
    )?;
    Ok(MailPatchReview {
        request: MailPatchRequest {
            oids,
            bytes: series.bytes.len(),
            fingerprint: fingerprint(&series.bytes)?,
            submission_version,
            request_for_comments: request_for_comments.then_some(true),
            cover_letter,
            recipients,
            in_reply_to,
            revision_notes,
        },
        commits: series.commits,
        base_commit: series.base_commit,
    })
}

fn reviewed_series(path: &Path, request: &MailPatchRequest) -> Result<Vec<u8>, AppError> {
    let oids = normalized_selection(&request.oids)?;
    let mut series = create_series(
        path,
        &oids,
        request.submission_version,
        request.cover_letter.as_deref(),
        request.recipients.as_ref(),
        request.in_reply_to.as_deref(),
        request.request_for_comments.unwrap_or_default(),
    )?
    .bytes;
    add_single_patch_revision_notes(
        &mut series,
        oids.len(),
        request.submission_version,
        request.cover_letter.is_some(),
        request.revision_notes.as_deref(),
    )?;
    if series.len() != request.bytes || fingerprint(&series)? != request.fingerprint {
        return Err(refused(
            "The generated patches differ from the reviewed series, possibly because Git settings changed. Prepare a fresh review.",
        ));
    }
    Ok(series)
}

// The inline Git format uses a standalone divider between the permanent
// commit message and the diff. Do not guess when the commit text itself
// contains another divider or the output has no identifiable boundary.
fn add_single_patch_revision_notes(
    bytes: &mut Vec<u8>,
    commits: usize,
    version: Option<u32>,
    cover: bool,
    notes: Option<&str>,
) -> Result<(), AppError> {
    let Some(notes) = notes else {
        return Ok(());
    };
    if commits != 1 || !version.is_some_and(|version| version >= 2) || cover {
        return Err(refused(
            "Revision notes without a cover letter require exactly one patch and version 2 or newer.",
        ));
    }
    if notes.len() > 8192 {
        return Err(refused("Revision notes must fit in 8 KiB."));
    }
    let normalized = notes.replace("\r\n", "\n");
    let notes = normalized.trim_end();
    if notes.trim().is_empty()
        || notes
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
        || notes.lines().any(|line| {
            let line = line.trim_start();
            line.trim_start_matches('>').starts_with("From ")
                || [
                    "---",
                    "+++",
                    "diff ",
                    "Index:",
                    "-- ",
                    "base-commit:",
                    "prerequisite-patch-id:",
                ]
                .iter()
                .any(|prefix| line.starts_with(prefix))
        })
    {
        return Err(refused(
            "Enter plain revision notes without patch separators, mailbox separators or generated patch metadata.",
        ));
    }
    let mut dividers = bytes
        .windows(5)
        .enumerate()
        .filter(|(_, line)| *line == b"\n---\n");
    let (divider, _) = dividers
        .next()
        .ok_or_else(|| refused("Git did not produce a patch divider for the revision notes."))?;
    if dividers.next().is_some()
        || !bytes[divider + 5..]
            .windows(12)
            .any(|part| part == b"\ndiff --git ")
    {
        return Err(refused(
            "The patch divider is ambiguous; use a cover letter or local Git for the revision notes.",
        ));
    }
    if bytes.len() + notes.len() + 2 > MAX_MAIL_PATCH_BYTES {
        return Err(refused(
            "The complete mail-patch series exceeds 16 MiB; use local Git for larger exports.",
        ));
    }
    bytes.splice(divider + 5..divider + 5, notes.bytes().chain(*b"\n\n"));
    if !notes.is_ascii() {
        let boundary = bytes
            .windows(2)
            .position(|part| part == b"\n\n")
            .ok_or_else(|| refused("Git did not produce recognizable mail headers."))?;
        if !bytes[..boundary]
            .windows(14)
            .any(|part| part.eq_ignore_ascii_case(b"\ncontent-type:"))
        {
            let headers = b"\nMIME-Version: 1.0\nContent-Type: text/plain; charset=UTF-8\nContent-Transfer-Encoding: 8bit";
            if bytes.len() + headers.len() > MAX_MAIL_PATCH_BYTES {
                return Err(refused(
                    "The complete mail-patch series exceeds 16 MiB; use local Git for larger exports.",
                ));
            }
            bytes.splice(boundary..boundary, headers.iter().copied());
        }
    }
    Ok(())
}

pub fn export_mail_patch(
    path: &Path,
    request: &MailPatchRequest,
    destination: &Path,
) -> Result<usize, AppError> {
    exchange_files::write_new_exchange_file(path, destination, &reviewed_series(path, request)?)
}

/// Split only our reviewed mboxrd output. The record boundaries were already
/// checked against the selected commit IDs; unquote exactly one leading '>'.
fn submission_messages(series: &[u8]) -> Vec<Vec<u8>> {
    let mut messages: Vec<Vec<u8>> = Vec::new();
    for line in series.split_inclusive(|byte| *byte == b'\n') {
        if record_oid(line.strip_suffix(b"\n").unwrap_or(line)).is_some() {
            messages.push(Vec::new());
        }
        if let Some(message) = messages.last_mut() {
            let quoted = line.first() == Some(&b'>')
                && line
                    .iter()
                    .skip_while(|byte| **byte == b'>')
                    .copied()
                    .take(5)
                    .eq(b"From ".iter().copied());
            message.extend_from_slice(if quoted { &line[1..] } else { line });
        }
    }
    messages
}

fn reviewed_submission_messages(
    path: &Path,
    request: &MailPatchRequest,
) -> Result<Vec<Vec<u8>>, AppError> {
    if request.submission_version.is_none() {
        return Err(refused(
            "Select email submission format to work with individual messages.",
        ));
    }
    let messages = submission_messages(&reviewed_series(path, request)?);
    if messages.len() != request.oids.len() + usize::from(request.cover_letter.is_some()) {
        return Err(refused(
            "The reviewed mailbox could not be split into the expected number of messages.",
        ));
    }
    Ok(messages)
}

fn submission_filename(index: usize, has_cover: bool) -> String {
    let number = index + usize::from(!has_cover);
    if number == 0 {
        "0000-cover-letter.patch".into()
    } else {
        format!("{number:04}.patch")
    }
}

pub fn preview_mail_patch_message(
    path: &Path,
    request: &MailPatchRequest,
    message_index: u32,
) -> Result<MailPatchMessagePreview, AppError> {
    const MAX_PREVIEW: usize = 64 * 1024;
    let index = message_index as usize;
    if index >= request.oids.len() + usize::from(request.cover_letter.is_some()) {
        return Err(refused("Choose a message from the reviewed series."));
    }
    let messages = reviewed_submission_messages(path, request)?;
    let bytes = &messages[index];
    let mut end = bytes.len().min(MAX_PREVIEW);
    // Do not cut a valid character at the preview boundary.
    if end < bytes.len() {
        while end > MAX_PREVIEW - 4 && bytes[end] & 0xc0 == 0x80 {
            end -= 1;
        }
    }
    let prefix = &bytes[..end];
    Ok(MailPatchMessagePreview {
        filename: submission_filename(index, request.cover_letter.is_some()),
        text: String::from_utf8_lossy(prefix).into_owned(),
        bytes: bytes.len(),
        truncated: end < bytes.len(),
        lossy: std::str::from_utf8(prefix).is_err(),
    })
}

pub fn export_mail_patch_files(
    path: &Path,
    request: &MailPatchRequest,
    destination: &Path,
) -> Result<usize, AppError> {
    let messages = reviewed_submission_messages(path, request)?;
    let has_cover = request.cover_letter.is_some();
    let destination = exchange_files::exchange_destination(path, destination)?;
    #[cfg_attr(not(unix), allow(unused_mut))]
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder
        .create(&destination)
        .map_err(|error| refused(format!("Could not create the new patch directory: {error}")))?;
    // Do not clean up on failure: a partial output may be useful, and nothing
    // may safely assume ownership of files another process placed there.
    for (index, message) in messages.iter().enumerate() {
        let filename = submission_filename(index, has_cover);
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options
            .open(destination.join(filename))
            .and_then(|mut out| out.write_all(message).and_then(|_| out.sync_all()))
            .map_err(|error| {
                AppError::new(
                    "exchangeExportIncomplete",
                    format!("Saving separate patch files failed: {error}"),
                    Some(
                        "The new directory may contain partial output. Inspect it before retrying.",
                    ),
                )
            })?;
    }
    Ok(messages.len())
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchWhitespaceReport {
    pub clean: bool,
    pub findings: String,
}

pub fn check_mail_patch_whitespace(
    path: &Path,
    request: &MailPatchRequest,
) -> Result<MailPatchWhitespaceReport, AppError> {
    git_cancellation::inspect_within(Duration::from_secs(20), || {
        without_lazy_fetch(|| {
            reviewed_series(path, request)?;
            let oids = normalized_selection(&request.oids)?;
            let mut args = vec![
                "--no-replace-objects",
                "log",
                "--no-walk=unsorted",
                "--root",
                "--check",
                "--no-ext-diff",
                "--no-textconv",
                "--no-color",
                "--no-notes",
                "--no-show-signature",
                "--format=Commit %H",
            ];
            args.extend(oids.iter().map(String::as_str));
            args.push("--");
            let (output, truncated) = run_git_with_stdout_limit(path, &args, 128 * 1024)?;
            if truncated {
                return Err(refused(
                    "Whitespace findings exceed the display limit. Check a smaller series.",
                ));
            }
            let clean = match output.status.code() {
                Some(0) => true,
                Some(2) if output.stderr.is_empty() => false,
                _ => {
                    ensure_success("check reviewed patch whitespace", &output)?;
                    unreachable!()
                }
            };
            Ok(MailPatchWhitespaceReport {
                clean,
                findings: if clean {
                    String::new()
                } else {
                    String::from_utf8_lossy(&output.stdout).into_owned()
                },
            })
        })
    })
}

pub(super) const MAX_COMPARED_COMMITS: usize = 50;

#[derive(Debug, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RebaseComparison {
    pub previous_base: String,
    pub previous_tip: String,
    pub current_base: String,
    pub current_tip: String,
}

fn range_diff_refused(message: &str) -> AppError {
    AppError::new(
        "rangeDiffRefused",
        message,
        Some("Compare a smaller linear series, or inspect the revisions in local Git."),
    )
}

/// Compare captured endpoints without resolving moving refs or fetching objects.
pub fn compare_rebase_revisions(
    path: &Path,
    comparison: &RebaseComparison,
) -> Result<String, AppError> {
    let pairs = [
        (&comparison.previous_base, &comparison.previous_tip),
        (&comparison.current_base, &comparison.current_tip),
    ];
    for (base, tip) in pairs {
        validate_commit_oid(base)?;
        validate_commit_oid(tip)?;
    }
    git_cancellation::inspect_within(Duration::from_secs(20), || {
        without_lazy_fetch(|| {
            exchange_files::require_local_exchange_objects(path)?;
            let previous = linear_range(path, pairs[0].0, pairs[0].1)?;
            let current = linear_range(path, pairs[1].0, pairs[1].1)?;
            read_range_diff(path, &previous, &current)?
                .ok_or_else(|| range_diff_refused("The range diff exceeds the display limit."))
        })
    })
}

pub(super) fn linear_range(path: &Path, base: &str, tip: &str) -> Result<String, AppError> {
    let base = base.to_ascii_lowercase();
    let tip = tip.to_ascii_lowercase();
    let range = format!("{base}..{tip}");
    let limit = format!("--max-count={}", MAX_COMPARED_COMMITS + 1);
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "--no-replace-objects",
            "rev-list",
            "--parents",
            "--reverse",
            &limit,
            &range,
            "--",
        ],
        8192,
    )?;
    ensure_success("read the captured rebase range", &output)?;
    let output = String::from_utf8_lossy(&output.stdout);
    let mut parent = base.as_str();
    let mut count = 0;
    for entry in output.lines() {
        let mut fields = entry.split_whitespace();
        let commit = fields.next().unwrap_or_default();
        if fields.next() != Some(parent) || fields.next().is_some() {
            return Err(range_diff_refused(
                "The captured commits are not a linear series.",
            ));
        }
        parent = commit;
        count += 1;
    }
    if truncated || count == 0 || count > MAX_COMPARED_COMMITS || parent != tip {
        return Err(range_diff_refused(
            "Compare between 1 and 50 commits on either side.",
        ));
    }
    Ok(range)
}

fn read_range_diff(path: &Path, previous: &str, current: &str) -> Result<Option<String>, AppError> {
    let (output, truncated) = run_git_with_stdout_limit(
        path,
        &[
            "--no-replace-objects",
            "range-diff",
            "--no-color",
            "--no-dual-color",
            "--no-notes",
            "--no-ext-diff",
            "--no-textconv",
            "--creation-factor=60",
            previous,
            current,
            "--",
        ],
        128 * 1024,
    )?;
    if truncated {
        return Ok(None);
    }
    ensure_success("compare the reviewed patch revisions", &output)?;
    Ok(Some(String::from_utf8_lossy(&output.stdout).into_owned()))
}

/// Show Git's human-readable comparison; it is not a patch to apply.
pub fn compare_mail_patch_revisions(
    path: &Path,
    request: &MailPatchRequest,
    previous_base: &str,
    previous_tip: &str,
) -> Result<String, AppError> {
    validate_commit_oid(previous_base)?;
    validate_commit_oid(previous_tip)?;
    if request.oids.len() > MAX_COMPARED_COMMITS {
        return Err(refused(
            "Compare up to 50 patches per revision, or use local git range-diff.",
        ));
    }
    git_cancellation::inspect_within(Duration::from_secs(20), || {
        without_lazy_fetch(|| {
            reviewed_series(path, request)?;
            let selected = normalized_selection(&request.oids)?;
            let (_, current_base) = read_commits(path, &selected)?;
            let current_base = current_base
                .ok_or_else(|| refused("Choose a current series with a base commit."))?;
            let current_tip = selected
                .last()
                .ok_or_else(|| refused("Choose a current patch series."))?;
            let previous_base = previous_base.to_ascii_lowercase();
            let previous = format!("{previous_base}..{}", previous_tip.to_ascii_lowercase());
            let limit = format!("--max-count={}", MAX_COMPARED_COMMITS + 1);
            let (output, truncated) = run_git_with_stdout_limit(
                path,
                &[
                    "--no-replace-objects",
                    "rev-list",
                    "--reverse",
                    &limit,
                    &previous,
                    "--",
                ],
                8192,
            )?;
            ensure_success("read the previous patch range", &output)?;
            let previous_oids = String::from_utf8_lossy(&output.stdout)
                .lines()
                .map(str::to_owned)
                .collect::<Vec<_>>();
            if truncated || previous_oids.is_empty() || previous_oids.len() > MAX_COMPARED_COMMITS {
                return Err(refused(
                    "Choose a previous range containing 1 to 50 patches.",
                ));
            }
            let earlier = create_series(
                path,
                &normalized_selection(&previous_oids)?,
                None,
                None,
                None,
                None,
                false,
            )?;
            if earlier.base_commit.as_deref() != Some(previous_base.as_str()) {
                return Err(refused(
                    "The previous base must be the direct parent of the first patch in a linear series.",
                ));
            }
            let current = format!("{current_base}..{current_tip}");
            read_range_diff(path, &previous, &current)?.ok_or_else(|| {
                refused("The range diff exceeds the display limit. Compare a smaller series.")
            })
        })
    })
}

/// Explicit `git am` options so configured three-way fallback, scissors,
/// message IDs, CR stripping, whitespace fixing and rerere staging cannot
/// change what was reviewed. Configured hooks and commit signing still apply.
const AM_ARGS: &[&str] = &[
    "-c",
    "apply.ignoreWhitespace=false",
    "am",
    "-k",
    "--no-3way",
    "--no-scissors",
    "--no-message-id",
    "--keep-cr",
    "--no-rerere-autoupdate",
    "--whitespace=nowarn",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MailPatchImportRequest {
    pub file: String,
    pub bytes: usize,
    pub fingerprint: String,
    pub head_oid: String,
    pub branch: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchEntry {
    pub author_name: String,
    pub author_email: String,
    pub subject: String,
    pub empty: bool,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchImportReview {
    pub request: MailPatchImportRequest,
    pub patches: Vec<MailPatchEntry>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum MailPatchAction {
    Continue,
    Skip,
    Abort,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct MailPatchProgress {
    pub stopped: bool,
    pub current: Option<usize>,
    pub total: Option<usize>,
    pub message: String,
    pub recovery_ref: Option<String>,
}

fn io_error(error: std::io::Error) -> AppError {
    refused(format!("Mail-patch file access failed: {error}"))
}

fn git_directory(path: &Path) -> Result<PathBuf, AppError> {
    let output = run_git(path, &["rev-parse", "--absolute-git-dir"])?;
    ensure_success("locate mail-patch metadata", &output)?;
    let directory = std::str::from_utf8(&output.stdout)
        .ok()
        .and_then(|value| value.strip_suffix('\n'))
        .ok_or_else(|| refused("Git metadata path is not complete UTF-8."))?;
    Ok(PathBuf::from(directory))
}

fn read_series(file: &Path) -> Result<Vec<u8>, AppError> {
    if !fs::symlink_metadata(file).map_err(io_error)?.is_file() {
        return Err(refused(
            "Choose a regular mail-patch file, not a symlink or special device.",
        ));
    }
    let mut bytes = Vec::new();
    fs::File::open(file)
        .map_err(io_error)?
        .take((MAX_MAIL_PATCH_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(io_error)?;
    if bytes.is_empty() || bytes.len() > MAX_MAIL_PATCH_BYTES {
        return Err(refused(
            "A complete mail-patch series must contain 1 byte to 16 MiB; partial imports are not offered.",
        ));
    }
    Ok(bytes)
}

/// Clean tracked state on a committed local branch. Untracked files may stay:
/// Git refuses to overwrite them while applying.
fn import_preflight(path: &Path) -> Result<(String, String), AppError> {
    exchange_files::require_local_exchange_objects(path)?;
    let status = read_status_with_limit_mode(path, 1, "no")?;
    if status.merge_in_progress
        || status.rebase_in_progress
        || status.mail_patch_in_progress
        || status.history_operation.is_some()
        || status.bisect_in_progress
        || status.rebase_split.is_some()
    {
        return Err(refused(
            "Finish or abort the active Git operation before applying mail patches.",
        ));
    }
    require_no_git_sequence(path)?;
    if status.entry_count != 0 || status.entries_truncated {
        return Err(refused(
            "Applying mail patches requires no staged, unstaged or conflicted tracked changes. Commit, stash or discard them first.",
        ));
    }
    require_visible_replay_index(path)?;
    let (flags, truncated) =
        run_git_with_stdout_limit(path, &["ls-files", "-v", "-z"], MAX_METADATA_BYTES)?;
    ensure_success(
        "inspect excluded paths before applying mail patches",
        &flags,
    )?;
    if truncated
        || flags
            .stdout
            .split(|byte| *byte == 0)
            .any(|record| record.starts_with(b"S ") || record.starts_with(b"s "))
    {
        return Err(refused(
            "Sparse or skip-worktree entries prevent complete mail-patch application. Restore a full working tree first.",
        ));
    }
    let head = run_git(path, &["rev-parse", "--verify", "HEAD^{commit}"])?;
    ensure_success("identify the mail-patch base commit", &head).map_err(|_| {
        refused("Applying mail patches here requires a branch with at least one commit.")
    })?;
    let head = String::from_utf8(head.stdout)
        .ok()
        .and_then(|value| value.strip_suffix('\n').map(str::to_owned))
        .ok_or_else(|| refused("HEAD is not a complete commit ID."))?;
    validate_commit_oid(&head)?;
    let branch = run_git(path, &["symbolic-ref", "-q", "HEAD"])?;
    let branch = String::from_utf8(branch.stdout)
        .ok()
        .and_then(|value| value.strip_suffix('\n').map(str::to_owned))
        .filter(|value| value.starts_with("refs/heads/"))
        .ok_or_else(|| {
            refused("Check out a local branch before applying mail patches; detached HEAD is not supported here.")
        })?;
    Ok((head, branch))
}

fn temporary_directory(path: &Path) -> Result<PathBuf, AppError> {
    let id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| refused("The system clock is invalid."))?
        .as_nanos();
    let directory =
        git_directory(path)?.join(format!("git-khronos-mail-{id}-{}.tmp", std::process::id()));
    fs::create_dir(&directory).map_err(io_error)?;
    Ok(directory)
}

fn captured<T>(
    path: &Path,
    bytes: &[u8],
    action: impl FnOnce(&Path, &Path) -> Result<T, AppError>,
) -> Result<T, AppError> {
    let directory = temporary_directory(path)?;
    let series = directory.join("series");
    let result = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&series)
        .and_then(|mut output| output.write_all(bytes).and_then(|_| output.sync_all()))
        .map_err(io_error)
        .and_then(|_| action(&directory, &series));
    match fs::remove_dir_all(&directory) {
        Ok(()) => result,
        Err(error) => Err(refused(format!(
            "Mail-patch operation {} and temporary capture cleanup failed at '{}': {error}. Inspect the repository before retrying.",
            match result {
                Ok(_) => "finished".into(),
                Err(error) => format!("failed ({})", error.message),
            },
            directory.display()
        ))),
    }
}

fn mail_info(path: &Path, part: &Path, directory: &Path) -> Result<MailPatchEntry, AppError> {
    let message = directory.join("msg");
    let patch = directory.join("patch");
    let output = crate::git_in(path)
        .args(["mailinfo", "-k", "--no-scissors"])
        .arg(&message)
        .arg(&patch)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .stdin(fs::File::open(part).map_err(io_error)?)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(io_error)?;
    ensure_success("read mail-patch author and subject", &output)?;
    if output.stdout.len() > MAX_METADATA_BYTES {
        return Err(refused(
            "Mail-patch header information exceeds the review limit.",
        ));
    }
    let text = String::from_utf8(output.stdout)
        .map_err(|_| refused("Mail-patch author or subject is not UTF-8."))?;
    let field = |name: &str| {
        text.lines()
            .find_map(|line| line.strip_prefix(name))
            .unwrap_or_default()
            .to_owned()
    };
    let entry = MailPatchEntry {
        author_name: field("Author: "),
        author_email: field("Email: "),
        subject: field("Subject: "),
        empty: fs::metadata(&patch).map_err(io_error)?.len() == 0,
    };
    if entry.author_email.is_empty() {
        return Err(refused(
            "Every mail patch must name its author with an email address.",
        ));
    }
    Ok(entry)
}

fn inspect_series(
    path: &Path,
    directory: &Path,
    series: &Path,
) -> Result<Vec<MailPatchEntry>, AppError> {
    let parts = directory.join("parts");
    fs::create_dir(&parts).map_err(io_error)?;
    let output = run_git(
        path,
        &[
            "mailsplit",
            "--keep-cr",
            &format!("-o{}", parts.display()),
            series
                .to_str()
                .ok_or_else(|| refused("Captured series path is not UTF-8."))?,
        ],
    )?;
    ensure_success("split the mail-patch series", &output)?;
    let count = std::str::from_utf8(&output.stdout)
        .ok()
        .and_then(|value| value.trim().parse::<usize>().ok())
        .ok_or_else(|| refused("Git did not report a complete mail-patch count."))?;
    if count == 0 || count > MAX_MAIL_PATCH_COMMITS {
        return Err(refused(format!(
            "A mail-patch series must contain 1 to {MAX_MAIL_PATCH_COMMITS} patches."
        )));
    }
    (1..=count)
        .map(|number| mail_info(path, &parts.join(format!("{number:04}")), directory))
        .collect()
}

pub fn review_mail_patch_import(
    path: &Path,
    file: &Path,
) -> Result<MailPatchImportReview, AppError> {
    let (head_oid, branch) = import_preflight(path)?;
    let bytes = read_series(file)?;
    let patches = captured(path, &bytes, |directory, series| {
        inspect_series(path, directory, series)
    })?;
    Ok(MailPatchImportReview {
        request: MailPatchImportRequest {
            file: file
                .to_str()
                .ok_or_else(|| refused("Mail-patch file path is not UTF-8."))?
                .into(),
            bytes: bytes.len(),
            fingerprint: fingerprint(&bytes)?,
            head_oid,
            branch,
            count: patches.len(),
        },
        patches,
    })
}

fn progress(
    path: &Path,
    message: String,
    recovery_ref: Option<String>,
) -> Result<MailPatchProgress, AppError> {
    let directory = git_directory(path)?.join("rebase-apply");
    let stopped = directory.join("applying").is_file();
    let number = |name: &str| {
        let mut value = String::new();
        fs::File::open(directory.join(name))
            .and_then(|file| file.take(32).read_to_string(&mut value))
            .ok()
            .and_then(|_| value.trim().parse().ok())
    };
    Ok(MailPatchProgress {
        stopped,
        current: stopped.then(|| number("next")).flatten(),
        total: stopped.then(|| number("last")).flatten(),
        message,
        recovery_ref,
    })
}

fn report(output: &Output) -> String {
    let mut text =
        String::from_utf8_lossy(&[&output.stdout[..], &output.stderr[..]].concat()).into_owned();
    if text.len() > 64 * 1024 {
        let mut end = 64 * 1024;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        text.push_str("\n[report truncated]");
    }
    redact_url_credentials(&text)
}

pub fn import_mail_patch(
    path: &Path,
    request: &MailPatchImportRequest,
) -> Result<MailPatchProgress, AppError> {
    let (head, branch) = import_preflight(path)?;
    let bytes = read_series(Path::new(&request.file))?;
    if head != request.head_oid
        || branch != request.branch
        || bytes.len() != request.bytes
        || fingerprint(&bytes)? != request.fingerprint
    {
        return Err(refused(
            "The mail-patch file, HEAD or branch changed after review. No patch was applied.",
        ));
    }
    captured(path, &bytes, |directory, series| {
        if inspect_series(path, directory, series)?.len() != request.count {
            return Err(refused(
                "The reviewed patch count changed. No patch was applied.",
            ));
        }
        if import_preflight(path)? != (head.clone(), branch.clone()) {
            return Err(refused(
                "Repository state changed during preparation. No patch was applied.",
            ));
        }
        let recovery = preserve_reference(
            path,
            &head,
            &format!("Before applying mail patches to {branch}"),
        )?;
        let mut args = AM_ARGS.to_vec();
        let file = series
            .to_str()
            .ok_or_else(|| refused("Captured series path is not UTF-8."))?;
        args.push(file);
        let output = run_git(path, &args)?;
        let state = progress(path, report(&output), Some(recovery.clone()))?;
        if output.status.success() || state.stopped {
            return Ok(state);
        }
        Err(AppError::new(
            "mailPatchImportFailed",
            format!("Git could not apply the mail patches: {}", state.message),
            Some(&format!(
                "The original branch tip is preserved at {recovery}. Inspect the branch and working tree before retrying."
            )),
        ))
    })
}

pub fn control_mail_patch(
    path: &Path,
    action: MailPatchAction,
) -> Result<MailPatchProgress, AppError> {
    if !progress(path, String::new(), None)?.stopped {
        return Err(refused(
            "No mail-patch application is waiting for a decision.",
        ));
    }
    use merge_checkout_guard::RecoveryReset;
    let (flag, reset) = match action {
        MailPatchAction::Continue => ("--continue", None),
        MailPatchAction::Skip => ("--skip", Some(RecoveryReset::MailPatchSkip)),
        MailPatchAction::Abort => ("--abort", Some(RecoveryReset::MailPatchAbort)),
    };
    if let Some(reset) = reset {
        merge_checkout_guard::ensure_recovery_reset_preserves_ignored_files(path, reset)?;
    }
    let output = run_git(path, &["am", flag])?;
    let state = progress(path, report(&output), None)?;
    if output.status.success() || state.stopped {
        return Ok(state);
    }
    Err(AppError::new(
        "mailPatchControlFailed",
        format!(
            "Git could not {} the mail-patch application: {}",
            &flag[2..],
            state.message
        ),
        Some(
            "Inspect the branch and working tree; a recovery reference was created before application began.",
        ),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct Fixture {
        directory: PathBuf,
        source: PathBuf,
    }
    impl Fixture {
        fn new() -> Self {
            let id = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let directory =
                std::env::temp_dir().join(format!("khronos-mail-{}-{id}", std::process::id()));
            let source = directory.join("source");
            Self::repository(&source);
            Self { directory, source }
        }
        fn repository(path: &Path) {
            fs::create_dir_all(path).unwrap();
            for args in [
                vec!["init", "-b", "main"],
                vec!["config", "user.name", "Mail Author"],
                vec!["config", "user.email", "mail@example.test"],
                vec!["config", "commit.gpgsign", "false"],
            ] {
                Self::git(path, &args);
            }
        }
        fn git(path: &Path, args: &[&str]) {
            run_mutation(path, args, "prepare owned mail-patch fixture").unwrap();
        }
        fn output(path: &Path, args: &[&str]) -> Vec<u8> {
            let output = run_git(path, args).unwrap();
            ensure_success("inspect owned mail-patch fixture", &output).unwrap();
            output.stdout
        }
        fn commit(&self, file: &str, contents: &[u8], message: &str) -> String {
            fs::write(self.source.join(file), contents).unwrap();
            Self::git(&self.source, &["add", "."]);
            Self::git(&self.source, &["commit", "-m", message]);
            Self::head(&self.source)
        }
        fn head(path: &Path) -> String {
            String::from_utf8(Self::output(path, &["rev-parse", "HEAD"]))
                .unwrap()
                .trim()
                .into()
        }
        fn history(path: &Path) -> Vec<u8> {
            Self::output(path, &["log", "--format=%T%x00%an%x00%ae%x00%ad%x00%B%x00"])
        }
        fn apply(target: &Path, series: &Path) {
            Self::git(
                target,
                &[
                    "am",
                    "-k",
                    "--no-3way",
                    "--no-scissors",
                    "--no-message-id",
                    "--empty=keep",
                    series.to_str().unwrap(),
                ],
            );
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            fs::remove_dir_all(&self.directory).unwrap();
        }
    }

    #[test]
    fn previews_exact_reviewed_message_and_rejects_a_stale_fingerprint() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "base");
        let first = fixture.commit("text", b"one", "subsystem: first\n\nFrom literal");
        let second = fixture.commit("text", b"two", "subsystem: second");
        let review =
            review_mail_patch_export_with_version(&fixture.source, &[first, second], Some(2))
                .unwrap();
        let destination = fixture.directory.join("message-preview");
        export_mail_patch_files(&fixture.source, &review.request, &destination).unwrap();
        for (index, name) in ["0001.patch", "0002.patch"].into_iter().enumerate() {
            let preview =
                preview_mail_patch_message(&fixture.source, &review.request, index as u32).unwrap();
            let exported = fs::read(destination.join(name)).unwrap();
            assert_eq!(preview.filename, name);
            assert_eq!(preview.text.as_bytes(), exported);
            assert_eq!(preview.bytes, exported.len());
            assert!(!preview.truncated && !preview.lossy);
        }
        assert!(preview_mail_patch_message(&fixture.source, &review.request, 2).is_err());
        let mut stale = review.request;
        stale.fingerprint.clear();
        assert!(preview_mail_patch_message(&fixture.source, &stale, 0).is_err());
    }

    #[test]
    fn message_preview_bounds_utf8_prefix_and_marks_non_utf8_bytes() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "base");
        let mut content = b"first line with raw byte \xff\n".to_vec();
        content.extend_from_slice("éclair and 雪\n".repeat(6000).as_bytes());
        let tip = fixture.commit("text", &content, "replace text");
        let review =
            review_mail_patch_export_with_version(&fixture.source, &[tip], Some(1)).unwrap();
        let messages = reviewed_submission_messages(&fixture.source, &review.request).unwrap();
        let preview = preview_mail_patch_message(&fixture.source, &review.request, 0).unwrap();
        assert!(preview.truncated && preview.lossy);
        assert_eq!(preview.bytes, messages[0].len());
        assert!(preview.bytes > 64 * 1024);
        assert!(preview.text.contains("raw byte \u{fffd}"));
        let exact = String::from_utf8_lossy(&messages[0]);
        assert!(exact.starts_with(&preview.text));
    }

    #[test]
    fn complete_series_round_trips_exact_history_despite_hostile_configuration() {
        let fixture = Fixture::new();
        let root = fixture.commit("text", b"one\n", "[tag] Root subject");
        Fixture::git(
            &fixture.source,
            &["commit", "--allow-empty", "-m", "Empty step"],
        );
        let empty = Fixture::head(&fixture.source);
        let binary = fixture.commit(
            "binary",
            &[0, 1, 255, 2],
            "Binary payload\n\nFrom the body\n>From quoted",
        );
        Fixture::git(
            &fixture.source,
            &["notes", "add", "-m", "private note", "HEAD"],
        );
        for (key, value) in [
            ("format.mboxrd", "true"),
            ("format.signOff", "true"),
            ("format.headers", "X-Owned: header"),
            ("format.coverLetter", "true"),
            ("format.numbered", "true"),
            ("format.notes", "true"),
            ("format.signature", "owned signature"),
            ("diff.noprefix", "true"),
            ("diff.context", "0"),
            ("diff.external", "false"),
            ("diff.renames", "copies"),
        ] {
            Fixture::git(&fixture.source, &["config", key, value]);
        }
        let selection = vec![root.clone(), empty.clone(), binary.to_uppercase()];
        let review = match review_mail_patch_export(&fixture.source, &selection) {
            Err(error) if error.kind == "mailPatchEmptyCommitsUnsupported" => return,
            result => result.unwrap(),
        };
        assert_eq!(review.request.oids, vec![root, empty, binary]);
        assert!(review.base_commit.is_none());
        assert!(review.commits[0].root && !review.commits[0].empty);
        assert!(review.commits[1].empty && !review.commits[2].empty);
        assert_eq!(review.commits[0].subject, "[tag] Root subject");
        let file = fixture.directory.join("series.mbox");
        assert_eq!(
            export_mail_patch(&fixture.source, &review.request, &file).unwrap(),
            review.request.bytes
        );
        let series = fs::read(&file).unwrap();
        for absent in [
            "Signed-off-by",
            "X-Owned",
            "private note",
            "owned signature",
            "[PATCH",
        ] {
            assert!(
                !String::from_utf8_lossy(&series).contains(absent),
                "{absent}"
            );
        }
        let target = fixture.directory.join("target");
        Fixture::repository(&target);
        Fixture::apply(&target, &file);
        assert_eq!(Fixture::history(&target), Fixture::history(&fixture.source));
        let existing = fs::read(&file).unwrap();
        assert!(export_mail_patch(&fixture.source, &review.request, &file).is_err());
        assert_eq!(fs::read(&file).unwrap(), existing);
    }

    #[test]
    fn review_distinguishes_a_real_sign_off_trailer_from_a_mention_in_the_body() {
        let fixture = Fixture::new();
        let mention = fixture.commit(
            "text",
            b"one",
            "Mention\n\nSigned-off-by: Person <p@example.test>\n\nThat line is only an example.",
        );
        let signed = fixture.commit(
            "text",
            b"two",
            "Sign off\n\nImplementation details.\n\nSigned-off-by: Person <p@example.test>",
        );
        let review = review_mail_patch_export(&fixture.source, &[mention, signed]).unwrap();
        assert!(!review.commits[0].has_sign_off);
        assert!(review.commits[1].has_sign_off);
    }

    #[test]
    fn submission_series_has_reviewed_base_and_versioned_subjects() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base", "Base");
        let separator = format!("From {} Mon Sep 17 00:00:00 2001", "a".repeat(40));
        let first = fixture.commit(
            "text",
            b"one",
            &format!("subsystem: first change\n\n{separator}\n>From literal"),
        );
        let second = fixture.commit("text", b"two", "subsystem: second change");
        let oids = [first, second];
        let review =
            review_mail_patch_export_with_version(&fixture.source, &oids, Some(2)).unwrap();
        let file = fixture.directory.join("submission.mbox");
        export_mail_patch(&fixture.source, &review.request, &file).unwrap();
        let contents = fs::read_to_string(&file).unwrap();
        assert!(contents.contains("Subject: [PATCH v2 1/2] subsystem: first change"));
        assert!(contents.contains("Subject: [PATCH v2 2/2] subsystem: second change"));
        assert!(contents.contains(&format!("base-commit: {base}")));
        let messages = fixture.directory.join("messages");
        fs::create_dir(&messages).unwrap();
        let output_dir = format!("-o{}", messages.display());
        let count = Fixture::output(
            &fixture.source,
            &[
                "mailsplit",
                "--mboxrd",
                &output_dir,
                "--",
                file.to_str().unwrap(),
            ],
        );
        assert_eq!(count, b"2\n");
        let first = fs::read_to_string(messages.join("0001")).unwrap();
        let second = fs::read_to_string(messages.join("0002")).unwrap();
        assert!(first.contains("Subject: [PATCH v2 1/2] subsystem: first change"));
        assert!(first.contains(&format!("base-commit: {base}")));
        assert!(first.contains(&format!("\n{separator}\n>From literal\n")));
        assert!(contents.contains(&format!("\n>{separator}\n>>From literal\n")));
        assert!(second.contains("Subject: [PATCH v2 2/2] subsystem: second change"));
        assert!(!second.contains("base-commit:"));
        let mut stale = review.request;
        stale.submission_version = Some(3);
        assert!(
            export_mail_patch(
                &fixture.source,
                &stale,
                &fixture.directory.join("stale.mbox")
            )
            .is_err()
        );
        assert!(review_mail_patch_export_with_version(&fixture.source, &oids, Some(0)).is_err());
        assert!(review_mail_patch_export_with_version(&fixture.source, &[base], Some(1)).is_err());
    }

    #[test]
    fn single_patch_notes_refuse_reserved_metadata_and_out_of_scope_drafts() {
        let original = b"From fixture\nSubject: [PATCH v2] Test\n\nBody.\n---\n 1 file changed\n\ndiff --git a/text b/text\n";
        let padded = format!("notes\n{}", " ".repeat(8192));
        for (count, version, cover, notes) in [
            (1, Some(2), false, "Changes\nbase-commit: unexpected"),
            (
                1,
                Some(2),
                false,
                "Changes\n prerequisite-patch-id: unexpected",
            ),
            (1, Some(2), false, "Changes\n>>From another mailbox"),
            (1, Some(2), false, &padded),
            (2, Some(2), false, "Ordinary notes"),
            (1, Some(1), false, "Ordinary notes"),
            (1, Some(2), true, "Ordinary notes"),
        ] {
            let mut patch = original.to_vec();
            assert!(
                add_single_patch_revision_notes(&mut patch, count, version, cover, Some(notes))
                    .is_err(),
                "{notes:.80}"
            );
            assert_eq!(patch, original);
        }
    }

    #[test]
    fn single_patch_revision_notes_are_reviewed_but_not_committed_when_applied() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let message = "subsystem: fix the issue\n\nPermanent explanation.\n\nSigned-off-by: Mail Author <mail@example.test>";
        let oid = fixture.commit("text", b"patch\n", message);
        let notes = "Changes in v2:\n- Clarify the café example.";
        let review = review_mail_patch_submission_with_notes(
            &fixture.source,
            std::slice::from_ref(&oid),
            Some(2),
            None,
            None,
            None,
            false,
            Some(notes.into()),
        )
        .unwrap();
        let file = fixture.directory.join("notes.mbox");
        export_mail_patch(&fixture.source, &review.request, &file).unwrap();
        let generated = fs::read_to_string(&file).unwrap();
        assert!(generated.contains(&format!("\n---\n{notes}\n\n")));
        assert!(generated.contains("Content-Type: text/plain; charset=UTF-8"));
        assert!(generated.contains(&format!("base-commit: {base}")));
        Fixture::git(&fixture.source, &["checkout", "--detach", &base]);
        Fixture::git(&fixture.source, &["am", file.to_str().unwrap()]);
        assert_eq!(
            Fixture::output(&fixture.source, &["show", "-s", "--format=%B"]),
            format!("{message}\n\n").as_bytes()
        );
        assert_eq!(fs::read(fixture.source.join("text")).unwrap(), b"patch\n");
        Fixture::git(&fixture.source, &["checkout", "main"]);
        let mut stale = review.request;
        stale.revision_notes = Some("Edited after review".into());
        assert!(
            export_mail_patch(
                &fixture.source,
                &stale,
                &fixture.directory.join("stale.mbox")
            )
            .is_err()
        );
        assert!(
            review_mail_patch_submission_with_notes(
                &fixture.source,
                &[oid],
                Some(2),
                None,
                None,
                None,
                false,
                Some("diff --git a/f b/f".into()),
            )
            .is_err()
        );
        let ambiguous = fixture.commit("text", b"new\n", "Subject\n\nbody\n---\nfooter");
        assert!(
            review_mail_patch_submission_with_notes(
                &fixture.source,
                &[ambiguous],
                Some(2),
                None,
                None,
                None,
                false,
                Some(notes.into()),
            )
            .is_err()
        );
    }

    #[test]
    fn submission_cover_letter_precedes_patches_and_keeps_revision_notes() {
        if !detect_git()
            .version
            .is_some_and(|version| version_at_least(&version, "2.43.0"))
        {
            return;
        }
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base", "Base");
        let oid = fixture.commit("text", b"patch", "subsystem: fix the issue");
        let separator = format!("From {} Mon Sep 17 00:00:00 2001", "a".repeat(40));
        let draft = format!(
            "subsystem: improve handling\n\nOverview.\n\nChanges in v2:\n- Explain scope.\n{separator}\n"
        );
        let selection = [oid];
        let review = review_mail_patch_export_with_cover(
            &fixture.source,
            &selection,
            Some(2),
            Some(draft.clone()),
        )
        .unwrap();
        let file = fixture.directory.join("cover.mbox");
        export_mail_patch(&fixture.source, &review.request, &file).unwrap();
        let contents = fs::read_to_string(&file).unwrap();
        let cover = contents
            .find("Subject: [PATCH v2 0/1] subsystem: improve handling")
            .unwrap();
        let patch = contents
            .find("Subject: [PATCH v2 1/1] subsystem: fix the issue")
            .unwrap();
        assert!(cover < patch);
        assert!(contents[..patch].contains("Changes in v2:\n- Explain scope."));
        assert!(contents[..patch].contains(&format!("base-commit: {base}")));
        assert!(contents[..patch].contains(&format!(">{separator}")));
        let mut stale = review.request;
        stale.cover_letter = Some(draft.replace("Overview.", "Changed after review."));
        assert!(
            export_mail_patch(
                &fixture.source,
                &stale,
                &fixture.directory.join("stale.mbox")
            )
            .is_err()
        );
        assert!(
            review_mail_patch_export_with_cover(&fixture.source, &selection, None, Some(draft))
                .is_err()
        );
    }

    #[test]
    fn separate_submission_export_matches_git_mailsplit_and_refuses_existing_destinations() {
        if !detect_git()
            .version
            .is_some_and(|version| version_at_least(&version, "2.43.0"))
        {
            return;
        }
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let first = fixture.commit("text", b"first", "First\n\n>From literal.");
        let second = fixture.commit("text", b"second", "Second");
        let review = review_mail_patch_export_with_cover(
            &fixture.source,
            &[first, second],
            Some(2),
            Some("Overview\n\nFrom notes.\n".into()),
        )
        .unwrap();
        let output = fixture.directory.join("individual");
        assert_eq!(
            export_mail_patch_files(&fixture.source, &review.request, &output).unwrap(),
            3
        );
        let mailbox = fixture.directory.join("series.mbox");
        export_mail_patch(&fixture.source, &review.request, &mailbox).unwrap();
        let baseline = fixture.directory.join("git-split");
        fs::create_dir(&baseline).unwrap();
        assert_eq!(
            Fixture::output(
                &fixture.source,
                &[
                    "mailsplit",
                    "--mboxrd",
                    &format!("-o{}", baseline.display()),
                    "--",
                    mailbox.to_str().unwrap()
                ]
            ),
            b"3\n"
        );
        for (native, git) in [
            ("0000-cover-letter.patch", "0001"),
            ("0001.patch", "0002"),
            ("0002.patch", "0003"),
        ] {
            assert_eq!(
                fs::read(output.join(native)).unwrap(),
                fs::read(baseline.join(git)).unwrap()
            );
        }
        assert!(export_mail_patch_files(&fixture.source, &review.request, &output).is_err());
        let inside = fixture.source.join("inside");
        assert!(export_mail_patch_files(&fixture.source, &review.request, &inside).is_err());
        assert!(!inside.exists());
        let mut stale = review.request;
        stale.fingerprint = "0".repeat(40);
        let target = fixture.directory.join("stale");
        assert!(export_mail_patch_files(&fixture.source, &stale, &target).is_err());
        assert!(!target.exists());
    }

    #[test]
    fn whitespace_check_sees_errors_in_each_patch_even_when_the_tip_fixes_them() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base\n", "Base");
        let bad = fixture.commit("text", b"bad \n", "Introduce whitespace");
        let fixed = fixture.commit("text", b"fixed\n", "Fix whitespace");
        let series =
            review_mail_patch_export(&fixture.source, &[bad.clone(), fixed.clone()]).unwrap();
        let result = check_mail_patch_whitespace(&fixture.source, &series.request).unwrap();
        assert!(!result.clean);
        assert!(result.findings.contains(&format!("Commit {bad}")));
        assert!(result.findings.contains("text:1: trailing whitespace"));
        let clean = review_mail_patch_export(&fixture.source, &[fixed]).unwrap();
        assert!(
            check_mail_patch_whitespace(&fixture.source, &clean.request)
                .unwrap()
                .clean
        );
        let mut stale = series.request;
        stale.fingerprint = "0".repeat(40);
        assert!(check_mail_patch_whitespace(&fixture.source, &stale).is_err());
    }

    #[test]
    fn kernel_checker_requires_trust_and_reads_the_reviewed_patch_without_cover() {
        if !Command::new("perl")
            .arg("-v")
            .output()
            .is_ok_and(|result| result.status.success())
        {
            return;
        }
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let oid = fixture.commit("text", b"one", "subsystem: patch");
        fs::create_dir(fixture.source.join("scripts")).unwrap();
        fs::write(fixture.source.join("MAINTAINERS"), "").unwrap();
        fs::write(fixture.source.join("Kconfig"), "").unwrap();
        let marker = fixture.source.join("called");
        fs::write(
            fixture.source.join("scripts/checkpatch.pl"),
            r#"
            use strict;
            open my $input, '<', $ARGV[-1] or die $!;
            local $/;
            my $patch = <$input>;
            die "unexpected input" unless $patch =~ /Subject: \[PATCH\] subsystem: patch/;
            open my $marker, '>', 'called' or die $!;
            print "WARNING: checked fixture patch\n";
            exit 1;
        "#,
        )
        .unwrap();
        let review =
            review_mail_patch_export_with_version(&fixture.source, &[oid], Some(1)).unwrap();
        assert!(check_kernel_mail_patches(&fixture.source, &review.request, false).is_err());
        assert!(!marker.exists());
        let mut stale = review.request.clone();
        stale.fingerprint = "0".repeat(40);
        assert!(check_kernel_mail_patches(&fixture.source, &stale, true).is_err());
        assert!(!marker.exists());
        let result = check_kernel_mail_patches(&fixture.source, &review.request, true).unwrap();
        assert!(marker.exists());
        assert!(!result.clean);
        assert!(result.findings.contains("WARNING: checked fixture patch"));
    }

    #[test]
    fn maintainer_suggestions_use_reviewed_patches_and_disable_history_fallback() {
        if !Command::new("perl")
            .arg("-v")
            .output()
            .is_ok_and(|result| result.status.success())
        {
            return;
        }
        let fixture = Fixture::new();
        fs::create_dir(fixture.source.join("drivers")).unwrap();
        fixture.commit("drivers/example.c", b"base", "Base");
        let first = fixture.commit("drivers/example.c", b"one", "drivers: first");
        let second = fixture.commit("drivers/example.c", b"two", "drivers: second");
        fs::create_dir(fixture.source.join("scripts")).unwrap();
        fs::write(fixture.source.join("MAINTAINERS"), "").unwrap();
        fs::write(fixture.source.join("Kconfig"), "").unwrap();
        fs::write(fixture.source.join("scripts/get_maintainer.pl"), r#"
            use strict;
            die "expected noninteractive metadata lookup" unless grep { $_ eq '--nogit-fallback' } @ARGV;
            open my $input, '<', $ARGV[-1] or die $!;
            local $/;
            my $patch = <$input>;
            die "unexpected input" unless $patch =~ /diff --git a\/drivers\/example.c/;
            if ($patch =~ /drivers: first/) {
                print "Fixture <fixture\@example.test> (maintainer:EXAMPLE)\n";
                print "FIXTURE\@example.test (reviewer:EXAMPLE)\n";
                print "list\@example.test (open list:EXAMPLE)\n";
                print "Header: bad\@example.test\n";
                print STDERR "warning\@example.test\n";
            }
        "#).unwrap();
        let review =
            review_mail_patch_export_with_version(&fixture.source, &[first, second], Some(1))
                .unwrap();
        assert!(suggest_kernel_mail_recipients(&fixture.source, &review.request, false).is_err());
        let suggestions =
            suggest_kernel_mail_recipients(&fixture.source, &review.request, true).unwrap();
        assert!(suggestions.report.contains("Patch 1/2"));
        assert!(suggestions.report.contains("fixture@example.test"));
        assert!(suggestions.report.contains("Patch 2/2"));
        assert!(suggestions.report.contains("No recipients suggested"));
        assert_eq!(
            suggestions.addresses,
            ["fixture@example.test", "list@example.test"]
        );
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "requires git-send-email on the program path"]
    fn isolated_send_email_dry_run_checks_real_git_output() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let first = fixture.commit("text", b"one", "First");
        let second = fixture.commit("text", b"two", "Second");
        let review = review_mail_patch_submission(
            &fixture.source,
            &[first, second],
            Some(2),
            Some("Cover\n\nContext.".into()),
            Some(MailPatchRecipients {
                to: vec!["dev@example.test".into(), "team@example.test".into()],
                cc: vec!["list@example.test".into()],
            }),
            None,
            false,
        )
        .unwrap();
        Fixture::git(
            &fixture.source,
            &["config", "sendemail.to", "not-reviewed@example.test"],
        );
        let sender = "sender@example.test";
        let expected =
            review_mail_delivery_envelope(&fixture.source, &review.request, sender).unwrap();
        assert_eq!(
            dry_run_mail_delivery(&fixture.source, &review.request, sender).unwrap(),
            expected
        );
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "requires git-send-email on the program path"]
    fn prepared_send_email_delivers_only_to_owned_capture_and_reports_partial_failure() {
        use std::os::unix::fs::PermissionsExt;
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let first = fixture.commit("text", b"one", "Accepted");
        let second = fixture.commit("text", b"two", "Refused");
        let third = fixture.commit("text", b"three", "Never attempted");
        let review = review_mail_patch_submission(
            &fixture.source,
            &[first, second, third],
            Some(1),
            None,
            Some(MailPatchRecipients {
                to: vec!["dev@example.test".into()],
                cc: vec!["list@example.test".into()],
            }),
            None,
            false,
        )
        .unwrap();
        let transport = fixture.directory.join("owned-sendmail");
        let capture = fixture.directory.join("captured-messages");
        fs::write(
            &transport,
            r#"#!/bin/sh
out="$(dirname "$0")/captured-messages"
printf 'MESSAGE %s\n' "$*" >> "$out"
cat > "$out.last"
cat "$out.last" >> "$out"
if grep -q '^Subject: .*Refused' "$out.last"; then exit 67; fi
"#,
        )
        .unwrap();
        fs::set_permissions(&transport, fs::Permissions::from_mode(0o700)).unwrap();
        let prepared =
            prepare_mail_delivery(&fixture.source, &review.request, "sender@example.test").unwrap();
        assert_eq!(prepared.envelope().messages.len(), 3);
        prepared.recheck(&fixture.source, &review.request).unwrap();
        let mut stale = review.request.clone();
        stale.fingerprint.clear();
        assert!(prepared.recheck(&fixture.source, &stale).is_err());
        assert!(
            !capture.exists(),
            "preview and stale reviews must not invoke sendmail"
        );
        let error = prepared.deliver_through(&transport).unwrap_err();
        assert_eq!(error.kind, "mailDeliveryUnconfirmed");
        let accepted = fs::read_to_string(capture).unwrap();
        assert_eq!(
            accepted
                .matches("MESSAGE -i dev@example.test list@example.test")
                .count(),
            2
        );
        assert!(accepted.contains("From: sender@example.test"));
        assert!(accepted.contains("Subject: [PATCH 1/3] Accepted"));
        assert!(accepted.contains("Subject: [PATCH 2/3] Refused"));
        assert!(!accepted.contains("Never attempted"));

        let retry_fixture = review_mail_patch_submission(
            &fixture.source,
            &[review.request.oids[2].clone()],
            Some(1),
            None,
            review.request.recipients.clone(),
            None,
            false,
        )
        .unwrap();
        let one = prepare_mail_delivery(
            &fixture.source,
            &retry_fixture.request,
            "sender@example.test",
        )
        .unwrap();
        assert_eq!(one.deliver_through(&transport).unwrap(), 1);
    }

    #[test]
    fn delivery_review_matches_cover_and_patch_recipients_and_refuses_stale_bytes() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let first = fixture.commit("text", b"one", "First");
        let second = fixture.commit("text", b"two", "Second");
        let to = vec!["maintainer@example.test".into(), "peer@example.test".into()];
        let cc = vec!["list@example.test".into(), "reviewer@example.test".into()];
        let review = review_mail_patch_submission(
            &fixture.source,
            &[first, second],
            Some(2),
            Some("Cover\n\nContext.".into()),
            Some(MailPatchRecipients {
                to: to.clone(),
                cc: cc.clone(),
            }),
            None,
            false,
        )
        .unwrap();
        let envelope =
            review_mail_delivery_envelope(&fixture.source, &review.request, "sender@example.test")
                .unwrap();
        assert_eq!(envelope.to, to);
        assert_eq!(envelope.cc, cc);
        assert_eq!(envelope.sender, "sender@example.test");
        assert_eq!(envelope.messages[0].filename, "0000-cover-letter.patch");
        assert_eq!(envelope.messages[2].subject, "[PATCH v2 2/2] Second");
        let mut stale = review.request;
        stale.fingerprint.clear();
        assert!(
            review_mail_delivery_envelope(&fixture.source, &stale, "sender@example.test").is_err()
        );
    }

    #[test]
    fn submission_export_uses_only_explicit_reviewed_recipients() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let oid = fixture.commit("text", b"one", "Example");
        Fixture::git(
            &fixture.source,
            &["config", "format.to", "unexpected@example.test"],
        );
        Fixture::git(
            &fixture.source,
            &["config", "format.cc", "unexpected-list@example.test"],
        );
        let addrs = MailPatchRecipients {
            to: vec!["maintainer@example.test".into()],
            cc: vec!["list@example.test".into()],
        };
        let review = review_mail_patch_submission(
            &fixture.source,
            std::slice::from_ref(&oid),
            Some(1),
            None,
            Some(addrs),
            None,
            false,
        )
        .unwrap();
        let file = fixture.directory.join("recipients.mbox");
        export_mail_patch(&fixture.source, &review.request, &file).unwrap();
        let text = fs::read_to_string(&file).unwrap();
        assert!(text.contains("\nTo: maintainer@example.test\n"));
        assert!(text.contains("\nCc: list@example.test\n"));
        assert!(!text.contains("unexpected"));
        let mut altered = review.request;
        altered.recipients.as_mut().unwrap().cc = vec!["other@example.test".into()];
        let target = fixture.directory.join("changed.mbox");
        assert!(export_mail_patch(&fixture.source, &altered, &target).is_err());
        assert!(!target.exists());
        for bad in [
            "name <a@example.test>",
            "a@example.test\nBcc: other@example.test",
            "a@@example.test",
        ] {
            let bad = MailPatchRecipients {
                to: vec![bad.into()],
                cc: vec![],
            };
            assert!(
                review_mail_patch_submission(
                    &fixture.source,
                    std::slice::from_ref(&oid),
                    Some(1),
                    None,
                    Some(bad),
                    None,
                    false,
                )
                .is_err()
            );
        }
    }

    #[test]
    fn submission_reply_header_matches_the_reviewed_message_id() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let oid = fixture.commit("text", b"one", "Example");
        let ids = [oid];
        let review = review_mail_patch_submission(
            &fixture.source,
            &ids,
            Some(2),
            None,
            None,
            Some("<v1.123+test@example.test>".into()),
            false,
        )
        .unwrap();
        assert_eq!(
            review.request.in_reply_to.as_deref(),
            Some("v1.123+test@example.test")
        );
        let destination = fixture.directory.join("reply.mbox");
        export_mail_patch(&fixture.source, &review.request, &destination).unwrap();
        let mail = fs::read_to_string(destination).unwrap();
        assert!(mail.contains("\nIn-Reply-To: <v1.123+test@example.test>\n"));
        assert!(mail.contains("\nReferences: <v1.123+test@example.test>\n"));
        let mut stale = review.request;
        stale.in_reply_to = Some("changed@example.test".into());
        assert!(
            export_mail_patch(
                &fixture.source,
                &stale,
                &fixture.directory.join("rejected.mbox")
            )
            .is_err()
        );
        for bad in [
            "https://lore.kernel.org/123",
            "a@example.test> <b@example.test",
            "a@example.test\nBcc: b@example.test",
        ] {
            assert!(
                review_mail_patch_submission(
                    &fixture.source,
                    &ids,
                    Some(2),
                    None,
                    None,
                    Some(bad.into()),
                    false,
                )
                .is_err()
            );
        }
    }

    #[test]
    fn export_regeneration_respects_an_existing_deadline_without_creating_the_destination() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let oid = fixture.commit("text", b"patch", "Patch");
        let review =
            review_mail_patch_export_with_version(&fixture.source, &[oid], Some(1)).unwrap();
        let mailbox = fixture.directory.join("too-late.mbox");
        let error = git_cancellation::inspect(Duration::ZERO, || {
            export_mail_patch(&fixture.source, &review.request, &mailbox)
        })
        .unwrap_err();
        assert_eq!(error.kind, "mailPatchPreparationTimeout");
        assert!(!mailbox.exists());
        let folder = fixture.directory.join("too-late");
        let error = git_cancellation::inspect(Duration::ZERO, || {
            export_mail_patch_files(&fixture.source, &review.request, &folder)
        })
        .unwrap_err();
        assert_eq!(error.kind, "mailPatchPreparationTimeout");
        assert!(!folder.exists());
    }

    #[test]
    fn range_diff_compares_exact_linear_revisions_without_moving_head() {
        let fixture = Fixture::new();
        let unrelated = fixture.commit("base", b"initial", "Initial");
        let base = fixture.commit("text", b"base\n", "Base");
        let old = fixture.commit(
            "text",
            b"common one\ncommon two\ncommon three\ncommon four\ncommon five\nold\n",
            "Refine the fixture",
        );
        Fixture::git(&fixture.source, &["checkout", "--detach", &base]);
        let new = fixture.commit(
            "text",
            b"common one\ncommon two\ncommon three\ncommon four\ncommon five\nnew\n",
            "Refine the fixture",
        );
        let review = review_mail_patch_export_with_version(
            &fixture.source,
            std::slice::from_ref(&new),
            Some(2),
        )
        .unwrap();
        let report =
            compare_mail_patch_revisions(&fixture.source, &review.request, &base, &old).unwrap();
        assert!(report.contains("Refine the fixture"));
        assert!(
            report.contains("-+old") && report.contains("++new"),
            "{report}"
        );
        assert!(
            compare_mail_patch_revisions(&fixture.source, &review.request, &old, &unrelated)
                .is_err()
        );
        assert_eq!(Fixture::head(&fixture.source), new);
        assert!(Fixture::output(&fixture.source, &["status", "--porcelain"]).is_empty());
    }

    #[test]
    fn rebase_range_diff_compares_captured_history_even_after_head_moves() {
        let fixture = Fixture::new();
        let base = fixture.commit("base", b"root", "Base");
        let old = fixture.commit("topic", b"reviewed work", "Topic before");
        Fixture::git(&fixture.source, &["checkout", "--detach", &base]);
        let onto = fixture.commit("onto", b"new base", "New base");
        let new = fixture.commit("topic", b"reviewed work", "Topic after");
        let head = fixture.commit("elsewhere", b"unrelated", "Not in the review");
        let mut comparison = RebaseComparison {
            previous_base: base.clone(),
            previous_tip: old,
            current_base: onto.clone(),
            current_tip: new,
        };
        let report = compare_rebase_revisions(&fixture.source, &comparison).unwrap();
        assert!(
            report.contains("Topic before") && report.contains("Topic after"),
            "{report}"
        );
        assert!(!report.contains("Not in the review"));
        comparison.current_tip = onto;
        assert_eq!(
            compare_rebase_revisions(&fixture.source, &comparison)
                .unwrap_err()
                .kind,
            "rangeDiffRefused"
        );
        comparison.current_base = comparison.previous_tip.clone();
        assert_eq!(
            compare_rebase_revisions(&fixture.source, &comparison)
                .unwrap_err()
                .kind,
            "rangeDiffRefused"
        );
        assert_eq!(Fixture::head(&fixture.source), head);
        assert!(Fixture::output(&fixture.source, &["status", "--porcelain"]).is_empty());
    }

    #[test]
    fn request_for_comments_marks_each_revision_message_and_invalidates_a_changed_review() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let first = fixture.commit("text", b"one", "subsystem: first change");
        let second = fixture.commit("text", b"two", "subsystem: second change");
        let oids = [first, second];
        let review =
            review_mail_patch_submission(&fixture.source, &oids, Some(2), None, None, None, true)
                .unwrap();
        assert_eq!(review.request.request_for_comments, Some(true));
        let output = fixture.directory.join("rfc");
        assert_eq!(
            export_mail_patch_files(&fixture.source, &review.request, &output).unwrap(),
            2
        );
        for (number, order) in [(1, "first"), (2, "second")] {
            let message = fs::read_to_string(output.join(format!("{number:04}.patch"))).unwrap();
            assert!(message.contains(&format!(
                "Subject: [RFC PATCH v2 {number}/2] subsystem: {order} change"
            )));
        }
        let mut altered = review.request;
        altered.request_for_comments = None;
        let stale_output = fixture.directory.join("stale-rfc");
        assert!(export_mail_patch_files(&fixture.source, &altered, &stale_output).is_err());
        assert!(!stale_output.exists());
        assert!(
            review_mail_patch_submission(&fixture.source, &oids, None, None, None, None, true)
                .is_err()
        );
    }

    #[test]
    fn first_submission_of_one_patch_is_not_numbered() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base", "Base");
        let oid = fixture.commit("text", b"one", "subsystem: first change");
        let case =
            create_series(&fixture.source, &[oid], Some(1), None, None, None, false).unwrap();
        assert!(
            String::from_utf8(case.bytes)
                .unwrap()
                .contains("Subject: [PATCH] subsystem: first change")
        );
    }

    #[test]
    fn partial_series_applies_on_the_original_parent_and_refuses_unsafe_selections() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let first = fixture.commit("text", b"first\n", "First");
        let second = fixture.commit("text", b"second\n", "Second");
        let third = fixture.commit("text", b"third\n", "Third");
        let review =
            review_mail_patch_export(&fixture.source, &[first.clone(), second.clone()]).unwrap();
        assert_eq!(review.base_commit.as_deref(), Some(base.as_str()));
        assert!(review.commits.iter().all(|commit| !commit.root));
        let file = fixture.directory.join("partial.mbox");
        export_mail_patch(&fixture.source, &review.request, &file).unwrap();
        let target = fixture.directory.join("target");
        Fixture::git(
            &fixture.directory,
            &[
                "clone",
                "--quiet",
                fixture.source.to_str().unwrap(),
                target.to_str().unwrap(),
            ],
        );
        Fixture::git(&target, &["reset", "--hard", &base]);
        Fixture::apply(&target, &file);
        assert_eq!(
            Fixture::output(&target, &["rev-parse", "HEAD^{tree}"]),
            Fixture::output(
                &fixture.source,
                &["rev-parse", &format!("{second}^{{tree}}")]
            )
        );
        for (selection, expected) in [
            (vec![], "between 1 and 500"),
            (vec![first.clone(), third.clone()], "consecutive"),
            (vec![second.clone(), first.clone()], "consecutive"),
            (vec![first.clone(), first.to_uppercase()], "only once"),
            (vec!["z".repeat(40)], "invalid"),
            (vec![first.clone(); 501], "between 1 and 500"),
        ] {
            let error = review_mail_patch_export(&fixture.source, &selection).unwrap_err();
            assert!(
                error.message.contains(expected),
                "{expected}: {}",
                error.message
            );
        }
        assert!(review_mail_patch_export(&fixture.source, &["0".repeat(40)]).is_err());
        Fixture::git(&fixture.source, &["checkout", "-q", "-b", "side", &base]);
        let side = fixture.commit("side", b"side\n", "Side");
        Fixture::git(&fixture.source, &["checkout", "-q", "main"]);
        Fixture::git(
            &fixture.source,
            &["merge", "--no-ff", "-q", "-m", "Merge side", "side"],
        );
        let merge = Fixture::head(&fixture.source);
        assert!(
            review_mail_patch_export(&fixture.source, &[merge])
                .unwrap_err()
                .message
                .contains("merge")
        );
        assert!(review_mail_patch_export(&fixture.source, &[side]).is_ok());
        for destination in [
            fixture.source.join("inside.mbox"),
            fixture.source.join(".git/inside.mbox"),
            PathBuf::from("relative.mbox"),
        ] {
            assert!(export_mail_patch(&fixture.source, &review.request, &destination).is_err());
            assert!(!destination.exists());
        }
        Fixture::git(&fixture.source, &["config", "diff.context", "1"]);
        let mut stale = review.request.clone();
        stale.fingerprint = "0".repeat(40);
        let destination = fixture.directory.join("stale.mbox");
        assert!(
            export_mail_patch(&fixture.source, &stale, &destination)
                .unwrap_err()
                .message
                .contains("fresh review")
        );
        assert!(!destination.exists());
    }

    #[test]
    fn ambiguous_records_shallow_boundaries_and_partial_clones_refuse() {
        let fixture = Fixture::new();
        fixture.commit("text", b"base\n", "Base");
        let header = format!("From {} Mon Sep 17 00:00:00 2001", "a".repeat(40));
        let forged = fixture.commit("text", b"forged\n", &format!("Forged\n\n{header}\nbody"));
        assert!(
            review_mail_patch_export(&fixture.source, std::slice::from_ref(&forged))
                .unwrap_err()
                .message
                .contains("new patch")
        );
        let ordinary = fixture.commit("text", b"next\n", "Next");
        fs::write(fixture.source.join(".git/shallow"), format!("{ordinary}\n")).unwrap();
        assert!(
            review_mail_patch_export(&fixture.source, std::slice::from_ref(&ordinary))
                .unwrap_err()
                .message
                .contains("shallow")
        );
        fs::remove_file(fixture.source.join(".git/shallow")).unwrap();
        Fixture::git(
            &fixture.source,
            &["config", "remote.owned.promisor", "true"],
        );
        assert!(
            review_mail_patch_export(&fixture.source, std::slice::from_ref(&ordinary))
                .unwrap_err()
                .message
                .contains("implicit network downloads")
        );
        Fixture::git(
            &fixture.source,
            &["config", "--unset", "remote.owned.promisor"],
        );
        Fixture::git(
            &fixture.source,
            &["config", "extensions.partialClone", "owned"],
        );
        assert!(
            review_mail_patch_export(&fixture.source, &[ordinary])
                .unwrap_err()
                .message
                .contains("partial clones")
        );
    }

    #[test]
    fn five_hundred_commit_series_and_oversized_output_boundaries() {
        let fixture = Fixture::new();
        let mut stream = Vec::new();
        for index in 1..=500 {
            let contents = format!("{index}\n");
            let message = format!("Step {index}\n");
            stream.extend(format!(
                "commit refs/heads/main\ncommitter Mail Author <mail@example.test> {} +0000\ndata {}\n{message}M 100644 inline counter\ndata {}\n{contents}\n",
                1_700_000_000 + index, message.len(), contents.len()
            ).as_bytes());
        }
        run_git_with_input(
            &fixture.source,
            &["fast-import", "--quiet"],
            &stream,
            "prepare owned mail-patch fixture",
        )
        .unwrap();
        let oids: Vec<String> = String::from_utf8(Fixture::output(
            &fixture.source,
            &["rev-list", "--reverse", "main"],
        ))
        .unwrap()
        .lines()
        .map(String::from)
        .collect();
        assert_eq!(oids.len(), 500);
        let review = review_mail_patch_export(&fixture.source, &oids).unwrap();
        assert_eq!(review.commits.len(), 500);
        assert_eq!(
            record_oids(
                &create_series(&fixture.source, &oids, None, None, None, None, false)
                    .unwrap()
                    .bytes
            )
            .len(),
            500
        );
        Fixture::git(&fixture.source, &["reset", "-q", "--hard", "main"]);
        let mut state = 0x9e37_79b9_7f4a_7c15_u64;
        let noise: Vec<u8> = (0..(14 * 1024 * 1024))
            .map(|_| {
                state ^= state << 13;
                state ^= state >> 7;
                state ^= state << 17;
                state as u8
            })
            .collect();
        let large = fixture.commit("noise", &noise, "Large noise");
        let error = review_mail_patch_export(&fixture.source, &[large]).unwrap_err();
        assert!(error.message.contains("16 MiB"), "{}", error.message);
    }

    impl Fixture {
        fn export(&self, oids: &[String], name: &str) -> PathBuf {
            let review = review_mail_patch_export(&self.source, oids).unwrap();
            let file = self.directory.join(name);
            export_mail_patch(&self.source, &review.request, &file).unwrap();
            file
        }
        fn target(&self, base: &str) -> PathBuf {
            let target = self.directory.join("target");
            Self::git(
                &self.directory,
                &[
                    "clone",
                    "-q",
                    "--no-local",
                    self.source.to_str().unwrap(),
                    "target",
                ],
            );
            Self::git(&target, &["config", "commit.gpgsign", "false"]);
            Self::git(&target, &["reset", "-q", "--hard", base]);
            target
        }
        fn in_progress(path: &Path) -> bool {
            read_status(path).unwrap().mail_patch_in_progress
        }
    }

    #[test]
    fn import_applies_reviewed_series_exactly_despite_hostile_configuration() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let first = fixture.commit(
            "text",
            b"spaced line   \r\nsecond\r\n",
            "CRLF and whitespace\n\nBody keeps\n-- >8 --\nafter scissors",
        );
        let second = fixture.commit("binary", &[0, 159, 255, 13, 10], "[keep] Binary");
        let series = fixture.export(&[first.clone(), second.clone()], "series.mbox");
        let target = fixture.target(&base);
        for (key, value) in [
            ("am.threeWay", "true"),
            ("am.keepcr", "false"),
            ("am.messageid", "true"),
            ("mailinfo.scissors", "true"),
            ("apply.whitespace", "fix"),
            ("apply.ignoreWhitespace", "change"),
            ("rerere.enabled", "true"),
        ] {
            Fixture::git(&target, &["config", key, value]);
        }
        Fixture::git(&target, &["tag", "unrelated", &base]);
        fs::write(target.join("untracked"), b"keep").unwrap();

        let review = review_mail_patch_import(&target, &series).unwrap();
        assert_eq!(review.request.count, 2);
        assert_eq!(review.request.head_oid, base);
        assert_eq!(review.request.branch, "refs/heads/main");
        assert_eq!(review.patches[0].subject, "CRLF and whitespace");
        assert_eq!(review.patches[1].subject, "[keep] Binary");
        assert_eq!(review.patches[0].author_email, "mail@example.test");
        assert!(!review.patches[0].empty);

        let result = import_mail_patch(&target, &review.request).unwrap();
        assert!(!result.stopped, "{}", result.message);
        let recovery = result.recovery_ref.unwrap();
        assert_eq!(
            Fixture::output(&target, &["rev-parse", &recovery]),
            format!("{base}\n").into_bytes()
        );
        let range = |path: &Path| {
            Fixture::output(
                path,
                &[
                    "log",
                    "--format=%T%x00%an%x00%ae%x00%ad%x00%B%x00",
                    &format!("{base}..HEAD"),
                ],
            )
        };
        assert_eq!(range(&target), range(&fixture.source));
        assert_eq!(fs::read(target.join("untracked")).unwrap(), b"keep");
        assert_eq!(
            Fixture::output(&target, &["rev-parse", "unrelated"]),
            format!("{base}\n").into_bytes()
        );
        assert!(!Fixture::in_progress(&target));
    }

    #[test]
    fn skip_and_abort_mail_patch_do_not_replace_ignored_local_files() {
        for (action, blocked, kind) in [
            (
                MailPatchAction::Skip,
                "text",
                "mailPatchSkipLocalPathObstruction",
            ),
            (
                MailPatchAction::Abort,
                "restore",
                "mailPatchAbortLocalPathObstruction",
            ),
        ] {
            let fixture = Fixture::new();
            fixture.commit("text", b"base\n", "Base");
            let base = fixture.commit("restore", b"Only in abort target\n", "Original file");
            let patch = fixture.commit("text", b"source\n", "Conflicting change");
            let series = fixture.export(&[patch], "collision.mbox");
            let target = fixture.target(&base);
            Fixture::git(&target, &["rm", "--", "restore"]);
            fs::write(target.join("text"), b"receiver\n").unwrap();
            Fixture::git(&target, &["commit", "-qam", "Receiving changes"]);
            let head = Fixture::head(&target);
            let review = review_mail_patch_import(&target, &series).unwrap();
            let stopped = import_mail_patch(&target, &review.request).unwrap();
            assert!(stopped.stopped);
            assert_eq!(stopped.current, Some(1));
            if action == MailPatchAction::Abort {
                // Standalone git am actually consults ORIG_HEAD; the
                // selected restore file is absent from the stopped HEAD.
                Fixture::git(&target, &["update-ref", "ORIG_HEAD", &base]);
            } else {
                Fixture::git(&target, &["rm", "-f", "--", blocked]);
            }
            fs::write(
                target.join(".git/info/exclude"),
                format!("/{blocked}\n/saved.local\n"),
            )
            .unwrap();
            let local_copy = target.join(blocked);
            fs::write(&local_copy, b"Only ignored copy\n").unwrap();
            assert_eq!(
                Fixture::output(&target, &["check-ignore", "--", blocked]),
                format!("{blocked}\n").as_bytes()
            );
            let index = fs::read(target.join(".git/index")).unwrap();
            let refs = Fixture::output(&target, &["show-ref"]);

            let error = control_mail_patch(&target, action).unwrap_err();
            assert_eq!(error.kind, kind, "{error:?}");
            assert!(error.message.contains(blocked));
            assert!(Fixture::in_progress(&target));
            let after = progress(&target, String::new(), None).unwrap();
            assert_eq!(
                (after.current, after.total),
                (stopped.current, stopped.total)
            );
            assert_eq!(Fixture::head(&target), head);
            assert_eq!(fs::read(target.join(".git/index")).unwrap(), index);
            assert_eq!(Fixture::output(&target, &["show-ref"]), refs);
            assert_eq!(fs::read(&local_copy).unwrap(), b"Only ignored copy\n");

            let saved = target.join("saved.local");
            fs::rename(&local_copy, &saved).unwrap();
            assert!(!control_mail_patch(&target, action).unwrap().stopped);
            assert_eq!(fs::read(saved).unwrap(), b"Only ignored copy\n");
            if action == MailPatchAction::Abort {
                assert_eq!(Fixture::head(&target), base);
                assert_eq!(fs::read(local_copy).unwrap(), b"Only in abort target\n");
            } else {
                assert_eq!(Fixture::head(&target), head);
                assert_eq!(fs::read(local_copy).unwrap(), b"receiver\n");
            }
        }
    }

    #[test]
    fn abort_reports_when_git_ends_the_series_without_rewinding_moved_head() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let patch = fixture.commit("text", b"source\n", "Mailed change");
        let series = fixture.export(&[patch], "moved-head.mbox");
        let target = fixture.target(&base);
        fs::write(target.join("text"), b"receiver\n").unwrap();
        Fixture::git(&target, &["commit", "-qam", "Change the recipient"]);
        let review = review_mail_patch_import(&target, &series).unwrap();
        assert!(import_mail_patch(&target, &review.request).unwrap().stopped);
        Fixture::git(&target, &["update-ref", "HEAD", &base]);
        let index = fs::read(target.join(".git/index")).unwrap();

        let result = control_mail_patch(&target, MailPatchAction::Abort).unwrap();
        assert!(!result.stopped, "{}", result.message);
        assert!(
            result.message.contains("Not rewinding"),
            "{}",
            result.message
        );
        assert_eq!(Fixture::head(&target), base);
        assert_eq!(fs::read(target.join(".git/index")).unwrap(), index);
        assert_eq!(fs::read(target.join("text")).unwrap(), b"receiver\n");
    }

    #[test]
    fn conflicts_stop_recoverably_and_continue_skip_abort_follow_git() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let conflicting = fixture.commit("text", b"source\n", "Conflicting change");
        let independent = fixture.commit("other", b"other\n", "Independent change");
        Fixture::git(
            &fixture.source,
            &["commit", "--allow-empty", "-m", "Empty change"],
        );
        let empty = Fixture::head(&fixture.source);
        let selection = [conflicting, independent, empty];
        if let Err(error) = review_mail_patch_export(&fixture.source, &selection) {
            assert_eq!(error.kind, "mailPatchEmptyCommitsUnsupported", "{error:?}");
            return;
        }
        let series = fixture.export(&selection, "series.mbox");
        let target = fixture.target(&base);
        fs::write(target.join("text"), b"target\n").unwrap();
        Fixture::git(&target, &["commit", "-qam", "Target change"]);
        let original = Fixture::head(&target);

        let review = review_mail_patch_import(&target, &series).unwrap();
        assert!(review.patches[2].empty);
        let stopped = import_mail_patch(&target, &review.request).unwrap();
        assert!(stopped.stopped);
        assert_eq!((stopped.current, stopped.total), (Some(1), Some(3)));
        assert!(Fixture::in_progress(&target));
        let busy = review_mail_patch_import(&target, &series).unwrap_err();
        assert!(
            busy.message.contains("active Git operation"),
            "{}",
            busy.message
        );

        let aborted = control_mail_patch(&target, MailPatchAction::Abort).unwrap();
        assert!(!aborted.stopped);
        assert_eq!(Fixture::head(&target), original);
        assert_eq!(fs::read(target.join("text")).unwrap(), b"target\n");
        assert!(!Fixture::in_progress(&target));
        assert!(control_mail_patch(&target, MailPatchAction::Continue).is_err());

        let review = review_mail_patch_import(&target, &series).unwrap();
        assert!(import_mail_patch(&target, &review.request).unwrap().stopped);
        let unresolved = control_mail_patch(&target, MailPatchAction::Continue).unwrap();
        assert!(unresolved.stopped && unresolved.current == Some(1));
        fs::write(target.join("text"), b"resolved\n").unwrap();
        Fixture::git(&target, &["add", "text"]);
        let paused_head = Fixture::head(&target);
        let refused = crate::commit_with_policy(
            &target,
            "Ordinary commit",
            false,
            false,
            None,
            &crate::CommitPolicy::default(),
        )
        .unwrap_err();
        assert_eq!(refused.kind, "mailPatchCommit");
        assert_eq!(Fixture::head(&target), paused_head);
        assert!(Fixture::in_progress(&target));
        let empty_stop = control_mail_patch(&target, MailPatchAction::Continue).unwrap();
        assert!(empty_stop.stopped);
        assert_eq!(empty_stop.current, Some(3));
        let done = control_mail_patch(&target, MailPatchAction::Skip).unwrap();
        assert!(!done.stopped && !Fixture::in_progress(&target));
        assert_eq!(
            Fixture::output(
                &target,
                &["log", "--format=%s", &format!("{original}..HEAD")]
            ),
            b"Independent change\nConflicting change\n"
        );
        assert_eq!(fs::read(target.join("text")).unwrap(), b"resolved\n");

        Fixture::git(&target, &["reset", "-q", "--hard", &original]);
        let review = review_mail_patch_import(&target, &series).unwrap();
        assert!(import_mail_patch(&target, &review.request).unwrap().stopped);
        let skipped = control_mail_patch(&target, MailPatchAction::Skip).unwrap();
        assert!(skipped.stopped && skipped.current == Some(3));
        assert!(
            !control_mail_patch(&target, MailPatchAction::Skip)
                .unwrap()
                .stopped
        );
        assert_eq!(
            Fixture::output(
                &target,
                &["log", "--format=%s", &format!("{original}..HEAD")]
            ),
            b"Independent change\n"
        );
    }

    #[test]
    fn import_refuses_stale_dirty_detached_and_invalid_inputs_before_applying() {
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let change = fixture.commit("text", b"change\n", "Change");
        let series = fixture.export(&[change], "series.mbox");
        let target = fixture.target(&base);

        let review = review_mail_patch_import(&target, &series).unwrap();
        let mut changed = fs::read(&series).unwrap();
        changed.extend_from_slice(b"\n");
        fs::write(fixture.directory.join("changed.mbox"), &changed).unwrap();
        let mut stale = review.request.clone();
        stale.file = fixture
            .directory
            .join("changed.mbox")
            .to_str()
            .unwrap()
            .into();
        assert!(
            import_mail_patch(&target, &stale)
                .unwrap_err()
                .message
                .contains("changed after review")
        );
        let mut count = review.request.clone();
        count.count = 2;
        assert!(
            import_mail_patch(&target, &count)
                .unwrap_err()
                .message
                .contains("count changed")
        );

        fs::write(target.join("text"), b"dirty\n").unwrap();
        assert!(
            import_mail_patch(&target, &review.request)
                .unwrap_err()
                .message
                .contains("tracked changes")
        );
        Fixture::git(&target, &["commit", "-qam", "Moved"]);
        assert!(
            import_mail_patch(&target, &review.request)
                .unwrap_err()
                .message
                .contains("changed after review")
        );
        Fixture::git(&target, &["checkout", "-q", "--detach"]);
        assert!(
            review_mail_patch_import(&target, &series)
                .unwrap_err()
                .message
                .contains("detached")
        );
        Fixture::git(&target, &["checkout", "-q", "main"]);

        let moved = Fixture::head(&target);
        for (name, contents) in [
            ("blank.mbox", &b""[..]),
            ("text.mbox", &b"not a mail patch\n"[..]),
        ] {
            let file = fixture.directory.join(name);
            fs::write(&file, contents).unwrap();
            assert!(review_mail_patch_import(&target, &file).is_err(), "{name}");
        }
        #[cfg(unix)]
        {
            let link = fixture.directory.join("link.mbox");
            std::os::unix::fs::symlink(&series, &link).unwrap();
            assert!(
                review_mail_patch_import(&target, &link)
                    .unwrap_err()
                    .message
                    .contains("symlink")
            );
        }
        assert_eq!(Fixture::head(&target), moved);
        assert!(!Fixture::in_progress(&target));
        assert_eq!(
            Fixture::output(&target, &["for-each-ref", "refs/git-khronos"]),
            b""
        );
    }

    #[cfg(unix)]
    #[test]
    fn refusing_applypatch_hook_stops_without_committing_and_abort_restores() {
        use std::os::unix::fs::PermissionsExt;
        let fixture = Fixture::new();
        let base = fixture.commit("text", b"base\n", "Base");
        let change = fixture.commit("text", b"change\n", "Change");
        let series = fixture.export(&[change], "series.mbox");
        let target = fixture.target(&base);
        let hooks = fixture.directory.join("hooks");
        fs::create_dir(&hooks).unwrap();
        let hook = hooks.join("pre-applypatch");
        fs::write(&hook, "#!/bin/sh\necho owned hook refused >&2\nexit 1\n").unwrap();
        fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
        Fixture::git(
            &target,
            &["config", "core.hooksPath", hooks.to_str().unwrap()],
        );
        let review = review_mail_patch_import(&target, &series).unwrap();
        let result = import_mail_patch(&target, &review.request).unwrap();
        assert!(result.stopped, "{}", result.message);
        assert!(
            result.message.contains("owned hook refused"),
            "{}",
            result.message
        );
        assert_eq!(Fixture::head(&target), base);
        control_mail_patch(&target, MailPatchAction::Abort).unwrap();
        assert_eq!(Fixture::head(&target), base);
        assert_eq!(fs::read(target.join("text")).unwrap(), b"base\n");
        assert!(!Fixture::in_progress(&target));
    }
}
