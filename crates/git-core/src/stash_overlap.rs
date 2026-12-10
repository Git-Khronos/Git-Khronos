use super::*;
use std::collections::BTreeSet;

const BYTE_LIMIT: usize = 512 * 1024;
const PATH_LIMIT: usize = 8192;
const ROW_LIMIT: usize = 128;

#[derive(Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct StashOverlapReview {
    pub stash_oid: String,
    pub staged_paths: Vec<String>,
    pub unstaged_paths: Vec<String>,
    pub untracked_paths: Vec<String>,
    pub incomplete: bool,
}

// Do not consume a torn NUL record when the child exceeded its stdout budget.
fn records(bytes: &[u8]) -> impl Iterator<Item = &[u8]> {
    let end = bytes.iter().rposition(|b| *b == 0).unwrap_or(0);
    bytes[..end].split(|b| *b == 0).filter(|r| !r.is_empty())
}

fn listing(path: &Path, args: &[&str], incomplete: &mut bool) -> Result<Vec<u8>, AppError> {
    let (output, truncated) = run_git_with_stdout_limit(path, args, BYTE_LIMIT)?;
    if !truncated {
        ensure_success("review paths for the selected stash", &output)?;
    }
    *incomplete |= truncated;
    Ok(output.stdout)
}

fn intersects(saved: &BTreeSet<String>, name: &str) -> bool {
    if saved.contains(name)
        || name
            .match_indices('/')
            .any(|(i, _)| saved.contains(&name[..i]))
    {
        return true;
    }
    let descendant = format!("{name}/");
    saved
        .range(descendant.clone()..)
        .next()
        .is_some_and(|p| p.starts_with(&descendant))
}

pub fn review_stash_overlap(
    path: &Path,
    reference: &str,
    expected_oid: &str,
) -> Result<StashOverlapReview, AppError> {
    without_lazy_fetch(|| review_local(path, reference, expected_oid))
}

fn review_local(
    path: &Path,
    reference: &str,
    expected_oid: &str,
) -> Result<StashOverlapReview, AppError> {
    validate_selected_stash(path, reference, expected_oid)?;
    let oid = expected_oid.to_ascii_lowercase();
    let parents = stash_file_restore::stash_parents(path, &oid)?;
    let mut incomplete = false;
    let casing = run_git(path, &["config", "--type=bool", "--get", "core.ignorecase"])?;
    let fold = match (casing.status.code(), casing.stdout.trim_ascii()) {
        (Some(0), b"true") => true,
        (Some(0), b"false") => false,
        (Some(1), b"") => cfg!(any(windows, target_os = "macos")),
        _ => {
            incomplete = true;
            false
        }
    };
    let key = |name: &str| {
        if fold {
            name.to_ascii_lowercase()
        } else {
            name.to_owned()
        }
    };
    let mut saved = BTreeSet::new();
    let mut collect = |args: &[&str]| -> Result<(), AppError> {
        let bytes = listing(path, args, &mut incomplete)?;
        for record in records(&bytes) {
            let Ok(name) = std::str::from_utf8(record) else {
                incomplete = true;
                continue;
            };
            incomplete |= fold && !name.is_ascii();
            let name = key(name);
            if saved.len() >= PATH_LIMIT && !saved.contains(&name) {
                incomplete = true;
                break;
            }
            saved.insert(name);
        }
        Ok(())
    };
    // Index-only changes can disappear from the saved working tree. Include
    // both deltas and the optional third parent's separate untracked tree.
    for tree in [&oid, &parents[1]] {
        collect(&[
            "diff-tree",
            "-r",
            "--no-commit-id",
            "--name-only",
            "-z",
            "--no-renames",
            "--no-ext-diff",
            "--no-textconv",
            "--ignore-submodules=none",
            &parents[0],
            tree,
            "--",
        ])?;
    }
    if let Some(tree) = parents.get(2) {
        collect(&["ls-tree", "-r", "-z", "--name-only", tree, "--"])?;
    }
    let bytes = listing(
        path,
        &[
            "-c",
            "core.fsmonitor=false",
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=all",
            "--ignore-submodules=none",
        ],
        &mut incomplete,
    )?;
    let mut groups = [Vec::new(), Vec::new(), Vec::new()];
    for (n, record) in records(&bytes).enumerate() {
        if n >= PATH_LIMIT {
            incomplete = true;
            break;
        }
        let Some((code, raw)) = record.split_at_checked(3) else {
            incomplete = true;
            continue;
        };
        if porcelain_status_conflicted(&code[..2]) {
            incomplete = true;
            continue;
        }
        let Ok(name) = std::str::from_utf8(raw) else {
            incomplete = true;
            continue;
        };
        // Git may summarize an embedded repository as a single directory.
        incomplete |= name.ends_with('/') || (fold && !name.is_ascii());
        if !intersects(&saved, &key(name.trim_end_matches('/'))) {
            continue;
        }
        let untracked = code == b"?? ";
        for (group, relevant) in groups.iter_mut().zip([
            !untracked && code[0] != b' ',
            !untracked && code[1] != b' ',
            untracked,
        ]) {
            if relevant {
                if group.len() < ROW_LIMIT {
                    group.push(name.to_owned());
                } else {
                    incomplete = true;
                }
            }
        }
    }
    validate_selected_stash(path, reference, &oid)?;
    let [staged_paths, unstaged_paths, untracked_paths] = groups;
    Ok(StashOverlapReview {
        stash_oid: oid,
        staged_paths,
        unstaged_paths,
        untracked_paths,
        incomplete,
    })
}
