//! User-requested reports over immutable commit selections, never repository hydration.
use super::{
    AppError, ensure_success, git_cancellation, run_git_with_stdout_limit, validate_commit_oid,
    without_lazy_fetch,
};
use serde::Serialize;
use std::{path::Path, time::Duration};

fn report(path: &Path, args: &[&str], cap: usize) -> Result<(Vec<u8>, bool), AppError> {
    without_lazy_fetch(|| {
        git_cancellation::inspect_within(Duration::from_secs(8), || {
            let (output, cut) = run_git_with_stdout_limit(path, args, cap)?;
            if !cut {
                ensure_success("read revision report", &output)?;
            }
            Ok((output.stdout, cut))
        })
    })
}

/// A raw OID fallback is not a version label, even if an existing tag looks hexadecimal.
pub fn version_description(path: &Path, oid: &str) -> Result<Option<String>, AppError> {
    validate_commit_oid(oid)?;
    let (out, cut) = report(
        path,
        &["describe", "--tags", "--long", "--always", oid],
        65536,
    )?;
    let label = std::str::from_utf8(&out)
        .ok()
        .and_then(|s| s.strip_suffix('\n'))
        .filter(|s| !cut && !s.is_empty());
    let Some(label) = label else {
        return Err(AppError::new(
            "invalidDescription",
            "Git returned a version label that cannot be displayed.",
            None,
        ));
    };
    Ok((!label.bytes().all(|c| c.is_ascii_hexdigit())).then(|| label.to_owned()))
}

#[derive(Debug, Serialize, specta::Type)]
pub struct Contributor {
    pub name: String,
    pub commits: u32,
}
#[derive(Debug, Serialize, specta::Type)]
pub struct ContributorSummary {
    pub contributors: Vec<Contributor>,
    pub truncated: bool,
}

pub fn contributor_summary(
    path: &Path,
    tip: &str,
    base: Option<&str>,
) -> Result<ContributorSummary, AppError> {
    validate_commit_oid(tip)?;
    let range = match base {
        Some(oid) => {
            validate_commit_oid(oid)?;
            format!("{oid}..{tip}")
        }
        None => tip.to_owned(),
    };
    let (out, cut) = report(
        path,
        &["shortlog", "-sn", "--group=author", &range, "--"],
        128 * 1024,
    )?;
    let mut contributors = Vec::new();
    let mut truncated = cut;
    for line in out.split_inclusive(|b| *b == b'\n') {
        if cut && !line.ends_with(b"\n") {
            break;
        }
        if contributors.len() == 100 {
            truncated = true;
            break;
        }
        let text = String::from_utf8_lossy(line);
        let Some((count, name)) = text.trim_end_matches('\n').split_once('\t') else {
            return Err(AppError::new(
                "invalidShortlog",
                "Git returned an unreadable contributor report.",
                None,
            ));
        };
        let commits = count.trim().parse().map_err(|_| {
            AppError::new(
                "invalidShortlog",
                "Git returned an invalid commit count.",
                None,
            )
        })?;
        contributors.push(Contributor {
            name: name.into(),
            commits,
        });
    }
    Ok(ContributorSummary {
        contributors,
        truncated,
    })
}
