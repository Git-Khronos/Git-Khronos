//! Project exact staged and unstaged text hunks without guessing context.
//! Callers provide native diffs and separately verified immutable snapshots.
#[derive(Clone, Debug)]
struct Edit {
    start: usize,
    end: usize,
    replacement: Vec<u8>,
    picked: bool,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum ProjectionError {
    InvalidDiff,
    StaleBytes,
    Overlap,
}

use ProjectionError::{InvalidDiff, Overlap, StaleBytes};

// Projection compares intervals across layers. Bound adversarially fragmented
// text even when the file and diff fit their separate byte budgets.
const EDIT_LIMIT: usize = 1024;

pub(crate) struct Projection {
    pub stash_index: Vec<u8>,
    pub stash_worktree: Vec<u8>,
    pub cleanup_index: Vec<u8>,
    pub cleanup_worktree: Vec<u8>,
}

fn hunk_range(spec: &str, sign: char) -> Result<(usize, usize), ProjectionError> {
    let range = spec.strip_prefix(sign).ok_or(InvalidDiff)?;
    let (start, count) = range.split_once(',').unwrap_or((range, "1"));
    let start: usize = start.parse().map_err(|_| InvalidDiff)?;
    let count: usize = count.parse().map_err(|_| InvalidDiff)?;
    let origin = if count == 0 {
        start
    } else {
        start.checked_sub(1).ok_or(InvalidDiff)?
    };
    Ok((origin, count))
}

fn offsets(source: &[u8]) -> Vec<usize> {
    let mut at = 0;
    let mut out = vec![0];
    for line in source.split_inclusive(|&byte| byte == b'\n') {
        at += line.len();
        out.push(at);
    }
    out
}

fn native_edits(source: &[u8], patch: &str, picks: &[usize]) -> Result<Vec<Edit>, ProjectionError> {
    let files = patch
        .lines()
        .filter(|line| line.starts_with("diff --git "))
        .count();
    if files != usize::from(!patch.is_empty())
        || patch.lines().any(|line| {
            [
                "old mode ",
                "new mode ",
                "new file mode ",
                "deleted file mode ",
                "similarity index ",
                "Binary files ",
                "GIT binary patch",
            ]
            .iter()
            .any(|prefix| line.starts_with(prefix))
        })
    {
        return Err(InvalidDiff);
    }
    if picks.windows(2).any(|p| p[0] >= p[1]) {
        return Err(InvalidDiff);
    }
    let offsets = offsets(source);
    let mut lines = patch
        .split_inclusive('\n')
        .skip_while(|line| !line.starts_with("@@ "))
        .peekable();
    let mut edits = Vec::new();
    let mut hunk = 0;
    let mut old_end = 0;
    let mut delta: isize = 0;
    while let Some(header) = lines.next() {
        let header = header.strip_prefix("@@ ").ok_or(InvalidDiff)?;
        let (ranges, _) = header.split_once(" @@").ok_or(InvalidDiff)?;
        let (old, new) = ranges.split_once(' ').ok_or(InvalidDiff)?;
        let (old_start, old_count) = hunk_range(old, '-')?;
        let (new_start, new_count) = hunk_range(new, '+')?;
        if old_start < old_end || old_start.checked_add_signed(delta) != Some(new_start) {
            return Err(InvalidDiff);
        }
        let old_stop = old_start.checked_add(old_count).ok_or(InvalidDiff)?;
        let new_stop = new_start.checked_add(new_count).ok_or(InvalidDiff)?;
        if offsets.get(old_stop).is_none() {
            return Err(StaleBytes);
        }
        let picked = picks.binary_search(&hunk).is_ok();
        let mut old_line = old_start;
        let mut new_line = new_start;
        let mut current: Option<Edit> = None;
        while lines.peek().is_some_and(|line| !line.starts_with("@@ ")) {
            let line = lines.next().ok_or(InvalidDiff)?.as_bytes();
            let (&kind, mut payload) = line.split_first().ok_or(InvalidDiff)?;
            if lines
                .peek()
                .is_some_and(|next| next.trim_end_matches('\n') == "\\ No newline at end of file")
            {
                lines.next();
                payload = payload.strip_suffix(b"\n").ok_or(InvalidDiff)?;
            }
            if matches!(kind, b' ' | b'-')
                && (old_line >= old_stop
                    || source[offsets[old_line]..offsets[old_line + 1]] != *payload)
            {
                return Err(StaleBytes);
            }
            match kind {
                b' ' => {
                    if let Some(run) = current.take() {
                        edits.push(run);
                        if edits.len() > EDIT_LIMIT {
                            return Err(InvalidDiff);
                        }
                    }
                    old_line += 1;
                    new_line += 1;
                }
                b'+' | b'-' => {
                    let edit = current.get_or_insert_with(|| Edit {
                        start: offsets[old_line],
                        end: offsets[old_line],
                        replacement: Vec::new(),
                        picked,
                    });
                    if kind == b'+' {
                        new_line += 1;
                        edit.replacement.extend_from_slice(payload);
                    } else {
                        old_line += 1;
                        edit.end = offsets[old_line];
                    }
                }
                _ => return Err(InvalidDiff),
            }
        }
        if let Some(run) = current {
            edits.push(run);
            if edits.len() > EDIT_LIMIT {
                return Err(InvalidDiff);
            }
        }
        if old_line != old_stop || new_line != new_stop {
            return Err(InvalidDiff);
        }
        old_end = old_stop;
        delta = isize::try_from(new_stop).map_err(|_| InvalidDiff)?
            - isize::try_from(old_stop).map_err(|_| InvalidDiff)?;
        hunk += 1;
    }
    if picks.last().is_some_and(|&index| index >= hunk) {
        return Err(InvalidDiff);
    }
    Ok(edits)
}

fn apply(source: &[u8], edits: impl IntoIterator<Item = Edit>) -> Result<Vec<u8>, ProjectionError> {
    let mut at = 0;
    let mut out = Vec::new();
    for edit in edits {
        if at > edit.start || edit.start > edit.end || edit.end > source.len() {
            return Err(InvalidDiff);
        }
        out.extend_from_slice(&source[at..edit.start]);
        out.extend_from_slice(&edit.replacement);
        at = edit.end;
    }
    out.extend_from_slice(&source[at..]);
    Ok(out)
}

fn len_delta(edit: &Edit) -> Result<isize, ProjectionError> {
    Ok(
        isize::try_from(edit.replacement.len()).map_err(|_| InvalidDiff)?
            - isize::try_from(edit.end - edit.start).map_err(|_| InvalidDiff)?,
    )
}

fn inverse(source: &[u8], edits: &[Edit]) -> Result<Vec<Edit>, ProjectionError> {
    let mut delta = 0isize;
    edits
        .iter()
        .map(|edit| {
            let start = edit.start.checked_add_signed(delta).ok_or(InvalidDiff)?;
            delta = delta.checked_add(len_delta(edit)?).ok_or(InvalidDiff)?;
            Ok(Edit {
                start,
                end: start
                    .checked_add(edit.replacement.len())
                    .ok_or(InvalidDiff)?,
                replacement: source[edit.start..edit.end].to_vec(),
                picked: edit.picked,
            })
        })
        .collect()
}

fn overlaps(a: &Edit, b: &Edit) -> bool {
    if a.start == a.end {
        return (b.start..=b.end).contains(&a.start);
    }
    if b.start == b.end {
        return (a.start..=a.end).contains(&b.start);
    }
    a.start < b.end && b.start < a.end
}

fn transpose(edit: &Edit, intervening: &[Edit]) -> Result<Edit, ProjectionError> {
    let mut delta = 0isize;
    for prior in intervening {
        if overlaps(edit, prior) {
            return Err(Overlap);
        }
        if prior.end <= edit.start {
            delta = delta.checked_add(len_delta(prior)?).ok_or(InvalidDiff)?;
        }
    }
    let mut result = edit.clone();
    result.start = result.start.checked_add_signed(delta).ok_or(InvalidDiff)?;
    result.end = result.end.checked_add_signed(delta).ok_or(InvalidDiff)?;
    Ok(result)
}

pub(crate) fn project(
    head: &[u8],
    index: &[u8],
    working: &[u8],
    staged_patch: &str,
    staged_picks: &[usize],
    work_patch: &str,
    work_picks: &[usize],
) -> Result<Projection, ProjectionError> {
    if staged_picks.is_empty() && work_picks.is_empty() {
        return Err(InvalidDiff);
    }
    let staged = native_edits(head, staged_patch, staged_picks)?;
    let unstaged = native_edits(index, work_patch, work_picks)?;
    if apply(head, staged.clone())? != index || apply(index, unstaged.clone())? != working {
        return Err(StaleBytes);
    }
    let staged_inverse = inverse(head, &staged)?;
    let kept_work: Vec<_> = unstaged.iter().filter(|e| !e.picked).cloned().collect();
    let mut stash_edits: Vec<_> = staged.iter().filter(|e| e.picked).cloned().collect();
    let stash_index = apply(head, stash_edits.clone())?;
    for edit in unstaged.iter().filter(|e| e.picked) {
        stash_edits.push(transpose(edit, &staged_inverse)?);
    }
    let mut cleanup_edits = Vec::new();
    for edit in staged_inverse.iter().filter(|edit| edit.picked) {
        transpose(edit, &unstaged)?;
        cleanup_edits.push(transpose(edit, &kept_work)?);
    }
    stash_edits.sort_unstable_by_key(|e| e.start);
    Ok(Projection {
        stash_index,
        stash_worktree: apply(head, stash_edits)?,
        cleanup_index: apply(head, staged.into_iter().filter(|e| !e.picked))?,
        cleanup_worktree: apply(&apply(index, kept_work)?, cleanup_edits)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    const HEAD: &[u8] = b"one\ntwo\nthree\nfour\nfive\nsix\n";
    const INDEX: &[u8] = b"one\ntwo\npicked\nfour\nfive\nsix\n";
    const STAGED: &str = "diff --git a/x b/x\n@@ -3 +3 @@\n-three\n+picked\n";
    const WORK: &str = "diff --git a/x b/x\n@@ -6 +6 @@\n-six\n+different\n";

    #[test]
    fn separate_hunks_same_file() {
        let p = project(
            HEAD,
            INDEX,
            b"one\ntwo\npicked\nfour\nfive\ndifferent\n",
            STAGED,
            &[0],
            WORK,
            &[0],
        )
        .expect("disjoint verified hunks");
        assert_eq!(p.stash_index, INDEX);
        assert_eq!(
            p.stash_worktree,
            b"one\ntwo\npicked\nfour\nfive\ndifferent\n"
        );
        assert_eq!(p.cleanup_index, HEAD);
        assert_eq!(p.cleanup_worktree, HEAD);
    }

    #[test]
    fn same_file_overlap_and_drift_refused() {
        let stale = project(HEAD, INDEX, INDEX, STAGED, &[0], WORK, &[0]);
        assert_eq!(stale.err(), Some(StaleBytes));
        let overlap = "diff --git a/x b/x\n@@ -3 +3 @@\n-picked\n+overlap\n";
        for work_picks in [&[0][..], &[]] {
            let r = project(
                HEAD,
                INDEX,
                b"one\ntwo\noverlap\nfour\nfive\nsix\n",
                STAGED,
                &[0],
                overlap,
                work_picks,
            );
            assert_eq!(r.err(), Some(Overlap));
        }
    }

    #[test]
    fn final_line_can_lack_newline_and_context_is_exact() {
        let work = "diff --git a/x b/x\n@@ -1,2 +1,2 @@\n keep\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n";
        let p = project(
            b"keep\nold",
            b"keep\nold",
            b"keep\nnew",
            "",
            &[],
            work,
            &[0],
        )
        .expect("exact EOF");
        assert_eq!(p.stash_worktree, b"keep\nnew");
        assert_eq!(p.cleanup_worktree, b"keep\nold");
        assert_eq!(
            project(
                b"drift\nold",
                b"drift\nold",
                b"drift\nnew",
                "",
                &[],
                work,
                &[0]
            )
            .err(),
            Some(StaleBytes)
        );
    }
}
