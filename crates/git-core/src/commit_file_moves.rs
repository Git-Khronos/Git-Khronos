use crate::{CommitFile, parse_numstat};
use std::collections::HashMap;

#[derive(Default)]
struct MoveCandidates {
    removed: Option<usize>,
    added: Option<usize>,
    ambiguous: bool,
}

// Use the blob identities already in the raw tree diff, not filenames, line
// counts, or reads from the working tree. Git's similarity matches take priority.
pub(super) fn committed_files(raw: &[u8], numstat: &[u8], complete: bool) -> Vec<CommitFile> {
    let stats = parse_numstat(numstat);
    let mut records = raw
        .split_inclusive(|b| *b == 0)
        .map_while(|record| record.strip_suffix(b"\0"));
    let mut files = Vec::new();
    let mut candidates = HashMap::new();
    while let Some(header) = records.next() {
        let Some(header) = header.strip_prefix(b":") else {
            break;
        };
        let mut fields = header.split(|b| *b == b' ');
        let (Some(old_mode), Some(new_mode), Some(old_oid), Some(new_oid), Some(status)) = (
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
            fields.next(),
        ) else {
            break;
        };
        let Some(mut path) = records.next() else {
            break;
        };
        let previous_path = if matches!(status.first(), Some(b'R' | b'C')) {
            let Some(destination) = records.next() else {
                break;
            };
            let old = path;
            path = destination;
            Some(String::from_utf8_lossy(old).into_owned())
        } else {
            None
        };
        if complete && matches!(status, b"A" | b"D") {
            let (mode, oid) = if status == b"A" {
                (new_mode, new_oid)
            } else {
                (old_mode, old_oid)
            };
            let basename = path.rsplit(|b| *b == b'/').next().unwrap_or(path);
            let pair: &mut MoveCandidates = candidates.entry((mode, oid, basename)).or_default();
            let slot = if status == b"A" {
                &mut pair.added
            } else {
                &mut pair.removed
            };
            pair.ambiguous |= slot.replace(files.len()).is_some();
        }
        let path = String::from_utf8_lossy(path).into_owned();
        let (additions, deletions) = stats.get(&path).copied().unwrap_or_default();
        files.push(CommitFile {
            status: String::from_utf8_lossy(status).into_owned(),
            path,
            previous_path,
            additions,
            deletions,
        });
    }
    for pair in candidates.into_values() {
        if let (false, Some(old), Some(new)) = (pair.ambiguous, pair.removed, pair.added) {
            files[new].previous_path = Some(std::mem::take(&mut files[old].path));
            files[new].status = "R100".into();
            files[new].additions = Some(0);
            files[new].deletions = Some(0);
        }
    }
    files.retain(|file| !file.path.is_empty());
    files
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_moves_require_complete_unique_mode_and_blob_matches() {
        let removed = b":100644 000000 1234 0000 D\0old/b\tc\nf\0";
        let added = b":000000 100644 0000 1234 A\0new/b\tc\nf\0";
        let raw = [removed.as_slice(), added.as_slice()].concat();
        let files = committed_files(&raw, b"", true);
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].previous_path.as_deref(), Some("old/b\tc\nf"));
        assert_eq!(files[0].path, "new/b\tc\nf");
        assert_eq!(committed_files(&raw, b"", false).len(), 2);
        for extra in [
            b":100644 000000 1234 0000 D\0other/b\tc\nf\0".as_slice(),
            b":000000 100644 0000 1234 A\0another/b\tc\nf\0".as_slice(),
        ] {
            let files = committed_files(&[raw.as_slice(), extra].concat(), b"", true);
            assert_eq!(files.len(), 3);
            assert!(files.iter().all(|f| f.previous_path.is_none()));
        }
        let executable = b":000000 100755 0000 1234 A\0new/b\tc\nf\0";
        assert_eq!(
            committed_files(
                &[removed.as_slice(), executable.as_slice()].concat(),
                b"",
                true
            )
            .len(),
            2
        );
    }
}
