//! Read-only history investigation using documented Git commands and pinned revisions.
use super::*;
use std::time::Instant;

mod file_parents;
pub use file_parents::{HistoricalFileParent, HistoricalFileParentState, file_history_parents};

const OUTPUT_LIMIT: usize = 16 * 1024 * 1024;
const TIME_LIMIT: Duration = Duration::from_secs(15);

fn cancelled_history() -> AppError {
    AppError::new(
        "operationCancelled",
        "History investigation was cancelled. Returned results are incomplete; no repository changes were made.",
        None,
    )
}

pub(super) fn decode_git_path(value: &str) -> Result<String, AppError> {
    let invalid = || AppError::new("invalidBlameOutput", "Invalid quoted path.", None);
    if !value.starts_with('"') {
        if value.contains('\0') {
            return Err(invalid());
        }
        return Ok(value.into());
    }
    let mut decoded = Vec::new();
    let body = value
        .strip_prefix('"')
        .and_then(|value| value.strip_suffix('"'))
        .ok_or_else(invalid)?;
    let mut bytes = body.bytes();
    while let Some(byte) = bytes.next() {
        if byte != b'\\' {
            if byte == b'"' {
                return Err(invalid());
            }
            decoded.push(byte);
            continue;
        }
        let next = bytes
            .next()
            .ok_or_else(|| AppError::new("invalidBlameOutput", "Incomplete quoted path.", None))?;
        decoded.push(match next {
            b'a' => 7,
            b'b' => 8,
            b'v' => 11,
            b'f' => 12,
            b'n' => b'\n',
            b't' => b'\t',
            b'r' => b'\r',
            b'\\' => b'\\',
            b'"' => b'"',
            b'0'..=b'3' => {
                let second = bytes.next().filter(|b| (b'0'..=b'7').contains(b));
                let third = bytes.next().filter(|b| (b'0'..=b'7').contains(b));
                match (second, third) {
                    (Some(second), Some(third)) => {
                        (next - b'0') * 64 + (second - b'0') * 8 + third - b'0'
                    }
                    _ => {
                        return Err(AppError::new(
                            "invalidBlameOutput",
                            "Invalid quoted path.",
                            None,
                        ));
                    }
                }
            }
            _ => {
                return Err(AppError::new(
                    "invalidBlameOutput",
                    "Unsupported quoted path.",
                    None,
                ));
            }
        });
    }
    if decoded.is_empty() || decoded.contains(&0) {
        return Err(invalid());
    }
    String::from_utf8(decoded)
        .map_err(|_| AppError::new("unsupportedPathEncoding", "Blame path is not UTF-8.", None))
}

