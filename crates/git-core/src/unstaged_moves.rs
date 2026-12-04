//! Presentation-only pairing of unstaged deletions with ordinary untracked files.
//! Keep raw porcelain available to callers that need Git's index semantics.
use super::*;
use std::collections::{HashMap, HashSet};

const MAX_CANDIDATES: usize = 128;
const MAX_LIST_BYTES: usize = 128 * 1024;
const MAX_HASH_BYTES: u64 = 16 * 1024 * 1024;

fn names<'a>(paths: impl Iterator<Item = &'a str>) -> HashMap<&'a str, Option<&'a str>> {
    let mut names = HashMap::new();
    for path in paths {
        names
            .entry(path.rsplit('/').next().unwrap_or(path))
            .and_modify(|name| *name = None)
            .or_insert(Some(path));
    }
    names
}

fn records(path: &Path, args: &[&str]) -> Option<Vec<String>> {
    let (output, truncated) = run_git_with_stdout_limit(path, args, MAX_LIST_BYTES).ok()?;
    if truncated || !output.status.success() || !output.stdout.ends_with(b"\0") {
        return None;
    }
    Some(
        std::str::from_utf8(&output.stdout)
            .ok()?
            .split_terminator('\0')
            .map(str::to_owned)
            .collect(),
    )
}

pub(super) fn group(path: &Path, status: &mut RepositoryStatus, limit: usize) {
    if status.entries_truncated || status.untracked == 0 || status.unstaged == 0 {
        return;
    }
    let entries = &status.entries;
    let deleted = names(
        entries
            .iter()
            .filter(|e| e.index_status == " " && e.worktree_status == "D")
            .map(|e| e.path.as_str()),
    );
    if deleted.is_empty()
        || deleted.len() > MAX_CANDIDATES
        || entries.iter().any(|e| e.path.contains('\u{fffd}'))
    {
        return;
    }
    let untracked = || {
        entries
            .iter()
            .filter(|e| e.index_status == "?" && e.worktree_status == "?")
            .map(|e| e.path.as_str())
    };
    let dirs: HashSet<_> = untracked().filter(|p| p.ends_with('/')).collect();
    if dirs.len() > MAX_CANDIDATES {
        return;
    }
    let mut children = Vec::new();
    if !dirs.is_empty() {
        let mut args = vec![
            "--literal-pathspecs",
            "ls-files",
            "-z",
            "--others",
            "--exclude-standard",
            "--",
        ];
        args.extend(dirs.iter().copied());
        let Some(paths) = records(path, &args) else {
            return;
        };
        children = paths;
    }
    let Some(mut moves) = exact_moves(
        path,
        deleted,
        untracked()
            .chain(children.iter().map(String::as_str))
            .filter(|p| !p.ends_with('/')),
    ) else {
        return;
    };
    // Expand only directories that actually contained a move. Keep siblings
    // from those directories, and leave all other directory summaries alone.
    let owner = |p: &str| {
        p.match_indices('/')
            .find_map(|(i, _)| dirs.get(&p[..=i]).copied())
    };
    let expanded: HashSet<_> = moves.keys().filter_map(|p| owner(p)).collect();
    let extra: Vec<_> = children
        .iter()
        .filter(|p| owner(p).is_some_and(|dir| expanded.contains(dir)))
        .collect();
    if status.entry_count + extra.len() - expanded.len() - moves.len() > limit {
        return;
    }
    let removed: HashSet<_> = moves
        .values()
        .map(String::as_str)
        .chain(expanded)
        .map(str::to_owned)
        .collect();
    status.entries.retain(|e| !removed.contains(&e.path));
    status
        .entries
        .extend(extra.into_iter().map(|path| WorkingTreeEntry {
            path: path.clone(),
            index_status: "?".into(),
            worktree_status: "?".into(),
            previous_path: None,
            conflicted: false,
        }));
    for entry in &mut status.entries {
        if let Some(old) = moves.remove(&entry.path) {
            entry.previous_path = Some(old);
            entry.index_status = " ".into();
            entry.worktree_status = "R".into();
        }
    }
    status.untracked = status
        .entries
        .iter()
        .filter(|e| e.index_status == "?")
        .count();
    status.entry_count = status.entries.len();
}

pub(super) fn unchanged_recap_paths(path: &Path, raw: &[u8]) -> HashSet<String> {
    let paths = |code: &'static [u8]| {
        porcelain_status_records(raw).filter_map(move |(r, _)| r.strip_prefix(code))
    };
    if paths(b" D ").next().is_none()
        || paths(b"?? ").next().is_none()
        || std::str::from_utf8(raw).is_err()
    {
        return HashSet::new();
    }
    let strings = |code| paths(code).filter_map(|p| std::str::from_utf8(p).ok());
    exact_moves(path, names(strings(b" D ")), strings(b"?? "))
        .into_iter()
        .flatten()
        .flat_map(|(new, old)| [new, old])
        .collect()
}

fn exact_moves<'a>(
    path: &Path,
    deleted: HashMap<&str, Option<&str>>,
    destinations: impl Iterator<Item = &'a str>,
) -> Option<HashMap<String, String>> {
    if deleted.is_empty() || deleted.len() > MAX_CANDIDATES {
        return None;
    }
    let destinations = names(destinations);
    let pairs: HashMap<_, _> = deleted
        .into_iter()
        .filter_map(|(name, old)| Some((old?, (*destinations.get(name)?)?)))
        .collect();
    if pairs.is_empty() {
        return None;
    }
    let mut args = vec!["--literal-pathspecs", "ls-files", "-z", "--stage", "--"];
    args.extend(pairs.keys().copied());
    let index = records(path, &args)?;
    let root = file_content::worktree_root(path).ok()?;
    let cancellation = git_cancellation::current().unwrap_or_default();
    let mut moves = HashMap::new();
    let mut budget = MAX_HASH_BYTES;
    for record in &index {
        git_cancellation::inspection_checkpoint().ok()?;
        let (header, old) = record.split_once('\t')?;
        let &new = pairs.get(old)?;
        let mut fields = header.split(' ');
        let (Some(mode @ ("100644" | "100755")), Some(hex), Some("0")) =
            (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let Ok(oid) = gix::ObjectId::from_hex(hex.as_bytes()) else {
            continue;
        };
        let Ok(stat) = fs::symlink_metadata(path.join(new)) else {
            continue;
        };
        if !stat.is_file() || stat.len() > MAX_FILE_CONTENT_BYTES as u64 {
            continue;
        }
        #[cfg(unix)]
        if (std::os::unix::fs::PermissionsExt::mode(&stat.permissions()) & 0o100 != 0)
            != (mode == "100755")
        {
            continue;
        }
        #[cfg(not(unix))]
        if mode != "100644" {
            continue;
        }
        budget = budget.checked_sub(stat.len())?;
        let Ok(content) = file_content::read_working_at_root(&root, new, &cancellation) else {
            continue;
        };
        if content.kind == FileContentKind::Regular
            && let Some(bytes) = content.bytes
            && bytes.len() as u64 == stat.len()
            && gix::objs::compute_hash(oid.kind(), gix::objs::Kind::Blob, &bytes).ok() == Some(oid)
        {
            moves.insert(new.to_owned(), old.to_owned());
        }
    }
    (!moves.is_empty()).then_some(moves)
}
