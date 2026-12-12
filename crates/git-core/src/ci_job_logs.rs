//! Bounded, inert previews for explicitly selected workflow job logs.
use super::*;
use reqwest::header::{ACCEPT, AUTHORIZATION, HeaderValue, LOCATION};
use reqwest::{Client, Response, StatusCode};
use std::future::Future;
use std::task::Poll;

const MAX_LOG_BYTES: usize = 256 * 1024;
const MAX_LOG_LINES: usize = 3_000;
const MAX_LOCATION_BYTES: usize = 16 * 1024;

#[derive(Clone, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct CiJobLogPreview {
    pub text: String,
    pub truncated: bool,
}

impl std::fmt::Debug for CiJobLogPreview {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("CiJobLogPreview")
            .field("bytes", &self.text.len())
            .field("truncated", &self.truncated)
            .finish()
    }
}

const MAX_METADATA_BYTES: usize = 2 * 1024 * 1024;
const TOKEN_BYTES: usize = 8192;
const API_ORIGIN: &str = "https://api.github.com";
const DEADLINE: Duration = Duration::from_secs(18);

pub fn load_ci_job_log(
    path: &Path,
    remote: &str,
    selection: &CiRunSelection,
    page: u32,
    job: &str,
    cancellation: &CancellationToken,
) -> Result<CiJobLogPreview, AppError> {
    hosting::validate_workflow_selection(selection, page)?;
    let id = job
        .parse::<u64>()
        .ok()
        .filter(|id| *id != 0 && id.to_string() == job)
        .ok_or_else(|| {
            log_error(
                "hostingRequest",
                "Choose a valid job from the selected workflow attempt.",
            )
        })?;
    without_lazy_fetch_cancellable(cancellation, || {
        git_cancellation::inspect_within(DEADLINE, || {
            let repository = hosting::repository_for_remote(path, remote)?;
            if !repository.eq_ignore_ascii_case(&selection.repository) {
                return Err(stale_log());
            }
            let auth = authorization(cancellation)?;
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|_| connection_failed())?;
            let result = runtime.block_on(cancellable(
                async {
                    let api = http_client()?;
                    let logs = http_client()?;
                    let http = JobLogHttp {
                        api: &api,
                        download: &logs,
                        origin: API_ORIGIN,
                        approve_location: &approved_log_location,
                    };
                    request_log(&http, &auth, &repository, selection, page, id).await
                },
                cancellation,
            ));
            runtime.shutdown_background();
            let result = result?;
            if hosting::repository_for_remote(path, remote)? != repository
                || authorization(cancellation)? != auth
            {
                return Err(stale_log());
            }
            git_cancellation::inspection_checkpoint()?;
            Ok(result)
        })
    })
}

fn log_error(kind: &str, message: &str) -> AppError {
    AppError::new(
        kind,
        message,
        Some("You can still open the selected job on GitHub."),
    )
}

fn stale_log() -> AppError {
    log_error(
        "hostingStale",
        "The repository, workflow job or GitHub credentials changed. Reload the selected attempt.",
    )
}

fn connection_failed() -> AppError {
    log_error(
        "ciLogConnection",
        "Could not read the GitHub job log over HTTPS.",
    )
}

fn authorization(cancellation: &CancellationToken) -> Result<HeaderValue, AppError> {
    let mut command = hosting::github_cli_command();
    command.args(["auth", "token", "--hostname", "github.com"]);
    let refusal = || {
        log_error(
            "ciLogAccess",
            "No usable GitHub credential is available. Authenticate with the GitHub CLI and retry.",
        )
    };
    let captured = capture_cancellable_command(
        command,
        cancellation,
        Some(TOKEN_BYTES + 2),
        StderrCapture::Limited(8192),
    )
    .map_err(|error| {
        if matches!(
            error.kind.as_str(),
            "operationCancelled" | "gitInspectionTimeout"
        ) {
            error
        } else {
            refusal()
        }
    })?;
    if captured.truncated || !captured.output.status.success() {
        return Err(refusal());
    }
    let bytes = captured.output.stdout.as_slice();
    let token = bytes
        .strip_suffix(b"\r\n")
        .or_else(|| bytes.strip_suffix(b"\n"))
        .unwrap_or(bytes);
    if token.is_empty() || token.len() > TOKEN_BYTES || !token.iter().all(u8::is_ascii_graphic) {
        return Err(refusal());
    }
    let mut value = b"Bearer ".to_vec();
    value.extend_from_slice(token);
    let mut header = HeaderValue::from_bytes(&value).map_err(|_| refusal())?;
    header.set_sensitive(true);
    Ok(header)
}