#[derive(Debug, Clone, Default, Deserialize, Serialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryQuery {
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub oid: String,
    #[serde(default)]
    pub since: String,
    #[serde(default)]
    pub until: String,
    #[serde(default)]
    pub path: String,
    /// Empty means all refs plus HEAD; supports a single ref or an A..B range.
    #[serde(default)]
    pub scope: String,
    /// Literal, case-sensitive text that must be added or removed on a changed
    /// line of a commit diff. Requires an explicit `scope`.
    #[serde(default)]
    pub diff_text: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryCursor {
    pub query: HistoryQuery,
    pub revisions: Vec<String>,
    pub offset: usize,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistorySearchPage {
    pub entries: Vec<FileHistoryEntry>,
    pub cursor: Option<HistoryCursor>,
    pub complete: bool,
    pub scanned: usize,
}

#[derive(Debug, Clone, Deserialize, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryCursor {
    pub revision: String,
    #[serde(default)]
    pub requested_revision: String,
    pub path: String,
    pub historical_path: String,
    pub offset: usize,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoricalFileEntry {
    #[serde(flatten)]
    pub commit: FileHistoryEntry,
    pub path: String,
    pub previous_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FileHistoryPage {
    pub entries: Vec<HistoricalFileEntry>,
    pub cursor: Option<FileHistoryCursor>,
    pub complete: bool,
}

/// Both pipes are capped and drained concurrently; timeout/cancel kills and reaps Git.
fn bounded_git(
    path: &Path,
    args: &[String],
    token: &CancellationToken,
) -> Result<Output, AppError> {
    bounded_git_with_limit(path, args, token, OUTPUT_LIMIT)
}

pub(super) fn bounded_git_with_limit(
    path: &Path,
    args: &[String],
    token: &CancellationToken,
    output_limit: usize,
) -> Result<Output, AppError> {
    bounded_git_with_env(path, args, token, output_limit, &[])
}

fn bounded_git_with_env(
    path: &Path,
    args: &[String],
    token: &CancellationToken,
    output_limit: usize,
    extra_env: &[(&str, &str)],
) -> Result<Output, AppError> {
    let output = run_bounded_git(path, args, token, output_limit, extra_env)?;
    ensure_success("inspect history", &output)?;
    Ok(output)
}

/// Like `bounded_git_with_env`, but leaves interpreting the exit status to the caller.
fn run_bounded_git(
    path: &Path,
    args: &[String],
    token: &CancellationToken,
    output_limit: usize,
    extra_env: &[(&str, &str)],
) -> Result<Output, AppError> {
    if token.is_cancelled() {
        return Err(cancelled_history());
    }
    let deadline = Instant::now() + TIME_LIMIT;
    let deadline = git_cancellation::deadline().map_or(deadline, |outer| deadline.min(outer));
    if Instant::now() >= deadline {
        return Err(history_timeout());
    }
    let mut command = crate::git_in(path);
    command
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("LC_ALL", "C")
        .envs(extra_env.iter().copied())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    configure_process_tree(&mut command);
    let mut child = command
        .spawn()
        .map_err(|error| AppError::new("gitUnavailable", error.to_string(), None))?;
    let overflow = Arc::new(AtomicBool::new(false));
    fn read_pipe(
        mut pipe: impl Read,
        overflow: Arc<AtomicBool>,
        limit: usize,
    ) -> std::io::Result<Vec<u8>> {
        let mut bytes = Vec::new();
        let mut buffer = [0; 8192];
        loop {
            let count = pipe.read(&mut buffer)?;
            if count == 0 {
                return Ok(bytes);
            }
            let retained = count.min(limit.saturating_sub(bytes.len()));
            bytes.extend_from_slice(&buffer[..retained]);
            if retained < count {
                overflow.store(true, Ordering::Release);
            }
        }
    }
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let stop_readers = Arc::new(AtomicBool::new(false));
    #[cfg(unix)]
    let (stdout, stderr) = (|| {
        let stdout = crate::process_pipe::InterruptiblePipe::new(stdout, stop_readers.clone())?;
        let stderr = crate::process_pipe::InterruptiblePipe::new(stderr, stop_readers.clone())?;
        Ok::<_, std::io::Error>((stdout, stderr))
    })()
    .map_err(|error| {
        terminate_process_tree(&mut child);
        let _ = child.wait();
        AppError::new(
            "gitOutputFailed",
            format!("Could not prepare history output: {error}"),
            None,
        )
    })?;
    let out_overflow = overflow.clone();
    let err_overflow = overflow.clone();
    let out = thread::spawn(move || read_pipe(stdout, out_overflow, output_limit));
    let err = thread::spawn(move || read_pipe(stderr, err_overflow, output_limit));
    let limit_error = || {
        AppError::new(
            "historyOutputLimit",
            format!(
                "History output exceeded its {output_limit}-byte limit. Narrow the query; no partial results were returned."
            ),
            None,
        )
    };
    let result = loop {
        let failure = if token.is_cancelled() {
            Some(cancelled_history())
        } else if overflow.load(Ordering::Acquire) {
            Some(limit_error())
        } else if Instant::now() >= deadline {
            Some(history_timeout())
        } else {
            None
        };
        if let Some(failure) = failure {
            stop_readers.store(true, Ordering::Release);
            terminate_process_tree(&mut child);
            let _ = child.wait();
            break Err(failure);
        }
        match child.try_wait() {
            // Git may exit while a descendant still owns a pipe. Keep the
            // deadline/cancellation checks active until both readers finish.
            Ok(Some(status)) if out.is_finished() && err.is_finished() => break Ok(status),
            Ok(_) => thread::sleep(Duration::from_millis(10)),
            Err(error) => {
                stop_readers.store(true, Ordering::Release);
                terminate_process_tree(&mut child);
                let _ = child.wait();
                break Err(AppError::new("gitWaitFailed", error.to_string(), None));
            }
        }
    };
    let stdout = out
        .join()
        .map_err(|_| AppError::new("gitOutputFailed", "History reader failed.", None))?
        .map_err(|e| AppError::new("gitOutputFailed", e.to_string(), None))?;
    let stderr = err
        .join()
        .map_err(|_| AppError::new("gitOutputFailed", "History reader failed.", None))?
        .map_err(|e| AppError::new("gitOutputFailed", e.to_string(), None))?;
    let status = result?;
    if overflow.load(Ordering::Acquire) {
        return Err(limit_error());
    }
    Ok(Output {
        status,
        stdout,
        stderr,
    })
}

fn history_timeout() -> AppError {
    AppError::new(
        "historyTimeout",
        "History query exhausted its time budget. Narrow the scope or path and retry.",
        None,
    )
}

fn git(path: &Path, args: &[&str], token: &CancellationToken) -> Result<Output, AppError> {
    bounded_git(
        path,
        &args.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>(),
        token,
    )
}

fn resolve(path: &Path, revision: &str, token: &CancellationToken) -> Result<String, AppError> {
    if revision.is_empty() || revision.starts_with('-') || revision.contains('\0') {
        return Err(AppError::new(
            "invalidRevision",
            "Choose a valid ref or commit.",
            None,
        ));
    }
    let output = git(
        path,
        &["rev-parse", "--verify", &format!("{revision}^{{commit}}")],
        token,
    )?;
    let oid = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    validate_commit_oid(&oid)?;
    Ok(oid)
}

fn scope(path: &Path, value: &str, token: &CancellationToken) -> Result<Vec<String>, AppError> {
    let started = Instant::now();
    if value.is_empty() {
        let output = git(
            path,
            &["for-each-ref", "--format=%(refname) %(objectname)"],
            token,
        )?;
        let mut tips = String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(|line| {
                let (name, oid) = line.split_once(' ')?;
                (!name.starts_with("refs/git-khronos/recovery/")).then(|| oid.to_owned())
            })
            .collect::<Vec<_>>();
        if let Ok(head) = resolve(path, "HEAD", token) {
            tips.push(head);
        }
        if token.is_cancelled() {
            return Err(cancelled_history());
        }
        tips.sort();
        tips.dedup();
        if tips.len() > 4096 {
            return Err(AppError::new(
                "historyScopeLimit",
                "More than 4,096 refs exist. Choose a ref or range.",
                None,
            ));
        }
        // Peel annotated tags; non-commit refs cannot define commit history.
        let mut commits = Vec::new();
        for tip in tips {
            if started.elapsed() >= TIME_LIMIT {
                return Err(AppError::new(
                    "historyTimeout",
                    "Resolving refs exceeded 15 seconds. Choose a narrower scope.",
                    None,
                ));
            }
            match resolve(path, &tip, token) {
                Ok(commit) => commits.push(commit),
                Err(error) => {
                    // Tags pointing to blobs/trees have no commit history. Missing
                    // objects must fail visibly rather than masquerade as no matches.
                    let peeled = git(
                        path,
                        &["rev-parse", "--verify", &format!("{tip}^{{}}")],
                        token,
                    )?;
                    let peeled = String::from_utf8_lossy(&peeled.stdout);
                    let kind = git(path, &["cat-file", "-t", peeled.trim()], token)?;
                    if String::from_utf8_lossy(&kind.stdout).trim() == "commit" {
                        return Err(error);
                    }
                }
            }
            if token.is_cancelled() {
                return Err(cancelled_history());
            }
        }
        commits.sort();
        commits.dedup();
        return Ok(commits);
    }
    if value.contains("...") {
        return Err(AppError::new(
            "invalidRange",
            "Use a single ref or an A..B range (not A...B).",
            None,
        ));
    }
    if let Some((base, target)) = value.split_once("..") {
        return Ok(vec![
            resolve(path, target, token)?,
            format!("^{}", resolve(path, base, token)?),
        ]);
    }
    Ok(vec![resolve(path, value, token)?])
}

fn validate_date(value: &str) -> Result<(), AppError> {
    if value.is_empty() {
        return Ok(());
    }
    let bytes = value.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !bytes
            .iter()
            .enumerate()
            .all(|(i, b)| i == 4 || i == 7 || b.is_ascii_digit())
        || !(1..=12).contains(&value[5..7].parse::<u8>().unwrap_or(0))
        || !(1..=31).contains(&value[8..10].parse::<u8>().unwrap_or(0))
    {
        return Err(AppError::new(
            "invalidDate",
            "Use dates in YYYY-MM-DD format.",
            None,
        ));
    }
    let year = value[..4].parse::<u16>().unwrap_or(0);
    let month = value[5..7].parse::<usize>().unwrap_or(0);
    let day = value[8..10].parse::<u8>().unwrap_or(0);
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if year == 0 || day > days[month - 1] {
        return Err(AppError::new(
            "invalidDate",
            "Choose an existing calendar date.",
            None,
        ));
    }
    Ok(())
}

/// GIT_NO_LAZY_FETCH only exists in Git 2.44+, so changed-line search refuses
/// recognized partial-clone configuration instead of risking a hidden fetch.
fn refuse_partial_clone(path: &Path, token: &CancellationToken) -> Result<(), AppError> {
    let args = [
        "config".to_owned(),
        "--get-regexp".into(),
        "^(extensions\\.partialclone|remote\\..*\\.promisor)$".into(),
    ];
    let output = run_bounded_git(path, &args, token, 64 * 1024, &[])?;
    match output.status.code() {
        Some(0) => Err(AppError::new(
            "historyDiffSearchUnsupported",
            "Changed-line search is unavailable in partial clones because it could fetch missing objects. Search metadata only.",
            None,
        )),
        Some(1) => Ok(()),
        _ => {
            ensure_success("inspect repository configuration", &output)?;
            Ok(())
        }
    }
}

/// Escapes every POSIX ERE metacharacter so Git's `-G` treats `text` literally.
fn escape_ere_literal(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len() * 2);
    for ch in text.chars() {
        if matches!(
            ch,
            '\\' | '^' | '$' | '.' | '[' | ']' | '|' | '(' | ')' | '*' | '+' | '?' | '{' | '}'
        ) {
            escaped.push('\\');
        }
        escaped.push(ch);
    }
    escaped
}

fn normalize_diff_path(path: &str) -> String {
    let separator = std::path::is_separator;
    let mut normalized = path
        .split(separator)
        .filter(|part| !matches!(*part, "" | "."))
        .collect::<Vec<_>>()
        .join("/");
    if path.ends_with(separator)
        || path
            .strip_suffix('.')
            .is_some_and(|prefix| prefix.ends_with(separator))
    {
        normalized.push('/');
    }
    normalized
}

fn diff_path_in_scope(candidate: &[u8], filter: &str) -> bool {
    let filter = filter.as_bytes();
    candidate.strip_prefix(filter).is_some_and(|suffix| {
        filter.ends_with(b"/") || suffix.is_empty() || suffix.starts_with(b"/")
    })
}

const CHANGED_LINE_DIFF_ARGS: &[&str] = &[
    "--diff-merges=off",
    "--root",
    "--find-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--no-relative",
    "--submodule=short",
];

const SEARCH_PAGE_SIZE: usize = 200;
const NO_LAZY_FETCH: &[(&str, &str)] = &[("GIT_NO_LAZY_FETCH", "1")];

struct HistoryCandidatePage {
    commits: Vec<String>,
    complete: bool,
}

fn history_candidate_page(
    path: &Path,
    revisions: &[String],
    path_filter: &str,
    offset: usize,
    token: &CancellationToken,
) -> Result<HistoryCandidatePage, AppError> {
    // Git skips traversal candidates before applying pickaxe filtering. Read
    // this page's immutable IDs without -G so the cursor counts the same
    // population on every page, even when none of the candidates match.
    let mut args = vec![
        "--literal-pathspecs".into(),
        "log".into(),
        "--date-order".into(),
        "--format=%H".into(),
        "--no-decorate".into(),
        "--no-color".into(),
        "--no-notes".into(),
        "--no-show-signature".into(),
        "--no-follow".into(),
        "--no-patch".into(),
        format!("--max-count={}", SEARCH_PAGE_SIZE + 1),
        format!("--skip={offset}"),
    ];
    args.extend_from_slice(revisions);
    args.push("--".into());
    if !path_filter.is_empty() {
        args.push(path_filter.into());
    }
    // A hexadecimal SHA-256 object ID plus newline is the widest record.
    let output = bounded_git_with_env(
        path,
        &args,
        token,
        (SEARCH_PAGE_SIZE + 1) * 65,
        NO_LAZY_FETCH,
    )?;
    let invalid = || {
        AppError::new(
            "invalidHistoryOutput",
            "Git returned invalid history candidates.",
            None,
        )
    };
    let mut commits = std::str::from_utf8(&output.stdout)
        .map_err(|_| invalid())?
        .lines()
        .map(|oid| {
            validate_commit_oid(oid).map_err(|_| invalid())?;
            Ok(oid.to_owned())
        })
        .collect::<Result<Vec<_>, AppError>>()?;
    if commits.len() > SEARCH_PAGE_SIZE + 1 {
        return Err(invalid());
    }
    let complete = commits.len() <= SEARCH_PAGE_SIZE;
    commits.truncate(SEARCH_PAGE_SIZE);
    Ok(HistoryCandidatePage { commits, complete })
}

pub fn search_history(
    path: &Path,
    query: HistoryQuery,
    cursor: Option<HistoryCursor>,
    token: &CancellationToken,
) -> Result<HistorySearchPage, AppError> {
    // A changed-line page uses two Git reads but shares one operation deadline.
    git_cancellation::inspect_within(TIME_LIMIT, || {
        search_history_page(path, query, cursor, token)
    })
}

fn search_history_page(
    path: &Path,
    mut query: HistoryQuery,
    cursor: Option<HistoryCursor>,
    token: &CancellationToken,
) -> Result<HistorySearchPage, AppError> {
    if [
        &query.message,
        &query.author,
        &query.oid,
        &query.since,
        &query.until,
        &query.path,
        &query.scope,
    ]
    .into_iter()
    .chain(query.diff_text.as_ref())
    .any(|value| value.len() > 4096 || value.contains('\0'))
    {
        return Err(AppError::new(
            "invalidHistoryQuery",
            "History filters must be at most 4,096 bytes and contain no NUL.",
            None,
        ));
    }
    query.diff_text = query
        .diff_text
        .take()
        .map(|text| text.trim().to_owned())
        .filter(|text| !text.is_empty());
    if let Some(text) = &query.diff_text {
        if text.contains(['\n', '\r']) {
            return Err(AppError::new(
                "invalidHistoryQuery",
                "Changed-line search matches a single line; remove line breaks.",
                None,
            ));
        }
        if query.scope.trim().is_empty() {
            return Err(AppError::new(
                "historyScopeRequired",
                "Choose a ref or A..B range to search changed lines.",
                None,
            ));
        }
        refuse_partial_clone(path, token)?;
    }
    validate_date(&query.since)?;
    validate_date(&query.until)?;
    if !query.since.is_empty() && !query.until.is_empty() && query.since > query.until {
        return Err(AppError::new(
            "invalidDate",
            "Start date must not follow end date.",
            None,
        ));
    }
    if !query.path.is_empty() {
        validate_relative_path(
            &query.path,
            "invalidPath",
            "Choose a repository-relative path.",
        )?;
    }
    if !query.oid.is_empty()
        && (query.oid.len() > 64 || !query.oid.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err(AppError::new(
            "invalidOid",
            "Use a hexadecimal commit ID or prefix.",
            None,
        ));
    }
    let (revisions, offset) = match cursor {
        Some(cursor) if cursor.query == query => (cursor.revisions, cursor.offset),
        Some(_) => {
            return Err(AppError::new(
                "staleHistoryCursor",
                "Filters changed. Start a new search.",
                None,
            ));
        }
        None => (scope(path, &query.scope, token)?, 0),
    };
    if revisions.len() > 4096 {
        return Err(AppError::new(
            "historyScopeLimit",
            "Choose a narrower ref scope.",
            None,
        ));
    }
    for revision in &revisions {
        validate_commit_oid(revision.strip_prefix('^').unwrap_or(revision))?;
    }
    if revisions.is_empty() {
        return Ok(HistorySearchPage {
            entries: vec![],
            cursor: None,
            complete: true,
            scanned: 0,
        });
    }
    let diff_filter = query.diff_text.as_deref().map(escape_ere_literal);
    let scoped_diff =
        (diff_filter.is_some() && !query.path.is_empty()).then(|| normalize_diff_path(&query.path));
    let candidates = if diff_filter.is_some() {
        Some(history_candidate_page(
            path,
            &revisions,
            &query.path,
            offset,
            token,
        )?)
    } else {
        None
    };
    let mut args = vec![
        "--literal-pathspecs".into(),
        "log".into(),
        "--encoding=UTF-8".into(),
        "--no-notes".into(),
        "--no-show-signature".into(),
        "--no-color".into(),
        "--no-decorate".into(),
        "--format=%H%x00%an%x00%ae%x00%aI%x00%s%x00%B%x00".into(),
        "-z".into(),
    ];
    if let Some(pattern) = &diff_filter {
        // Evaluate each candidate once in traversal order without walking any
        // new ancestry. Keep Git's rename-aware pickaxe semantics.
        args.push("--no-walk=unsorted".into());
        args.extend(CHANGED_LINE_DIFF_ARGS.iter().map(|arg| (*arg).to_owned()));
        args.push(format!("-G{pattern}"));
    } else {
        args.extend([
            "--date-order".into(),
            format!("--max-count={}", SEARCH_PAGE_SIZE + 1),
            format!("--skip={offset}"),
        ]);
    }
    if scoped_diff.is_some() {
        // Pair renames before validating the paths of file pairs selected by
        // -G. Either rename endpoint is in scope.
        args.extend(["--no-follow".into(), "--full-diff".into(), "--raw".into()]);
    } else {
        args.push("--no-patch".into());
    }
    let inputs = candidates.as_ref().map_or(&revisions, |page| &page.commits);
    args.extend_from_slice(inputs);
    args.push("--".into());
    if !query.path.is_empty() {
        args.push(query.path.clone());
    }
    let stdout = if inputs.is_empty() {
        Vec::new()
    } else if diff_filter.is_some() {
        bounded_git_with_env(path, &args, token, OUTPUT_LIMIT, NO_LAZY_FETCH)?.stdout
    } else {
        bounded_git(path, &args, token)?.stdout
    };
    let invalid = || {
        AppError::new(
            "invalidHistoryOutput",
            "Git returned incomplete or invalid history records.",
            None,
        )
    };
    if !stdout.is_empty() && stdout.last() != Some(&0) {
        return Err(invalid());
    }
    let mut fields = stdout.split(|b| *b == 0).peekable();
    let mut entries = Vec::new();
    let mut records = 0;
    let mut remaining_candidates = candidates.as_ref().map(|page| page.commits.iter());
    let (oid_prefix, message_filter, author_filter) = (
        query.oid.to_ascii_lowercase(),
        query.message.to_lowercase(),
        query.author.to_lowercase(),
    );
    while let Some(oid) = fields.next() {
        if oid.is_empty() && fields.peek().is_none() {
            break;
        }
        let mut record = [oid; 6];
        for field in &mut record[1..] {
            *field = fields.next().ok_or_else(invalid)?;
        }
        if fields.next() != Some(&[][..]) {
            return Err(invalid());
        }
        let [oid, author, email, authored_at, subject, message] =
            record.map(String::from_utf8_lossy);
        validate_commit_oid(&oid).map_err(|_| invalid())?;
        if let Some(remaining) = &mut remaining_candidates
            && !remaining.any(|candidate| candidate == oid.as_ref())
        {
            return Err(invalid());
        }
        let matches_path = match scoped_diff.as_deref() {
            Some(filter) => matching_diff_paths(&mut fields, filter)?,
            None => true,
        };
        records += 1;
        let date = authored_at.get(..10).unwrap_or("");
        if records <= SEARCH_PAGE_SIZE
            && matches_path
            && oid.starts_with(&oid_prefix)
            && message.to_lowercase().contains(&message_filter)
            && format!("{author} {email}")
                .to_lowercase()
                .contains(&author_filter)
            && (query.since.is_empty() || date >= query.since.as_str())
            && (query.until.is_empty() || date <= query.until.as_str())
        {
            entries.push(FileHistoryEntry {
                oid: oid.into_owned(),
                author_name: author.into_owned(),
                author_email: email.into_owned(),
                authored_at: authored_at.into_owned(),
                subject: subject.into_owned(),
            });
        }
    }
    let (complete, scanned) = candidates.as_ref().map_or(
        (records <= SEARCH_PAGE_SIZE, records.min(SEARCH_PAGE_SIZE)),
        |page| (page.complete, page.commits.len()),
    );
    Ok(HistorySearchPage {
        entries,
        scanned,
        complete,
        cursor: (!complete).then_some(HistoryCursor {
            query,
            revisions,
            offset: offset + scanned,
        }),
    })
}

pub fn file_history_page(
    path: &Path,
    revision: &str,
    file: &str,
    cursor: Option<FileHistoryCursor>,
    token: &CancellationToken,
) -> Result<FileHistoryPage, AppError> {
    validate_relative_path(file, "invalidPath", "Choose a repository-relative file.")?;
    let mut cursor = match cursor {
        Some(cursor)
            if cursor.path == file
                && (cursor.revision == revision || cursor.requested_revision == revision) =>
        {
            cursor
        }
        Some(_) => {
            return Err(AppError::new(
                "staleHistoryCursor",
                "File or revision changed. Reopen history.",
                None,
            ));
        }
        None => FileHistoryCursor {
            revision: resolve(path, revision, token)?,
            requested_revision: revision.into(),
            path: file.into(),
            historical_path: file.into(),
            offset: 0,
        },
    };
    validate_commit_oid(&cursor.revision)?;
    validate_relative_path(
        &cursor.historical_path,
        "invalidPath",
        "Invalid historical path.",
    )?;
    let args = vec![
        "--literal-pathspecs".into(),
        "log".into(),
        "--follow".into(),
        "--root".into(),
        "--encoding=UTF-8".into(),
        "--no-notes".into(),
        "--no-show-signature".into(),
        "--no-color".into(),
        "--no-decorate".into(),
        "--find-renames".into(),
        "--no-ext-diff".into(),
        "--no-textconv".into(),
        "--format=tformat:%H%x00%an%x00%ae%x00%aI%x00%s".into(),
        "--name-status".into(),
        "-z".into(),
        format!("--max-count={}", cursor.offset.saturating_add(101)),
        cursor.revision.clone(),
        "--".into(),
        file.into(),
    ];
    let output = bounded_git(path, &args, token)?;
    let text = String::from_utf8(output.stdout).map_err(|_| {
        AppError::new(
            "unsupportedPathEncoding",
            "History contains non-UTF-8 paths.",
            None,
        )
    })?;
    let invalid = || {
        AppError::new(
            "invalidHistoryOutput",
            "Git returned an incomplete or invalid file history record.",
            None,
        )
    };
    let body = if text.is_empty() {
        None
    } else {
        Some(text.strip_suffix('\0').ok_or_else(invalid)?)
    };
    let mut fields = body
        .into_iter()
        .flat_map(|body| body.split('\0'))
        .peekable();
    let mut entries = Vec::new();
    // Git --follow must see rename records before a page boundary. --skip can
    // suppress that traversal, so replay the bounded prefix and retain this page.
    cursor.historical_path = file.to_owned();
    for record_index in 0..cursor.offset.saturating_add(100) {
        let Some(oid) = fields.next() else {
            break;
        };
        validate_commit_oid(oid).map_err(|_| invalid())?;
        let mut metadata = || fields.next().ok_or_else(invalid);
        let [author, email, date, subject] = [metadata()?, metadata()?, metadata()?, metadata()?];
        let mut previous_path = None;
        let mut status = None;
        // Only a metadata boundary can introduce an object ID. A path
        // is always consumed as data regardless of its spelling.
        while fields
            .peek()
            .is_some_and(|next| validate_commit_oid(next).is_err())
        {
            let change = fields.next().ok_or_else(invalid)?.trim_start_matches('\n');
            let (kind, score) = change.as_bytes().split_first().ok_or_else(invalid)?;
            let valid_score =
                !score.is_empty() && score.len() <= 3 && score.iter().all(u8::is_ascii_digit);
            let paired = matches!(kind, b'R' | b'C');
            let supported = if paired {
                valid_score
            } else {
                matches!(kind, b'A' | b'B' | b'D' | b'M' | b'T' | b'U' | b'X')
                    && (score.is_empty() || (matches!(kind, b'B' | b'M') && valid_score))
            };
            if !supported {
                return Err(invalid());
            }
            let mut path_field = || {
                fields
                    .next()
                    .filter(|field| !field.is_empty())
                    .ok_or_else(invalid)
            };
            let source = path_field()?;
            let target = if paired { path_field()? } else { source };
            if target == cursor.historical_path {
                status = Some(char::from(*kind).to_string());
                if *kind == b'R' {
                    previous_path = Some(source.to_owned());
                }
            }
        }
        if record_index >= cursor.offset {
            entries.push(HistoricalFileEntry {
                commit: FileHistoryEntry {
                    oid: oid.into(),
                    author_name: author.into(),
                    author_email: email.into(),
                    authored_at: date.into(),
                    subject: subject.into(),
                },
                path: cursor.historical_path.clone(),
                previous_path: previous_path.clone(),
                status,
            });
        }
        if let Some(previous) = previous_path {
            cursor.historical_path = previous;
        }
    }
    cursor.offset += entries.len();
    let complete = fields.peek().is_none();
    Ok(FileHistoryPage {
        entries,
        complete,
        cursor: (!complete).then_some(cursor),
    })
}

/// Freeze both inputs once. The selected target must also be the target used
/// to calculate the merge base, even if its ref moves during the read.
pub fn comparison_endpoints(
    path: &Path,
    base: &str,
    target: &str,
    mode: &str,
    token: &CancellationToken,
) -> Result<(String, String), AppError> {
    let base_oid = resolve(path, base, token)?;
    let target = if base == target {
        base_oid.clone()
    } else {
        resolve(path, target, token)?
    };
    let base = base_oid;
    match mode {
        "direct" => Ok((base, target)),
        "mergeBase" => {
            let output = git(path, &["merge-base", "--all", &base, &target], token)?;
            let bases = String::from_utf8_lossy(&output.stdout);
            let bases = bases.lines().collect::<Vec<_>>();
            if bases.len() != 1 {
                return Err(AppError::new(
                    "ambiguousMergeBase",
                    "Comparison requires exactly one merge base. Choose direct tips instead.",
                    None,
                ));
            }
            Ok((bases[0].into(), target))
        }

        _ => Err(AppError::new(
            "invalidComparisonMode",
            "Choose direct tips or merge base.",
            None,
        )),
    }
}

/// First added or removed line of one commit that contains a literal text.
/// A line number is absent on the side where the line does not exist.
#[derive(Debug, Clone, Serialize, PartialEq, Eq, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDiffLocation {
    pub path: String,
    pub previous_path: Option<String>,
    pub old_line: Option<u32>,
    pub new_line: Option<u32>,
}

