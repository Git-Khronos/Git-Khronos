//! Inspect only specific REST response headers. Do not retain or show header
//! values, authorization links, response bodies, or CLI diagnostics on failure.
use super::AppError;

fn unavailable() -> AppError {
    AppError::new(
        "hostingUnavailable",
        "GitHub data could not be loaded.",
        Some("Check GitHub CLI authentication, repository access and connectivity."),
    )
}

pub(super) fn body(bytes: &[u8], success: bool, now: u64) -> Result<&[u8], AppError> {
    let Some(end) = bytes.windows(2).position(|w| w == b"\n\n" || w == b"\n\r") else {
        return Err(unavailable());
    };
    let (header, rest) = bytes.split_at(end);
    let payload = rest
        .strip_prefix(b"\n\r\n")
        .or_else(|| rest.strip_prefix(b"\n\n"))
        .ok_or_else(unavailable)?;
    let mut lines = std::str::from_utf8(header)
        .map_err(|_| unavailable())?
        .lines();
    let mut status_line = lines
        .next()
        .ok_or_else(unavailable)?
        .split_ascii_whitespace();
    if !status_line.next().is_some_and(|s| s.starts_with("HTTP/")) {
        return Err(unavailable());
    }
    let status = status_line
        .next()
        .and_then(|v| v.parse::<u16>().ok())
        .ok_or_else(unavailable)?;
    let mut sso = false;
    let mut remaining = None;
    let mut reset = None;
    let mut after = None;
    for line in lines {
        let (key, value) = line.split_once(':').ok_or_else(unavailable)?;
        let value = value.trim();
        if key.eq_ignore_ascii_case("x-github-sso") {
            sso |= matches!(
                value.split(';').next().unwrap_or("").trim(),
                "required" | "partial-results"
            );
        } else if key.eq_ignore_ascii_case("retry-after") {
            after = value.parse::<u64>().ok();
        } else if key.eq_ignore_ascii_case("x-ratelimit-remaining") {
            remaining = value.parse::<u64>().ok();
        } else if key.eq_ignore_ascii_case("x-ratelimit-reset") {
            reset = value.parse::<u64>().ok();
        }
    }
    if status == 429 || (status == 403 && (remaining == Some(0) || after.is_some())) {
        let primary = reset
            .filter(|_| remaining == Some(0))
            .map(|epoch| epoch.saturating_sub(now));
        let delay = after.max(primary).filter(|v| *v > 0).unwrap_or(60);
        return Err(AppError::new(
            "githubRateLimit",
            format!("GitHub limited API reads. Wait at least {delay} s before retrying."),
            Some("Retry explicitly with the selected GitHub account."),
        ));
    }
    if sso && (status == 403 || (200..300).contains(&status)) {
        return Err(AppError::new(
            "githubSso",
            "GitHub organization single sign-on (SSO) is required for a complete result.",
            Some(
                "Sign in to the organization on GitHub and authorize the selected GitHub CLI account before retrying.",
            ),
        ));
    }
    if !success || !(200..300).contains(&status) {
        return Err(unavailable());
    }
    Ok(payload)
}

#[test]
fn github_read_headers_separate_sso_rate_limits_and_generic_denials() {
    for (header, success, kind, message) in [
        (
            "403 Forbidden\r\nX-GitHub-SSO: required; url=private",
            false,
            "githubSso",
            "single sign-on",
        ),
        (
            "200 OK\nX-GitHub-SSO: partial-results; organizations=private",
            true,
            "githubSso",
            "single sign-on",
        ),
        (
            "403 Forbidden\nX-RateLimit-Remaining: 0\nX-RateLimit-Reset: 111",
            false,
            "githubRateLimit",
            "11 s",
        ),
        ("429\nRetry-After: 34", false, "githubRateLimit", "34 s"),
        (
            "429\nRetry-After: private",
            false,
            "githubRateLimit",
            "60 s",
        ),
        ("403 Forbidden", false, "hostingUnavailable", "could not"),
    ] {
        let bytes = format!("HTTP/2.0 {header}\r\n\r\nprivate");
        let err = body(bytes.as_bytes(), success, 100).unwrap_err();
        assert_eq!(err.kind, kind);
        assert!(err.message.contains(message));
        assert!(!serde_json::to_string(&err).unwrap().contains("private"));
    }
    assert_eq!(
        body(
            b"HTTP/2.0 200 OK\nContent-Type: application/json\n\n[]",
            true,
            0
        )
        .unwrap(),
        b"[]"
    );
}