fn http_client() -> Result<Client, AppError> {
    http_builder().build().map_err(|_| connection_failed())
}

fn http_builder() -> reqwest::ClientBuilder {
    Client::builder()
        .https_only(true)
        .tls_backend_native()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .referer(false)
        .no_proxy()
        .no_gzip()
        .no_brotli()
        .no_deflate()
        .no_zstd()
        .connect_timeout(Duration::from_secs(5))
        .read_timeout(Duration::from_secs(5))
        .timeout(DEADLINE)
        .user_agent(concat!("Git-Khronos/", env!("CARGO_PKG_VERSION")))
}

async fn cancellable<T>(
    future: impl Future<Output = Result<T, AppError>>,
    cancellation: &CancellationToken,
) -> Result<T, AppError> {
    let mut future = std::pin::pin!(future);
    let mut tick = std::pin::pin!(tokio::time::sleep(Duration::from_millis(25)));
    std::future::poll_fn(|context| {
        if let Err(error) = git_cancellation::inspection_checkpoint() {
            return Poll::Ready(Err(error));
        }
        if cancellation.is_cancelled() {
            return Poll::Ready(Err(operation_cancelled()));
        }
        if let Poll::Ready(result) = future.as_mut().poll(context) {
            return Poll::Ready(result);
        }
        if tick.as_mut().poll(context).is_ready() {
            tick.as_mut()
                .reset(tokio::time::Instant::now() + Duration::from_millis(25));
            let _ = tick.as_mut().poll(context);
        }
        Poll::Pending
    })
    .await
}

struct JobLogHttp<'a> {
    api: &'a Client,
    download: &'a Client,
    origin: &'a str,
    approve_location: &'a dyn Fn(&str) -> Option<url::Url>,
}

impl JobLogHttp<'_> {
    async fn api_get(
        &self,
        credential: &HeaderValue,
        endpoint: &str,
    ) -> Result<Response, AppError> {
        self.api
            .get(format!("{}/{endpoint}", self.origin))
            .header(AUTHORIZATION, credential.clone())
            .header(ACCEPT, "application/vnd.github+json")
            .send()
            .await
            .map_err(|_| connection_failed())
    }
}

fn api_refusal(status: StatusCode) -> AppError {
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => log_error(
            "ciLogAccess",
            "GitHub refused the job-log read. Check your Actions read access or rate limit.",
        ),
        StatusCode::NOT_FOUND => log_error(
            "ciLogUnavailable",
            "GitHub did not make this job log available. It may be missing, outside retention or inaccessible.",
        ),
        StatusCode::GONE => log_error(
            "ciLogExpired",
            "GitHub reports that this job log is no longer available.",
        ),
        StatusCode::TOO_MANY_REQUESTS => log_error(
            "ciLogRateLimited",
            "GitHub rate limited the read. Try again later.",
        ),
        _ => connection_failed(),
    }
}