fn invalid_diff_output() -> AppError {
    AppError::new(
        "invalidHistoryOutput",
        "Git returned a commit diff that could not be read safely.",
        None,
    )
}

fn raw_diff_file<'a>(
    meta: &[u8],
    tokens: &mut impl Iterator<Item = &'a [u8]>,
) -> Result<(&'a [u8], Option<&'a [u8]>), AppError> {
    if !meta.starts_with(b":") {
        return Err(invalid_diff_output());
    }
    let status = meta
        .rsplit(|b| *b == b' ')
        .next()
        .and_then(|status| status.first())
        .ok_or_else(invalid_diff_output)?;
    let mut path = || {
        tokens
            .next()
            .filter(|token| !token.is_empty())
            .ok_or_else(invalid_diff_output)
    };
    let first = path()?;
    if matches!(status, b'R' | b'C') {
        Ok((path()?, Some(first)))
    } else {
        Ok((first, None))
    }
}

fn matching_diff_paths<'a>(
    fields: &mut std::iter::Peekable<impl Iterator<Item = &'a [u8]>>,
    filter: &str,
) -> Result<bool, AppError> {
    // Git prefixes the first raw record after the pretty header with a LF.
    let mut meta = fields
        .next()
        .and_then(|meta| meta.strip_prefix(b"\n"))
        .ok_or_else(invalid_diff_output)?;
    let includes = |candidate| diff_path_in_scope(candidate, filter);
    let mut matched = false;
    loop {
        let (current, previous) = raw_diff_file(meta, fields)?;
        matched |= includes(current) || previous.is_some_and(includes);
        let Some(next) = fields.next_if(|meta| meta.starts_with(b":")) else {
            return Ok(matched);
        };
        meta = next;
    }
}

