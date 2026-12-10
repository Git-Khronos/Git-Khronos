//! On-demand literal search in the tracked working tree. Never run during hydration.
use super::{
    AppError, TRACKED_FILE_SEARCH_BUDGET, ensure_success, git_cancellation,
    run_git_with_stdout_limit,
};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Serialize, specta::Type)]
pub struct ContentMatch {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(Debug, Serialize, specta::Type)]
pub struct ContentSearchPage {
    pub matches: Vec<ContentMatch>,
    pub truncated: bool,
}

pub fn search(path: &Path, query: &str) -> Result<ContentSearchPage, AppError> {
    if query.is_empty() || query.chars().count() > 200 || query.contains(['\n', '\r', '\0']) {
        return Err(AppError::new(
            "invalidContentSearch",
            "Enter 1 to 200 characters on one line.",
            None,
        ));
    }
    let (out, cut) = git_cancellation::inspect_within(TRACKED_FILE_SEARCH_BUDGET, || {
        run_git_with_stdout_limit(
            path,
            &[
                "grep",
                "--no-color",
                "--no-heading",
                "--no-break",
                "--no-column",
                "--no-textconv",
                "--no-recurse-submodules",
                "-I",
                "-n",
                "-z",
                "-F",
                "-e",
                query,
                "--",
            ],
            512 * 1024,
        )
    })?;
    if !cut && out.status.code() != Some(1) {
        ensure_success("find text in tracked files", &out)?;
    }
    let mut page = ContentSearchPage {
        matches: Vec::new(),
        truncated: cut,
    };
    let mut rest = out.stdout.as_slice();
    while !rest.is_empty() {
        // Git emits path NUL decimal-line NUL text LF. Paths can contain LF.
        let Some((path, tail)) = field(rest, 0) else {
            break;
        };
        let Some((number, tail)) = field(tail, 0) else {
            break;
        };
        let Some((line, next)) = field(tail, b'\n') else {
            break;
        };
        rest = next;
        let (Ok(path), Some(number)) = (
            std::str::from_utf8(path),
            std::str::from_utf8(number)
                .ok()
                .and_then(|n| n.parse().ok()),
        ) else {
            page.truncated = true;
            continue;
        };
        if page.matches.len() == 100 {
            page.truncated = true;
            break;
        }
        let text = String::from_utf8_lossy(line);
        let anchor = text.find(query).unwrap_or(0);
        let start = text[..anchor]
            .char_indices()
            .rev()
            .nth(79)
            .map_or(0, |(i, _)| i);
        let mut chars = text[start..].chars();
        let mut preview = if start == 0 {
            String::new()
        } else {
            String::from("…")
        };
        preview.extend(chars.by_ref().take(400));
        if chars.next().is_some() {
            preview.push('…');
        }
        page.matches.push(ContentMatch {
            path: path.into(),
            line: number,
            text: preview,
        });
    }
    Ok(page)
}
fn field(data: &[u8], separator: u8) -> Option<(&[u8], &[u8])> {
    let n = data.iter().position(|b| *b == separator)?;
    Some((&data[..n], &data[n + 1..]))
}