async fn json_response(mut response: Response) -> Result<serde_json::Value, AppError> {
    let invalid = || {
        log_error(
            "ciLogResponse",
            "GitHub returned unreadable or oversized workflow metadata.",
        )
    };
    if response.status() != StatusCode::OK {
        return Err(api_refusal(response.status()));
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_METADATA_BYTES as u64)
    {
        return Err(invalid());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| connection_failed())? {
        if chunk.len() > MAX_METADATA_BYTES - bytes.len() {
            return Err(invalid());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| invalid())
}

async fn request_log(
    http: &JobLogHttp<'_>,
    credential: &HeaderValue,
    repository: &str,
    selection: &CiRunSelection,
    page: u32,
    job: u64,
) -> Result<CiJobLogPreview, AppError> {
    let prefix = format!(
        "repos/{repository}/actions/runs/{}/attempts/{}",
        selection.run_id, selection.run_attempt
    );
    let job_page = format!("{prefix}/jobs?per_page={}&page={page}", hosting::LIMIT);
    let run = json_response(http.api_get(credential, &prefix).await?).await?;
    let jobs = json_response(http.api_get(credential, &job_page).await?).await?;
    let mut responses = [(prefix, Some(run)), (job_page, Some(jobs))];
    let detail = hosting::load_workflow_jobs_from(repository, selection, page, |endpoint| {
        responses
            .iter_mut()
            .find(|(path, _)| path == endpoint)
            .and_then(|(_, response)| response.take())
            .ok_or_else(stale_log)
    })?;
    let id = job.to_string();
    let mut candidates = detail.jobs.iter().filter(|entry| entry.id == id);
    let selected = candidates.next().ok_or_else(stale_log)?;
    if candidates.next().is_some() {
        return Err(stale_log());
    }
    if selected.status != "completed" {
        return Err(log_error(
            "ciLogUnavailable",
            "The selected job has not completed; its log is not available here yet.",
        ));
    }

    let response = http
        .api_get(
            credential,
            &format!("repos/{repository}/actions/jobs/{job}/logs"),
        )
        .await?;
    if response.status() != StatusCode::FOUND {
        return Err(api_refusal(response.status()));
    }
    let mut locations = response.headers().get_all(LOCATION).iter();
    let location = locations
        .next()
        .and_then(|value| value.to_str().ok())
        .and_then(http.approve_location)
        .filter(|_| locations.next().is_none())
        .ok_or_else(|| {
            log_error(
                "ciLogLocation",
                "GitHub returned an unsupported job-log download location.",
            )
        })?;
    // This separate client sends no provider authorization or referer, and
    // does not follow a second redirect, even to another approved host.
    let mut response = http
        .download
        .get(location)
        .header(ACCEPT, "text/plain")
        .send()
        .await
        .map_err(|_| connection_failed())?;
    match response.status() {
        StatusCode::OK => {}
        StatusCode::GONE => {
            return Err(log_error(
                "ciLogExpired",
                "The temporary GitHub log download has expired. Reload the log to request a new link.",
            ));
        }
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN | StatusCode::NOT_FOUND => {
            return Err(log_error(
                "ciLogLinkUnavailable",
                "The temporary job-log download is unavailable or may have expired. Reload the log for a new link.",
            ));
        }
        _ => return Err(connection_failed()),
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| connection_failed())? {
        let remaining = MAX_LOG_BYTES - bytes.len();
        if chunk.len() > remaining {
            bytes.extend_from_slice(&chunk[..remaining]);
            return Ok(log_preview(&bytes, true));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(log_preview(&bytes, false))
}

// Only a Location returned by the authenticated GitHub job endpoint is passed
// here. Never read a caller-supplied log URL and never reuse provider auth for
// the download request. Keep the signed query out of errors or display.
fn approved_log_location(value: &str) -> Option<url::Url> {
    if value.len() > MAX_LOCATION_BYTES || value.bytes().any(|byte| byte.is_ascii_control()) {
        return None;
    }
    let url = url::Url::parse(value).ok()?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let host = url.domain()?;
    let approved = host == "results-receiver.actions.githubusercontent.com"
        || host
            .strip_suffix(".blob.core.windows.net")
            .is_some_and(|account| {
                (3..=24).contains(&account.len())
                    && account
                        .bytes()
                        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
            });
    approved.then_some(url)
}

fn log_preview(bytes: &[u8], more_bytes: bool) -> CiJobLogPreview {
    let overflow = bytes.len() > MAX_LOG_BYTES;
    let bytes = &bytes[..bytes.len().min(MAX_LOG_BYTES)];
    let text = if overflow || more_bytes {
        // A byte cap may cut a valid UTF-8 code point; don't display a
        // replacement character in the middle of that cut.
        match std::str::from_utf8(bytes) {
            Err(error) if error.error_len().is_none() => &bytes[..error.valid_up_to()],
            _ => bytes,
        }
    } else {
        bytes
    };
    let decoded = String::from_utf8_lossy(text);
    let mut chars = decoded.chars().peekable();
    let mut lines = 1;
    let mut displayed = String::new();
    let mut clipped = overflow || more_bytes;
    while let Some(ch) = chars.next() {
        let ch = match ch {
            '\r' if chars.peek() == Some(&'\n') => continue,
            '\r' | '\n' => '\n',
            '\x1b' => {
                match chars.peek() {
                    Some('[') => {
                        chars.next();
                        skip_csi(&mut chars);
                    }
                    // String controls end at ST; OSC also allows BEL.
                    Some(']' | 'P' | '^' | '_' | 'X') => {
                        chars.next();
                        skip_control_string(&mut chars);
                    }
                    _ => {}
                }
                continue;
            }
            '\u{009b}' => {
                skip_csi(&mut chars);
                continue;
            }
            '\u{0090}' | '\u{0098}' | '\u{009d}' | '\u{009e}' | '\u{009f}' => {
                skip_control_string(&mut chars);
                continue;
            }
            '\u{061c}'
            | '\u{200e}'
            | '\u{200f}'
            | '\u{202a}'..='\u{202e}'
            | '\u{2066}'..='\u{2069}' => continue,
            value if value.is_control() && value != '\t' => continue,
            value => value,
        };
        if ch == '\n' {
            if lines == MAX_LOG_LINES {
                clipped |= chars.peek().is_some();
                break;
            }
            lines += 1;
        }
        // Replacement characters for invalid UTF-8 can occupy more space
        // than the source bytes, so cap the serialized text separately.
        if displayed.len() + ch.len_utf8() > MAX_LOG_BYTES {
            clipped = true;
            break;
        }
        displayed.push(ch);
    }
    CiJobLogPreview {
        text: displayed,
        truncated: clipped,
    }
}

fn skip_csi(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) {
    while let Some(ch) = chars.peek() {
        if (' '..='?').contains(ch) {
            chars.next();
        } else {
            if ('@'..='~').contains(ch) {
                chars.next();
            }
            break;
        }
    }
}

fn skip_control_string(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) {
    // Stop before a line break rather than joining unrelated log lines
    // when an untrusted terminal control sequence is not terminated.
    while chars.peek().is_some_and(|ch| !matches!(ch, '\r' | '\n')) {
        match chars.next() {
            Some('\x07' | '\u{009c}') => break,
            Some('\x1b') if chars.peek() == Some(&'\\') => {
                chars.next();
                break;
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_documented_https_log_storage_hosts_are_approved() {
        for location in [
            "https://results-receiver.actions.githubusercontent.com/path?fixture=opaque",
            "https://ownedexample.blob.core.windows.net/path?fixture=opaque",
        ] {
            assert!(approved_log_location(location).is_some());
        }
        for location in [
            "http://ownedexample.blob.core.windows.net/path",
            "https://ownedexample.blob.core.windows.net:9443/path",
            "https://user@ownedexample.blob.core.windows.net/path",
            "https://ownedexample.blob.core.windows.net.attacker.invalid/path",
            "https://a.example.blob.core.windows.net/path",
            "https://api.github.com/path",
            "https://127.0.0.1/path",
            "https://ownedexample.blob.core.windows.net/path#fragment",
            "/path",
        ] {
            assert!(approved_log_location(location).is_none());
        }
    }

    #[test]
    fn log_text_keeps_markup_literal_but_omits_terminal_controls_and_bidi() {
        let bytes = b"\x1b[31mfailed\x1b[0m\r\n\x1b]8;;https://example.test/hidden\x07<b>literal</b>\x1b]8;;\x1b\\\tend\xe2\x80\xae";
        let preview = log_preview(bytes, false);
        assert_eq!(preview.text, "failed\n<b>literal</b>\tend");
        assert!(!preview.truncated);
        assert!(!format!("{preview:?}").contains("failed"));
        assert_eq!(
            log_preview(b"first\x1b]8;unclosed\r\nsecond", false).text,
            "first\nsecond"
        );
    }

    #[test]
    fn log_preview_bounds_bytes_lines_and_invalid_utf8_expansion() {
        let long = vec![b'x'; MAX_LOG_BYTES + 5];
        let result = log_preview(&long, false);
        assert_eq!(result.text.len(), MAX_LOG_BYTES);
        assert!(result.truncated);
        let invalid = vec![0xff; MAX_LOG_BYTES];
        let result = log_preview(&invalid, false);
        assert!(result.text.len() <= MAX_LOG_BYTES);
        assert!(result.truncated);
        let rows = "row\n".repeat(MAX_LOG_LINES + 3);
        let result = log_preview(rows.as_bytes(), false);
        assert_eq!(result.text.lines().count(), MAX_LOG_LINES);
        assert!(result.truncated);
        assert!(!log_preview(b"complete\n", false).truncated);
        assert!(log_preview(b"excerpt", true).truncated);
    }
}

#[cfg(all(test, unix))]
#[path = "ci_job_logs_tls_tests.rs"]
mod tls_tests;