/// Paths in Git's NUL-delimited raw output, in the same order as the patch sections.
fn raw_diff_paths(raw: &[u8]) -> Result<Vec<(String, Option<String>)>, AppError> {
    let mut tokens = raw.split(|b| *b == 0).filter(|token| !token.is_empty());
    let mut files = Vec::new();
    let text = |bytes: &[u8]| {
        String::from_utf8(bytes.to_vec()).map_err(|_| {
            AppError::new(
                "unsupportedPathEncoding",
                "A changed path is not valid UTF-8, so its line cannot be located.",
                None,
            )
        })
    };
    while let Some(meta) = tokens.next() {
        let (current, previous) = raw_diff_file(meta, &mut tokens)?;
        files.push((text(current)?, previous.map(text).transpose()?));
    }
    Ok(files)
}

fn parse_hunk_start(line: &[u8]) -> Option<(u32, u32)> {
    let text = std::str::from_utf8(line).ok()?.strip_prefix("@@ -")?;
    let (ranges, _) = text.split_once(" @@")?;
    let (old, new) = ranges.split_once(" +")?;
    let start = |range: &str| range.split(',').next()?.parse::<u32>().ok();
    Some((start(old)?, start(new)?))
}

/// Finds the first added or removed line containing `text` in one commit.
/// Context lines never match. Files follow Git's diff order and lines their order.
pub fn locate_diff_match(
    path: &Path,
    oid: &str,
    file: Option<&str>,
    text: &str,
    token: &CancellationToken,
) -> Result<Option<HistoryDiffLocation>, AppError> {
    let text = text.trim();
    validate_commit_oid(oid)?;
    if text.is_empty()
        || text.len() > 4096
        || text.contains(['\0', '\n', '\r'])
        || file.is_some_and(|file| file.is_empty() || file.len() > 4096 || file.contains('\0'))
    {
        return Err(AppError::new(
            "invalidHistoryQuery",
            "Changed-line text must be one non-empty line and the path must be valid.",
            None,
        ));
    }
    refuse_partial_clone(path, token)?;
    let pattern = format!("-G{}", escape_ere_literal(text));
    let file = file.map(normalize_diff_path);
    let command = |mode: &[&str]| {
        let mut args = vec![
            "--literal-pathspecs".to_owned(),
            "diff-tree".into(),
            "-r".into(),
            "--no-commit-id".into(),
            "--no-color".into(),
        ];
        args.extend(CHANGED_LINE_DIFF_ARGS.iter().map(|arg| (*arg).to_owned()));
        args.extend(mode.iter().map(|arg| (*arg).to_owned()));
        args.extend([pattern.clone(), oid.to_owned(), "--".into()]);
        args
    };
    let env = [("GIT_NO_LAZY_FETCH", "1")];
    let raw = bounded_git_with_env(path, &command(&["--raw", "-z"]), token, OUTPUT_LIMIT, &env)?;
    let files = raw_diff_paths(&raw.stdout)?;
    let patch = bounded_git_with_env(
        path,
        &command(&["-p", "-U0", "--inter-hunk-context=0"]),
        token,
        OUTPUT_LIMIT,
        &env,
    )?;
    let needle = text.as_bytes();
    let mut section = None;
    let mut sections = 0usize;
    let (mut old_line, mut new_line) = (0u32, 0u32);
    let mut in_hunk = false;
    let mut found = None;
    for line in patch.stdout.split(|b| *b == b'\n') {
        if line.starts_with(b"diff --git ") {
            let (current, previous) = files.get(sections).ok_or_else(invalid_diff_output)?;
            // Filtering Git's input pathspec would split renames into adds or deletes.
            let accepted = file.as_deref().is_none_or(|filter| {
                diff_path_in_scope(current.as_bytes(), filter)
                    || previous
                        .as_deref()
                        .is_some_and(|previous| diff_path_in_scope(previous.as_bytes(), filter))
            });
            section = accepted.then_some(sections);
            sections += 1;
            in_hunk = false;
        } else if line.starts_with(b"@@ ") {
            (old_line, new_line) = parse_hunk_start(line).ok_or_else(invalid_diff_output)?;
            in_hunk = true;
        } else if in_hunk && found.is_none() && section.is_some() {
            let matches = |content: &[u8]| content.windows(needle.len()).any(|w| w == needle);
            match line.first() {
                Some(b'+') => {
                    if matches(&line[1..]) {
                        found = section.map(|index| (index, None, Some(new_line)));
                    }
                    new_line += 1;
                }
                Some(b'-') => {
                    if matches(&line[1..]) {
                        found = section.map(|index| (index, Some(old_line), None));
                    }
                    old_line += 1;
                }
                Some(b' ') => {
                    old_line += 1;
                    new_line += 1;
                }
                _ => {}
            }
        }
    }
    if sections != files.len() {
        return Err(invalid_diff_output());
    }
    Ok(found.map(|(index, old_line, new_line)| {
        let (path, previous_path) = files[index].clone();
        HistoryDiffLocation {
            path,
            previous_path,
            old_line,
            new_line,
        }
    }))
}

pub fn history_commit(
    path: &Path,
    oid: &str,
    token: &CancellationToken,
) -> Result<CommitSummary, AppError> {
    let oid = resolve(path, oid, token)?;
    let output = git(
        path,
        &[
            "show",
            "-s",
            "--encoding=UTF-8",
            "--no-notes",
            "--no-show-signature",
            "--no-color",
            "--format=%H%x00%P%x00%an%x00%ae%x00%aI%x00%s%x00%B",
            &oid,
        ],
        token,
    )?;
    let fields = output
        .stdout
        .split(|b| *b == 0)
        .map(|s| String::from_utf8_lossy(s).into_owned())
        .collect::<Vec<_>>();
    if fields.len() != 7 {
        return Err(AppError::new(
            "invalidHistoryOutput",
            "Git returned invalid commit metadata.",
            None,
        ));
    }
    Ok(CommitSummary {
        oid,
        parents: fields[1].split_whitespace().map(str::to_owned).collect(),
        shallow_boundary: None,
        author_name: fields[2].clone(),
        author_email: fields[3].clone(),
        authored_at: fields[4].clone(),
        subject: fields[5].clone(),
        description: fields[6].clone(),
        decorations: vec![],
    })
}

#[derive(Debug, Clone, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BlameNavigation {
    pub oid: String,
    pub path: String,
    pub parents: Vec<String>,
    pub parent_path: Option<String>,
}

