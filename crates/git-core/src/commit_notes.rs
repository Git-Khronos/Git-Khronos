//! Local commit annotations. Build new objects without touching the worktree or
//! index, then publish a single compare-and-swap on the reviewed notes ref.
use super::*;
use gix::objs::tree::EntryKind;
const NOTES: &str = "refs/notes/commits";
const MAX_NOTE: usize = 32 * 1024;
#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitNoteReview {
    pub oid: String,
    pub notes_tip: Option<String>,
    pub text: Option<String>,
}
fn refused(message: impl std::fmt::Display) -> AppError {
    AppError::new(
        "commitNoteRefused",
        message.to_string(),
        Some("Reopen the note to review its current contents."),
    )
}

struct NoteLocation {
    tree: gix::ObjectId,
    relative: String,
    tip: Option<gix::ObjectId>,
    blob: Option<gix::ObjectId>,
}
fn location(repo: &gix::Repository, oid: &str) -> Result<NoteLocation, AppError> {
    validate_commit_oid(oid)?;
    let commit = gix::ObjectId::from_hex(oid.as_bytes()).map_err(refused)?;
    if repo.find_header(commit).map_err(refused)?.kind() != gix::objs::Kind::Commit {
        return Err(refused("Select a commit, not another type of Git object."));
    }
    let tip = repo
        .try_find_reference(NOTES)
        .map_err(refused)?
        .map(|r| {
            r.try_id()
                .map(|id| id.detach())
                .ok_or_else(|| refused("Symbolic notes references cannot be edited."))
        })
        .transpose()?;
    let mut tree = match tip {
        Some(id) => repo
            .find_commit(id)
            .map_err(refused)?
            .tree()
            .map_err(refused)?,
        None => repo.empty_tree(),
    };
    let root = tree.id().detach();
    let hex = commit.to_string();
    let mut rest = hex.as_str();
    let mut prefix = String::new();
    loop {
        if let Some(entry) = tree.find_entry(rest) {
            if entry.mode().kind() != EntryKind::Blob {
                return Err(refused("The note is not an ordinary blob."));
            }
            return Ok(NoteLocation {
                tree: root,
                relative: prefix + rest,
                tip,
                blob: Some(entry.object_id()),
            });
        }
        let next = if rest.len() > 2 {
            tree.find_entry(&rest[..2])
                .filter(|e| e.mode().kind() == EntryKind::Tree)
                .map(|e| e.object_id())
        } else {
            None
        };
        let Some(next) = next else {
            return Ok(NoteLocation {
                tree: root,
                relative: prefix + rest,
                tip,
                blob: None,
            });
        };
        prefix.push_str(&rest[..2]);
        prefix.push('/');
        rest = &rest[2..];
        tree = repo.find_tree(next).map_err(refused)?;
    }
}
fn read(
    repo: &gix::Repository,
    oid: &str,
    loc: &NoteLocation,
) -> Result<CommitNoteReview, AppError> {
    let text = if let Some(id) = loc.blob {
        if repo.find_header(id).map_err(refused)?.size() > MAX_NOTE as u64 {
            return Err(refused("Note exceeds the 32 KiB editor limit."));
        }
        let blob = repo.find_blob(id).map_err(refused)?;
        let text =
            std::str::from_utf8(&blob.data).map_err(|_| refused("Not a UTF-8 text note."))?;
        if text.contains('\0') {
            return Err(refused("Binary notes cannot be edited here."));
        }
        Some(text.to_string())
    } else {
        None
    };
    Ok(CommitNoteReview {
        oid: oid.into(),
        notes_tip: loc.tip.map(|id| id.to_string()),
        text,
    })
}
pub fn review(path: &Path, oid: &str) -> Result<CommitNoteReview, AppError> {
    let repo = gix::open(path).map_err(refused)?;
    read(&repo, oid, &location(&repo, oid)?)
}
pub fn save(path: &Path, expected: &CommitNoteReview, text: Option<&str>) -> Result<(), AppError> {
    let repo = gix::open(path).map_err(refused)?;
    let loc = location(&repo, &expected.oid)?;
    if read(&repo, &expected.oid, &loc)? != *expected {
        return Err(refused("The note or notes reference changed since review."));
    }
    if expected.text.as_deref() == text {
        return Ok(());
    }
    let mut editor = repo.edit_tree(loc.tree).map_err(refused)?;
    if let Some(text) = text {
        if text.trim().is_empty() || text.len() > MAX_NOTE || text.contains('\0') {
            return Err(refused("Enter a nonempty UTF-8 note of at most 32 KiB."));
        }
        let id = repo.write_blob(text.as_bytes()).map_err(refused)?;
        editor
            .upsert(&loc.relative, EntryKind::Blob, id.detach())
            .map_err(refused)?;
    } else {
        editor.remove(&loc.relative).map_err(refused)?;
    }
    let tree = editor.write().map_err(refused)?.to_string();
    let parent = loc.tip.map(|id| id.to_string());
    let mut args = vec!["commit-tree", &tree];
    if let Some(parent) = parent.as_deref() {
        args.extend(["-p", parent]);
    }
    let out = run_git_with_input_output(path, &args, b"Update local commit note\n")?;
    ensure_success("create notes commit", &out)?;
    let id = gix::ObjectId::from_hex(out.stdout.trim_ascii()).map_err(refused)?;
    super::original_references::compare_direct(path, NOTES, loc.tip, Some(id), |e| {
        AppError::new(
            "commitNoteUnconfirmed",
            format!("Note update was not confirmed: {e}"),
            Some("Reopen the note before retrying."),
        )
    })
}