pub fn blame_navigation(
    path: &Path,
    oid: &str,
    file: &str,
    token: &CancellationToken,
) -> Result<BlameNavigation, AppError> {
    validate_relative_path(file, "invalidPath", "Choose a repository-relative file.")?;
    let oid = resolve(path, oid, token)?;
    let output = git(path, &["rev-list", "--parents", "-n", "1", &oid], token)?;
    let parents = String::from_utf8_lossy(&output.stdout)
        .split_whitespace()
        .skip(1)
        .map(str::to_owned)
        .collect::<Vec<_>>();
    let mut parent_path = parents.first().map(|_| file.to_owned());
    if let Some(parent) = parents.first() {
        let output = git(
            path,
            &["diff-tree", "-r", "-M", "--name-status", "-z", parent, &oid],
            token,
        )?;
        let mut fields = output.stdout.split(|b| *b == 0);
        while let (Some(status), Some(source)) = (fields.next(), fields.next()) {
            match status.first() {
                Some(b'R' | b'C') => {
                    if fields.next() == Some(file.as_bytes()) {
                        parent_path = (status[0] == b'R')
                            .then(|| String::from_utf8_lossy(source).into_owned());
                        break;
                    }
                }
                Some(b'A') if source == file.as_bytes() => {
                    parent_path = None;
                    break;
                }
                _ => {}
            }
        }
    }
    Ok(BlameNavigation {
        oid,
        path: file.into(),
        parents,
        parent_path,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            // Respect the test runner's temporary volume. Keeping fixtures
            // beside source makes ordinary Git status/staging see nested
            // repositories while acceptance is running.
            let path = std::env::temp_dir().join(format!(
                "khronos-history-search-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir(&path).expect("create an owned history-search fixture");
            let fixture = Self(path);
            fixture.run(&["init", "-q", "-b", "main"]);
            fixture.run(&["config", "user.name", "History Investigator"]);
            fixture.run(&["config", "user.email", "history@example.test"]);
            fixture.run(&["config", "commit.gpgsign", "false"]);
            fixture
        }
        fn run(&self, args: &[&str]) -> String {
            let output = Command::new("git")
                .arg("-C")
                .arg(&self.0)
                .args(args)
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .output()
                .unwrap();
            assert!(
                output.status.success(),
                "{args:?}: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            String::from_utf8_lossy(&output.stdout).trim().into()
        }
        fn commit(&self, file: &str, contents: &str, message: &str) -> String {
            fs::write(self.0.join(file), contents).unwrap();
            self.run(&["add", "--", file]);
            self.run(&["commit", "-qm", message]);
            self.run(&["rev-parse", "HEAD"])
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn file_history_parents_resolve_each_literal_name_and_unavailable_side() {
        let repo = Fixture::new();
        let source = "old [literal].txt";
        let left_path = "left [literal].txt";
        let right_path = "right [literal].txt";
        let merged_path = "resolved [literal].txt";
        let common = "stable unchanged material repeated for rename matching\n".repeat(16);
        let root = repo.commit(source, &common, "base");
        repo.run(&["branch", "other"]);
        repo.run(&["mv", "--", source, left_path]);
        let left = repo.commit(left_path, &format!("{common}left bytes\n"), "left rename");
        repo.run(&["switch", "other"]);
        repo.run(&["mv", "--", source, right_path]);
        let right = repo.commit(
            right_path,
            &format!("{common}right bytes\n"),
            "right rename",
        );
        repo.run(&["mv", "--", right_path, merged_path]);
        let tree = repo.run(&["write-tree"]);
        let merged = repo.run(&[
            "commit-tree",
            &tree,
            "-p",
            &left,
            "-p",
            &right,
            "-m",
            "merge rename",
        ]);
        repo.run(&["branch", "merged", &merged]);
        let index = fs::read(repo.0.join(".git/index")).unwrap();
        let token = CancellationToken::default();
        let present = |oid: &str, path: &str| HistoricalFileParent {
            oid: oid.into(),
            state: HistoricalFileParentState::Present { path: path.into() },
        };
        assert_eq!(
            file_history_parents(&repo.0, &left, left_path, &token).unwrap(),
            vec![present(&root, source)],
        );
        let parents = file_history_parents(&repo.0, &merged, merged_path, &token).unwrap();
        assert_eq!(
            parents,
            vec![present(&left, left_path), present(&right, right_path)]
        );
        assert!(
            file_history_parents(&repo.0, &root, source, &token)
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            repo.run(&["show", &format!("{left}:{left_path}")]),
            format!("{common}left bytes")
        );
        assert_eq!(
            repo.run(&["show", &format!("{right}:{right_path}")]),
            format!("{common}right bytes")
        );
        assert_eq!(repo.run(&["rev-parse", "HEAD"]), right);
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
        assert!(file_history_parents(&repo.0, "merged", merged_path, &token).is_err());

        // A path that existed in only one parent must not be offered for the other.
        let deleted_from_merge = file_history_parents(&repo.0, &merged, left_path, &token).unwrap();
        assert_eq!(
            deleted_from_merge,
            vec![
                present(&left, left_path),
                HistoricalFileParent {
                    oid: right.clone(),
                    state: HistoricalFileParentState::Absent
                },
            ]
        );
        let shallow = repo.0.join("shallow");
        repo.run(&[
            "clone",
            "-q",
            "--depth",
            "1",
            "--no-local",
            "-b",
            "merged",
            ".",
            shallow.to_str().unwrap(),
        ]);
        assert_eq!(
            file_history_parents(&shallow, &merged, merged_path, &token).unwrap(),
            [left, right]
                .into_iter()
                .map(|oid| HistoricalFileParent {
                    oid,
                    state: HistoricalFileParentState::Unavailable,
                })
                .collect::<Vec<_>>(),
        );
    }

    #[test]
    fn deleted_file_history_preserves_marker_like_names_and_opens_the_removal() {
        let repo = Fixture::new();
        repo.run(&["config", "user.name", "GC_HISTORY"]);
        repo.run(&["config", "log.showRoot", "false"]);
        let created = repo.commit("GC_HISTORY", "the last contents\n", "GC_HISTORY");
        let name = "archived [1].txt";
        repo.run(&["mv", "--", "GC_HISTORY", name]);
        repo.run(&["commit", "-qm", "Rename the file"]);
        repo.run(&["rm", "--", name]);
        repo.run(&["commit", "-qm", "Delete the file"]);
        let deleted = repo.run(&["rev-parse", "HEAD"]);
        let index = fs::read(repo.0.join(".git/index")).unwrap();
        let page = file_history_page(&repo.0, &deleted, name, None, &CancellationToken::default())
            .unwrap();
        assert!(page.complete && page.cursor.is_none());
        assert_eq!(page.entries.len(), 3);
        let [removal, rename, creation] = page.entries.as_slice() else {
            unreachable!()
        };
        assert_eq!(removal.commit.oid, deleted);
        assert_eq!(removal.path, name);
        assert_eq!(removal.status.as_deref(), Some("D"));
        let versions =
            file_history_parents(&repo.0, &deleted, name, &CancellationToken::default()).unwrap();
        assert_eq!(
            versions,
            vec![HistoricalFileParent {
                oid: rename.commit.oid.clone(),
                state: HistoricalFileParentState::Present { path: name.into() },
            }]
        );
        let diff = commit_file_diff(&repo.0, &removal.commit.oid, &removal.path, None).unwrap();
        assert!(diff.patch.contains("-the last contents"));
        assert_eq!(rename.previous_path.as_deref(), Some("GC_HISTORY"));
        assert_eq!(rename.status.as_deref(), Some("R"));
        assert_eq!(creation.path, "GC_HISTORY");
        assert_eq!(creation.commit.oid, created);
        assert_eq!(creation.commit.author_name, "GC_HISTORY");
        assert_eq!(creation.commit.subject, "GC_HISTORY");
        assert_eq!(creation.status.as_deref(), Some("A"));
        let absent = file_history_page(
            &repo.0,
            &deleted,
            "no such file.txt",
            None,
            &CancellationToken::default(),
        )
        .unwrap();
        assert!(absent.complete && absent.entries.is_empty());
        assert_eq!(repo.run(&["rev-parse", "HEAD"]), deleted);
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    }

    #[test]
    fn quoted_paths_remove_only_the_enclosing_pair_and_decode_git_control_escapes() {
        assert_eq!(decode_git_path("\"\\\"quoted\\\"\"").unwrap(), "\"quoted\"");
        assert_eq!(
            decode_git_path("\"bell\\a-back\\b-tab\\t-line\\n-vtab\\v-form\\f-return\\r\"")
                .unwrap(),
            "bell\u{7}-back\u{8}-tab\t-line\n-vtab\u{b}-form\u{c}-return\r"
        );
        for malformed in ["\"unfinished", "\"inside\"quote\"", "\"bad\\000path\""] {
            assert!(decode_git_path(malformed).is_err());
        }
    }

    #[test]
    fn external_commit_summary_preserves_utf8_and_excludes_notes_and_colour() {
        let repo = Fixture::new();
        let oid = repo.commit(
            "file.txt",
            "saved\n",
            "élève😀 subject\n\nUnicode élève😀 body",
        );
        repo.run(&["notes", "add", "-m", "Unexpected summary note", &oid]);
        repo.run(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        repo.run(&["config", "color.ui", "always"]);
        repo.run(&["config", "log.showNotes", "true"]);
        let summary = history_commit(&repo.0, &oid, &CancellationToken::default()).unwrap();
        assert_eq!(summary.oid, oid);
        assert_eq!(summary.subject, "élève😀 subject");
        assert!(summary.description.contains("Unicode élève😀 body"));
        assert!(!summary.description.contains("Unexpected summary note"));
        assert!(!summary.description.contains('\0'));
    }

    #[test]
    fn search_and_file_pages_preserve_unicode_under_configured_utf16_output() {
        let repo = Fixture::new();
        let first = repo.commit("file.txt", "base\n", "élève😀 first");
        let last = repo.commit("file.txt", "updated\n", "élève😀 second");
        repo.run(&["config", "i18n.logOutputEncoding", "UTF-16"]);
        repo.run(&["config", "color.ui", "always"]);
        let token = CancellationToken::default();
        let query = HistoryQuery {
            message: "élève".into(),
            scope: "main".into(),
            ..Default::default()
        };
        let search = search_history(&repo.0, query, None, &token).unwrap();
        assert_eq!(
            search
                .entries
                .iter()
                .map(|entry| entry.oid.as_str())
                .collect::<Vec<_>>(),
            [last.as_str(), first.as_str()]
        );
        assert_eq!(search.entries[0].subject, "élève😀 second");
        let history = file_history_page(&repo.0, &last, "file.txt", None, &token).unwrap();
        assert_eq!(history.entries.len(), 2);
        assert_eq!(history.entries[0].commit.subject, "élève😀 second");
        assert_eq!(history.entries[1].commit.subject, "élève😀 first");
    }

    #[test]
    fn paginates_whole_history_pins_refs_and_follows_old_renamed_paths() {
        let repo = Fixture::new();
        let oldest = repo.commit(
            "old name.txt",
            "initial\n",
            "needle older than loaded pages",
        );
        repo.run(&["branch", "hidden", &oldest]);
        repo.run(&["checkout", "-q", "hidden"]);
        let hidden = repo.commit("hidden.txt", "hidden\n", "hidden branch needle");
        repo.run(&["checkout", "-q", "main"]);
        let mut current = "old name.txt";
        let mut rename = String::new();
        for index in 1..225 {
            if index == 120 {
                repo.run(&["mv", "--", current, "new name.txt"]);
                repo.run(&["commit", "-qm", "rename history path"]);
                rename = repo.run(&["rev-parse", "HEAD"]);
                current = "new name.txt";
            }
            repo.commit(
                current,
                &format!("initial\n{index}\n"),
                &format!("change {index}"),
            );
        }
        let release = repo.run(&["rev-parse", "HEAD"]);
        repo.run(&["branch", "release/1.0", &release]);
        let token = CancellationToken::default();
        let query = HistoryQuery {
            message: "needle".into(),
            ..Default::default()
        };
        let first = search_history(&repo.0, query.clone(), None, &token).unwrap();
        assert!(!first.complete);
        assert_eq!(first.scanned, 200);
        let mut matches = first.entries;
        let cursor = first.cursor.unwrap();
        repo.commit(
            current,
            "new external commit\n",
            "needle after pinned search",
        );
        let second = search_history(&repo.0, query, Some(cursor), &token).unwrap();
        assert!(second.complete);
        assert!(second.entries.iter().any(|entry| entry.oid == oldest));
        matches.extend(second.entries);
        assert_eq!(matches.len(), 2);
        assert!(matches.iter().any(|entry| entry.oid == hidden));

        let head = repo.run(&["rev-parse", "HEAD"]);
        let branch = "refs/heads/release/1.0";
        let first = file_history_page(&repo.0, branch, current, None, &token).unwrap();
        let mut entries = first.entries;
        assert_eq!(entries[0].commit.oid, release);
        assert_ne!(entries[0].commit.oid, head);
        assert_eq!(first.cursor.as_ref().unwrap().revision, release);
        repo.run(&["branch", "-f", "release/1.0", &oldest]);
        let mut cursor = first.cursor;
        while cursor.is_some() {
            let page = file_history_page(&repo.0, branch, current, cursor, &token).unwrap();
            entries.extend(page.entries);
            cursor = page.cursor;
        }
        let reloaded = file_history_page(&repo.0, branch, current, None, &token).unwrap();
        assert!(reloaded.complete && reloaded.entries.is_empty());
        assert_eq!(repo.run(&["symbolic-ref", "--short", "HEAD"]), "main");
        assert_eq!(repo.run(&["rev-parse", "HEAD"]), head);
        assert!(
            entries.len() > 200,
            "count={} last={:?}",
            entries.len(),
            entries.last()
        );
        let renamed = entries
            .iter()
            .find(|entry| entry.commit.oid == rename)
            .unwrap();
        assert_eq!(renamed.path, "new name.txt");
        assert_eq!(renamed.previous_path.as_deref(), Some("old name.txt"));
        let original = entries
            .iter()
            .find(|entry| entry.commit.oid == oldest)
            .unwrap();
        assert_eq!(original.path, "old name.txt");
        let diff = commit_file_diff(&repo.0, &oldest, &original.path, None).unwrap();
        assert!(diff.patch.contains("+initial"));
        let navigation = blame_navigation(&repo.0, &rename, "new name.txt", &token).unwrap();
        assert_eq!(navigation.parent_path.as_deref(), Some("old name.txt"));
        assert_eq!(navigation.parents.len(), 1);
        let summary = history_commit(&repo.0, &oldest, &token).unwrap();
        assert_eq!(summary.subject, "needle older than loaded pages");
        assert!(summary.parents.is_empty());
    }

    #[test]
    fn blame_parent_distinguishes_added_file_from_existing_file_in_same_commit() {
        let repo = Fixture::new();
        fs::write(repo.0.join("existing.txt"), "before\n").unwrap();
        repo.run(&["add", "--", "existing.txt"]);
        repo.run(&["commit", "-qm", "Initial file"]);
        let parent = repo.run(&["rev-parse", "HEAD"]);
        let added = "new [literal] file.txt";
        fs::write(repo.0.join(added), "introduction\n").unwrap();
        fs::write(repo.0.join("existing.txt"), "after\n").unwrap();
        repo.run(&["add", "--", added, "existing.txt"]);
        repo.run(&["commit", "-qm", "Add and edit"]);
        let token = CancellationToken::default();
        let introduced = blame_navigation(&repo.0, "HEAD", added, &token).unwrap();
        assert_eq!(introduced.parents, [parent]);
        assert_eq!(introduced.parent_path, None);
        let existing = blame_navigation(&repo.0, "HEAD", "existing.txt", &token).unwrap();
        assert_eq!(existing.parent_path.as_deref(), Some("existing.txt"));
    }

    #[test]
    fn changed_line_search_is_literal_scoped_and_composes_with_filters() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let literal = "a.b*[c]|(d)+?{1}^$\\e";
        let first = repo.commit("a.txt", &format!("keep\n{literal}\n"), "add literal");
        repo.commit("a.txt", "keep\naxb\n", "decoy");
        let added = repo.commit("b.txt", "Mixed Case\nMovedLine\nz\n", "other file");
        // Moving a line changes it without changing the occurrence count.
        let moved = repo.commit("b.txt", "Mixed Case\nz\nMovedLine\n", "reorder");
        repo.run(&["config", "log.showRoot", "false"]);
        let search = |diff: Option<&str>, scope: &str, path: &str| {
            search_history(
                &repo.0,
                HistoryQuery {
                    scope: scope.into(),
                    path: path.into(),
                    diff_text: diff.map(Into::into),
                    ..Default::default()
                },
                None,
                &token,
            )
        };
        let oids =
            |page: HistorySearchPage| page.entries.into_iter().map(|e| e.oid).collect::<Vec<_>>();
        assert_eq!(oids(search(Some(literal), "main", "").unwrap()).len(), 2);
        assert!(oids(search(Some("a.b"), "main", "").unwrap()).contains(&first));
        assert!(search(Some(".*"), "main", "").unwrap().entries.is_empty());
        assert!(
            search(Some("mixed case"), "main", "")
                .unwrap()
                .entries
                .is_empty()
        );
        assert_eq!(
            oids(search(Some("  Mixed Case "), "main", "").unwrap()),
            std::slice::from_ref(&added)
        );
        assert_eq!(
            oids(search(Some("MovedLine"), "main", "b.txt").unwrap()),
            [moved.clone(), added]
        );
        assert!(oids(search(Some("MovedLine"), "main", "a.txt").unwrap()).is_empty());
        assert_eq!(
            oids(search(Some("MovedLine"), &format!("{first}..main"), "").unwrap()).len(),
            2
        );
        // Blank text means no diff filter; legacy JSON omits the field.
        assert_eq!(search(Some("  "), "", "").unwrap().entries.len(), 4);
        let legacy: HistoryQuery = serde_json::from_str("{}").unwrap();
        assert_eq!(legacy.diff_text, None);
        assert_eq!(
            search(Some("keep"), "", "").unwrap_err().kind,
            "historyScopeRequired"
        );
        assert_eq!(
            search(Some("a\nb"), "main", "").unwrap_err().kind,
            "invalidHistoryQuery"
        );
        let combined = search_history(
            &repo.0,
            HistoryQuery {
                scope: "main".into(),
                message: "reorder".into(),
                path: "b.txt".into(),
                diff_text: Some("MovedLine".into()),
                ..Default::default()
            },
            None,
            &token,
        )
        .unwrap();
        assert_eq!(oids(combined), [moved]);
    }

    #[test]
    fn changed_line_search_uses_rename_aware_diffs_on_both_literal_path_sides() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let old = "docs/old[1].txt";
        let middle = "docs/mid[1].txt";
        let new = "archive/new[1].txt";
        fs::create_dir(repo.0.join("docs")).unwrap();
        fs::create_dir(repo.0.join("archive")).unwrap();
        let unchanged = "unchanged needle\nlong line one to keep rename similarity high\n\
                         long line two to keep rename similarity high\n";
        let base = repo.commit(old, &format!("{unchanged}removed at rename\n"), "base");
        repo.run(&["mv", "--", old, middle]);
        // A match in a similarly named file cannot make either side of the rename match.
        let pure = repo.commit(
            "docs/old1.txt",
            "unchanged needle\n",
            "pure rename with decoy",
        );
        repo.run(&["mv", "--", middle, new]);
        let edited = repo.commit(new, &format!("{unchanged}added at rename\n"), "edit rename");
        repo.run(&["rm", "--", new]);
        repo.run(&["commit", "-qm", "delete the renamed file"]);
        let deleted = repo.run(&["rev-parse", "HEAD"]);

        let search = |filter: &str, text: &str| {
            let page = search_history(
                &repo.0,
                HistoryQuery {
                    scope: format!("{base}..main"),
                    path: filter.into(),
                    diff_text: Some(text.into()),
                    ..Default::default()
                },
                None,
                &token,
            )
            .unwrap();
            assert!(page.complete);
            page.entries.into_iter().map(|e| e.oid).collect::<Vec<_>>()
        };
        for filter in [old, middle] {
            assert!(search(filter, "unchanged needle").is_empty(), "{filter}");
            assert!(
                locate_diff_match(&repo.0, &pure, Some(filter), "unchanged needle", &token)
                    .unwrap()
                    .is_none()
            );
        }
        assert_eq!(search("docs/old1.txt", "unchanged needle"), [pure.as_str()]);
        assert_eq!(search(new, "unchanged needle"), [deleted.as_str()]);
        assert!(search("arch", "added at rename").is_empty());
        assert!(search("archive/new[1].txt/", "added at rename").is_empty());
        for filter in [middle, new, "archive/", "archive//./new[1].txt"] {
            assert_eq!(
                search(filter, "removed at rename"),
                [edited.as_str()],
                "{filter}"
            );
            let expected = if filter == middle {
                vec![edited.as_str()]
            } else {
                vec![deleted.as_str(), edited.as_str()]
            };
            assert_eq!(search(filter, "added at rename"), expected, "{filter}");
            let jump =
                locate_diff_match(&repo.0, &edited, Some(filter), "removed at rename", &token)
                    .unwrap()
                    .unwrap();
            assert_eq!(jump.previous_path.as_deref(), Some(middle));
            assert_eq!(
                (jump.path.as_str(), jump.old_line, jump.new_line),
                (new, Some(4), None)
            );
        }
        assert_eq!(
            locate_diff_match(&repo.0, &deleted, Some(new), "unchanged needle", &token)
                .unwrap()
                .unwrap()
                .old_line,
            Some(1)
        );
    }

    #[test]
    fn changed_line_search_refuses_partial_clone_config_but_metadata_search_works() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let oid = repo.commit("a.txt", "needle\n", "subject");
        let search = |diff: Option<&str>| {
            search_history(
                &repo.0,
                HistoryQuery {
                    scope: "main".into(),
                    diff_text: diff.map(Into::into),
                    ..Default::default()
                },
                None,
                &token,
            )
        };
        for key in ["remote.origin.promisor", "extensions.partialClone"] {
            repo.run(&["config", key, "true"]);
            assert_eq!(
                search(Some("needle")).unwrap_err().kind,
                "historyDiffSearchUnsupported"
            );
            let metadata = search(None).unwrap();
            assert_eq!(metadata.entries[0].oid, oid);
            repo.run(&["config", "--unset", key]);
        }
        assert_eq!(search(Some("needle")).unwrap().entries.len(), 1);
    }

    #[test]
    fn changed_line_search_ignores_textconv_and_external_diff_and_pages_with_cursor() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let marker = repo.0.join("ran");
        let script = repo.0.join("hook.sh");
        fs::write(
            &script,
            format!("#!/bin/sh\ntouch '{}'\ncat \"$1\"\n", marker.display()),
        )
        .unwrap();
        repo.run(&[
            "config",
            "diff.conv.textconv",
            &format!("sh {}", script.display()),
        ]);
        repo.run(&[
            "config",
            "diff.external",
            &format!("sh {}", script.display()),
        ]);
        fs::write(repo.0.join(".gitattributes"), "*.dat diff=conv\n").unwrap();
        let literal_path = "f[1].dat";
        let initial = repo.commit(literal_path, "needle\n", "add");
        for i in 0..205 {
            fs::write(repo.0.join(literal_path), format!("needle\nscoped {i}\n")).unwrap();
            repo.run(&["add", "--", literal_path]);
            repo.commit("g.txt", &format!("needle {i}\n"), &format!("c{i}"));
        }
        let query = HistoryQuery {
            scope: "main".into(),
            diff_text: Some("needle".into()),
            ..Default::default()
        };
        let first = search_history(&repo.0, query.clone(), None, &token).unwrap();
        assert!(!first.complete && first.entries.len() == 200);
        let second = search_history(&repo.0, query.clone(), first.cursor.clone(), &token).unwrap();
        assert!(second.complete && second.entries.len() == 6);
        let scoped_query = HistoryQuery {
            path: literal_path.into(),
            ..query.clone()
        };
        let scoped_first = search_history(&repo.0, scoped_query.clone(), None, &token).unwrap();
        assert!(!scoped_first.complete && scoped_first.entries.is_empty());
        assert_eq!(scoped_first.scanned, 200);
        repo.commit(literal_path, "new needle after pin\n", "advance ref");
        let scoped_second =
            search_history(&repo.0, scoped_query, scoped_first.cursor, &token).unwrap();
        assert!(scoped_second.complete);
        assert_eq!(scoped_second.scanned, 6);
        assert_eq!(
            scoped_second
                .entries
                .iter()
                .map(|entry| &entry.oid)
                .collect::<Vec<_>>(),
            [&initial]
        );
        let mut changed = query;
        changed.diff_text = Some("other".into());
        assert_eq!(
            search_history(&repo.0, changed, first.cursor, &token)
                .unwrap_err()
                .kind,
            "staleHistoryCursor"
        );
        assert!(!marker.exists());
    }

    #[test]
    fn sparse_changed_line_pages_return_each_match_once() {
        let repo = Fixture::new();
        let path = "a[1].txt";
        for i in 0..401 {
            let text = if i < 200 { "needle" } else { "decoy" };
            repo.commit(path, &format!("{text} {i}\n"), &format!("c{i}"));
        }
        let stock = repo.run(&[
            "--literal-pathspecs",
            "log",
            "--topo-order",
            "--format=%H",
            "--no-patch",
            "-Gneedle",
            "HEAD",
            "--",
            path,
        ]);
        let expected = stock.lines().map(str::to_owned).collect::<Vec<_>>();
        assert_eq!(expected.len(), 201);
        let tip = repo.run(&["rev-parse", "HEAD"]);
        let token = CancellationToken::default();
        for path_filter in ["", path] {
            repo.run(&["branch", "-f", "search-tip", &tip]);
            let query = HistoryQuery {
                scope: "search-tip".into(),
                path: path_filter.into(),
                diff_text: Some("needle".into()),
                ..Default::default()
            };
            let mut observed = Vec::new();
            let mut cursor = None;
            let mut complete = false;
            let mut scanned = Vec::new();
            for page_index in 0..5 {
                let page = search_history(&repo.0, query.clone(), cursor, &token).unwrap();
                scanned.push(page.scanned);
                observed.extend(page.entries.into_iter().map(|entry| entry.oid));
                if page_index == 0 {
                    assert!(observed.is_empty() && !page.complete);
                    repo.run(&["branch", "-f", "search-tip", expected.last().unwrap()]);
                }
                if page.complete {
                    complete = true;
                    break;
                }
                cursor = page.cursor;
                assert!(cursor.is_some());
            }
            assert!(complete);
            assert_eq!(scanned, [200, 200, 1]);
            let distinct = observed
                .iter()
                .collect::<std::collections::HashSet<_>>()
                .len();
            assert_eq!(
                observed.len(),
                distinct,
                "duplicate matches for path {path_filter:?}"
            );
            assert_eq!(
                observed, expected,
                "ordered matches for path {path_filter:?}"
            );
        }
    }

    #[test]
    fn locates_first_changed_line_with_typed_paths_and_never_context() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let odd = "odd name\nline.txt";
        let locate = |oid: &str, file: Option<&str>, text: &str| {
            locate_diff_match(&repo.0, oid, file, text, &token)
        };
        let base = repo.commit("a.txt", "needle ctx\nx\ny\nz\n", "base");
        let added = repo.commit("a.txt", "needle ctx\nx\ny\nz\nnew needle\n", "add");
        let loc = locate(&added, None, "needle").unwrap().unwrap();
        assert_eq!(
            (loc.path.as_str(), loc.old_line, loc.new_line),
            ("a.txt", None, Some(5))
        );
        // The unchanged first line is context, so it is never selected.
        assert_eq!(
            locate(&base, None, "needle ctx").unwrap().unwrap().new_line,
            Some(1)
        );
        assert!(locate(&added, None, "ctx").unwrap().is_none());
        let removed = repo.commit("a.txt", "needle ctx\nx\ny\nz\n", "remove");
        let loc = locate(&removed, None, "new needle").unwrap().unwrap();
        assert_eq!((loc.old_line, loc.new_line), (Some(5), None));
        repo.run(&["config", "diff.interHunkContext", "10"]);
        let joined = repo.commit("a.txt", "first\nx\ny\nz\nnew needle\n", "two changes");
        assert_eq!(
            locate(&joined, None, "new needle")
                .unwrap()
                .unwrap()
                .new_line,
            Some(5)
        );
        // A literal path containing a newline is a typed value, not split text.
        repo.commit(odd, "q1\nq2\nq3\nq4\n", "odd");
        let both = repo.commit(odd, "q1\nq2\nq3\nq4\nneedle two\n", "odd add");
        let loc = locate(&both, Some(odd), "needle").unwrap().unwrap();
        assert_eq!((loc.path.as_str(), loc.new_line), (odd, Some(5)));
        assert!(locate(&both, Some("a.txt"), "needle").unwrap().is_none());
        repo.run(&["mv", "--", odd, "moved needle.txt"]);
        fs::write(
            repo.0.join("moved needle.txt"),
            "q1\nq2\nq3\nq4\nneedle two\nrenamed needle\n",
        )
        .unwrap();
        repo.run(&["add", "-A"]);
        repo.run(&["commit", "-qm", "rename"]);
        let renamed = repo.run(&["rev-parse", "HEAD"]);
        let loc = locate(&renamed, None, "renamed").unwrap().unwrap();
        assert_eq!(loc.path, "moved needle.txt");
        assert_eq!(loc.previous_path.as_deref(), Some(odd));
        assert_eq!(loc.new_line, Some(6));
        for file in [odd, "moved needle.txt"] {
            assert_eq!(
                locate(&renamed, Some(file), "renamed").unwrap(),
                Some(loc.clone())
            );
            assert!(
                locate(&renamed, Some(file), "needle two")
                    .unwrap()
                    .is_none()
            );
        }
        // Wildcards are literal, text is trimmed, and blank/multiline text is rejected.
        assert!(locate(&added, None, "n*dle").unwrap().is_none());
        assert!(locate(&added, None, " new needle ").unwrap().is_some());
        assert_eq!(
            locate(&added, None, " ").unwrap_err().kind,
            "invalidHistoryQuery"
        );
        assert_eq!(
            locate(&added, None, "a\nb").unwrap_err().kind,
            "invalidHistoryQuery"
        );
    }

    #[test]
    fn filters_range_author_oid_dates_message_body_and_literal_path() {
        let repo = Fixture::new();
        let first = repo.commit("literal[1].txt", "first\n", "first subject\n\nbody needle");
        let second = repo.commit("other.txt", "second\n", "second");
        let token = CancellationToken::default();
        let query = HistoryQuery {
            message: "BODY NEEDLE".into(),
            author: "HISTORY@".into(),
            oid: first[..8].into(),
            path: "literal[1].txt".into(),
            since: "2000-01-01".into(),
            until: "2099-12-31".into(),
            ..Default::default()
        };
        let page = search_history(&repo.0, query, None, &token).unwrap();
        assert!(page.complete);
        assert_eq!(page.entries.len(), 1);
        assert_eq!(page.entries[0].oid, first);
        let page = search_history(
            &repo.0,
            HistoryQuery {
                scope: format!("{first}..{second}"),
                ..Default::default()
            },
            None,
            &token,
        )
        .unwrap();
        assert_eq!(page.entries.len(), 1);
        assert_eq!(page.entries[0].oid, second);
        let page = search_history(
            &repo.0,
            HistoryQuery {
                message: "absent".into(),
                ..Default::default()
            },
            None,
            &token,
        )
        .unwrap();
        assert!(page.complete && page.entries.is_empty());
        assert_eq!(
            search_history(
                &repo.0,
                HistoryQuery {
                    scope: "--all".into(),
                    ..Default::default()
                },
                None,
                &token
            )
            .unwrap_err()
            .kind,
            "invalidRevision"
        );
        assert_eq!(
            search_history(
                &repo.0,
                HistoryQuery {
                    since: "2026-00-02".into(),
                    ..Default::default()
                },
                None,
                &token
            )
            .unwrap_err()
            .kind,
            "invalidDate"
        );
        assert_eq!(
            search_history(
                &repo.0,
                HistoryQuery {
                    since: "2026-02-30".into(),
                    ..Default::default()
                },
                None,
                &token
            )
            .unwrap_err()
            .kind,
            "invalidDate"
        );
        token.cancel();
        assert_eq!(
            search_history(&repo.0, HistoryQuery::default(), None, &token)
                .unwrap_err()
                .kind,
            "operationCancelled"
        );
    }

    #[test]
    fn comparison_modes_and_blame_paths_are_explicit() {
        let repo = Fixture::new();
        let root = repo.commit("before.txt", "common line\n", "root");
        repo.run(&["checkout", "-qb", "topic"]);
        repo.run(&["mv", "before.txt", "after.txt"]);
        repo.run(&["commit", "-qm", "rename"]);
        let topic = repo.run(&["rev-parse", "HEAD"]);
        repo.run(&["checkout", "-q", "main"]);
        let main = repo.commit("main.txt", "main\n", "main branch");
        let token = CancellationToken::default();
        assert_eq!(
            comparison_endpoints(
                &repo.0,
                "refs/heads/main",
                "refs/heads/topic",
                "direct",
                &token
            )
            .unwrap(),
            (main.clone(), topic.clone())
        );
        let frozen = comparison_endpoints(
            &repo.0,
            "refs/heads/main",
            "refs/heads/topic",
            "mergeBase",
            &token,
        )
        .unwrap();
        repo.run(&["update-ref", "refs/heads/topic", &main]);
        assert_eq!(frozen, (root.clone(), topic.clone()));
        let diff = crate::compare_commits(&repo.0, &frozen.0, &frozen.1).unwrap();
        assert_eq!(diff.target_oid, topic);
        assert!(!diff.files.iter().any(|file| file.path == "main.txt"));
        let blame = file_blame(&repo.0, &topic, "after.txt").unwrap();
        assert_eq!(blame[0].oid, root);
        assert_eq!(blame[0].path.as_deref(), Some("before.txt"));
        assert!(
            blame_navigation(&repo.0, &root, "before.txt", &token)
                .unwrap()
                .parents
                .is_empty()
        );
        assert_eq!(
            decode_git_path("\"a\\t\\303\\251.txt\"").unwrap(),
            "a\té.txt"
        );
    }

    #[test]
    fn cancellation_terminates_an_active_bounded_process() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let cancel = token.clone();
        let worker = thread::spawn(move || {
            thread::sleep(Duration::from_millis(80));
            cancel.cancel();
        });
        // Git's documented shell alias is fixture-only, never built from user inputs.
        let started = Instant::now();
        let result = git(
            &repo.0,
            &["-c", "alias.historywait=!sleep 30", "historywait"],
            &token,
        );
        worker.join().unwrap();
        assert_eq!(result.unwrap_err().kind, "operationCancelled");
        assert!(started.elapsed() < Duration::from_secs(3));
    }

    #[test]
    fn bounded_history_output_accepts_the_exact_byte_limit_and_refuses_either_pipe_overflow() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let args = ["rev-parse".to_owned(), "--git-dir".to_owned()];
        let expected = bounded_git(&repo.0, &args, &token).unwrap().stdout;
        let exact = bounded_git_with_limit(&repo.0, &args, &token, expected.len()).unwrap();
        assert_eq!(exact.stdout, expected);
        assert_eq!(
            bounded_git_with_limit(&repo.0, &args, &token, expected.len() - 1)
                .unwrap_err()
                .kind,
            "historyOutputLimit"
        );
        let invalid = ["log".to_owned(), "--not-a-real-history-option".to_owned()];
        assert_eq!(
            bounded_git_with_limit(&repo.0, &invalid, &token, 1)
                .unwrap_err()
                .kind,
            "historyOutputLimit"
        );
        // An ordinary Git failure that fits must not be mislabeled as overflow.
        assert_ne!(
            bounded_git(&repo.0, &invalid, &token).unwrap_err().kind,
            "historyOutputLimit"
        );
    }

    #[cfg(unix)]
    #[test]
    fn cancellation_stays_active_after_git_exits_with_inherited_output_pipes_open() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let cancel = token.clone();
        let worker = thread::spawn(move || {
            thread::sleep(Duration::from_millis(100));
            cancel.cancel();
        });
        let started = Instant::now();
        let result = git(
            &repo.0,
            &["-c", "alias.historywait=!sleep 1 &", "historywait"],
            &token,
        );
        worker.join().unwrap();
        assert_eq!(result.unwrap_err().kind, "operationCancelled");
        assert!(started.elapsed() < Duration::from_millis(700));
    }

    #[test]
    fn empty_repository_and_annotated_tags_have_truthful_results() {
        let repo = Fixture::new();
        let token = CancellationToken::default();
        let empty = search_history(&repo.0, HistoryQuery::default(), None, &token).unwrap();
        assert!(empty.complete && empty.entries.is_empty());
        let root = repo.commit("file", "root\n", "tagged");
        repo.run(&["tag", "-a", "annotated", "-m", "annotation", &root]);
        repo.run(&["tag", "lightweight", &root]);
        let page = search_history(&repo.0, HistoryQuery::default(), None, &token).unwrap();
        assert_eq!(page.entries.len(), 1);
        assert_eq!(page.entries[0].oid, root);
        let stale = HistoryCursor {
            query: HistoryQuery::default(),
            revisions: vec![root],
            offset: 200,
        };
        assert_eq!(
            search_history(
                &repo.0,
                HistoryQuery {
                    message: "different".into(),
                    ..Default::default()
                },
                Some(stale),
                &token
            )
            .unwrap_err()
            .kind,
            "staleHistoryCursor"
        );
    }

    #[test]
    fn default_scope_excludes_internal_recovery_snapshots_but_explicit_oids_remain_inspectable() {
        let repo = Fixture::new();
        let root = repo.commit("file.txt", "committed\n", "ordinary history");
        fs::write(repo.0.join("file.txt"), "staged\n").unwrap();
        repo.run(&["add", "--", "file.txt"]);
        fs::write(repo.0.join("file.txt"), "unstaged\n").unwrap();
        let snapshot = repo.run(&["stash", "create", "internal recovery snapshot"]);
        let index = repo.run(&["rev-parse", &format!("{snapshot}^2")]);
        repo.run(&[
            "update-ref",
            "refs/git-khronos/recovery/test/worktree",
            &snapshot,
        ]);
        repo.run(&["update-ref", "refs/git-khronos/recovery/test/index", &index]);
        let token = CancellationToken::default();

        let ordinary = search_history(&repo.0, HistoryQuery::default(), None, &token).unwrap();
        assert!(ordinary.complete);
        assert_eq!(ordinary.entries.len(), 1);
        assert_eq!(ordinary.entries[0].oid, root);

        let explicit = search_history(
            &repo.0,
            HistoryQuery {
                scope: format!("{root}..{snapshot}"),
                ..Default::default()
            },
            None,
            &token,
        )
        .unwrap();
        assert!(explicit.complete);
        assert_eq!(explicit.entries.len(), 2);
        assert!(explicit.entries.iter().any(|entry| entry.oid == snapshot));
        assert!(explicit.entries.iter().any(|entry| entry.oid == index));
        assert_eq!(
            history_commit(&repo.0, &snapshot, &token).unwrap().oid,
            snapshot
        );

        // Exclusion is by ref namespace, not by object identity: a user ref can
        // legitimately make the same commit part of ordinary history.
        repo.run(&["branch", "user-visible-snapshot", &snapshot]);
        let visible = search_history(&repo.0, HistoryQuery::default(), None, &token).unwrap();
        assert!(visible.entries.iter().any(|entry| entry.oid == snapshot));
        assert!(visible.entries.iter().any(|entry| entry.oid == index));
    }
}
