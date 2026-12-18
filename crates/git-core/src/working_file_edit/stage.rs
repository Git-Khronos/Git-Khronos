//! Staging transaction for an exact editor revision on Linux.
use super::*;

const LIMIT: u64 = 128 * 1024 * 1024;

fn index_entry(
    root: &Path,
    path: &str,
    alternate: Option<&Path>,
    token: &CancellationToken,
) -> Result<Vec<u8>, AppError> {
    let args = [
        "--literal-pathspecs",
        "ls-files",
        "--stage",
        "-z",
        "--",
        path,
    ];
    git_cancellation::with(Some(token), || match alternate {
        Some(index) => {
            let path = index
                .to_str()
                .ok_or_else(|| refused("The private index path is not valid UTF-8."))?;
            let result = run_git_with_environment(root, &args, &[("GIT_INDEX_FILE", path)])?;
            ensure_success("inspect the prepared index entry", &result)?;
            Ok(result.stdout)
        }
        None => file_content::metadata_git(root, &args),
    })
}

pub(super) fn capture_entry(
    root: &Path,
    path: &str,
    token: &CancellationToken,
) -> Result<Vec<u8>, AppError> {
    index_entry(root, path, None, token)
}

pub(super) fn verify_index_review(
    edit: &WorkingFileEdit,
    token: &CancellationToken,
) -> Result<(), AppError> {
    if capture_entry(&edit.root, &edit.file, token)? != edit.expected_index_entry {
        return Err(AppError::new(
            "workingFileStageReviewChanged",
            "The selected file's index entry changed. No staging was published.",
            Some("Retain any unsaved draft and reload the editor before staging again."),
        ));
    }
    Ok(())
}

pub(super) fn stage(
    edit: &WorkingFileEdit,
    token: &CancellationToken,
) -> Result<WorkingFileEdit, AppError> {
    use std::io::{Read, Write};
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};

    struct Scratch(PathBuf);
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_file(self.0.join("index.lock"));
            let _ = fs::remove_file(self.0.join("index"));
            let _ = fs::remove_dir(&self.0);
        }
    }

    fn bounded_copy(source: &fs::File, destination: &mut fs::File) -> std::io::Result<()> {
        if !source.metadata()?.is_file() {
            return Err(std::io::Error::other("The index is not a regular file."));
        }
        if std::io::copy(&mut source.take(LIMIT + 1), destination)? > LIMIT {
            return Err(std::io::Error::other("The index exceeds 128 MiB."));
        }
        Ok(())
    }

    let stage_io =
        |error: std::io::Error| refused(&format!("Could not prepare the staged file: {error}"));
    edit.verify_current(token)?;
    let index = edit.context.git_directory.join("index");
    let mut lock = gix::lock::File::acquire_to_update_resource(
        &index,
        gix::lock::acquire::Fail::Immediately,
        None,
        Default::default(),
    )
    .map_err(|_| {
        refused(
            "Cannot acquire the Git index lock. Wait for the other Git operation and review again.",
        )
    })?;
    verify_index_review(edit, token)?;

    let mut nonce = [0; 16];
    getrandom::fill(&mut nonce)
        .map_err(|_| refused("Could not allocate private index storage."))?;
    let directory = edit.context.git_directory.join(format!(
        "git-khronos-editor-{:032x}",
        u128::from_le_bytes(nonce)
    ));
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&directory)
        .map_err(stage_io)?;
    let scratch = Scratch(directory);
    let temporary_index = scratch.0.join("index");
    let nofollow =
        rustix::fs::OFlags::NOFOLLOW.bits() as i32 | rustix::fs::OFlags::NONBLOCK.bits() as i32;
    let mode = match fs::OpenOptions::new()
        .read(true)
        .custom_flags(nofollow)
        .open(&index)
    {
        Ok(source) => {
            let mode = source.metadata().map_err(stage_io)?.permissions().mode() & 0o777;
            let mut destination = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&temporary_index)
                .map_err(stage_io)?;
            bounded_copy(&source, &mut destination).map_err(stage_io)?;
            mode
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => 0o600,
        Err(error) => return Err(stage_io(error)),
    };
    let scratch_path = temporary_index
        .to_str()
        .ok_or_else(|| refused("The private index path is not valid UTF-8."))?;
    git_cancellation::with(Some(token), || {
        let output = run_git_with_environment(
            &edit.root,
            &[
                "-c",
                "core.splitIndex=false",
                "-c",
                "core.fsmonitor=false",
                "--literal-pathspecs",
                "add",
                "--",
                &edit.file,
            ],
            &[("GIT_INDEX_FILE", scratch_path)],
        )?;
        // Use the existing sparse-path/ordinary Git error mapping.
        ensure_stage_path_success(&edit.file, &output)
    })?;

    let prepared_entry = index_entry(&edit.root, &edit.file, Some(&temporary_index), token)?;
    let prepared = fs::OpenOptions::new()
        .read(true)
        .custom_flags(nofollow)
        .open(&temporary_index)
        .map_err(stage_io)?;
    lock.with_mut(|destination| {
        destination.set_permissions(fs::Permissions::from_mode(mode))?;
        bounded_copy(&prepared, destination)?;
        destination.flush()?;
        destination.sync_all()
    })
    .map_err(stage_io)?;

    edit.verify_current(token)?;
    verify_index_review(edit, token)?;
    check_cancel(token)?;
    lock.commit().map_err(|error| {
        AppError::new(
            "workingFileStageUnconfirmed",
            format!("Could not confirm index publication: {error}"),
            Some("Inspect the index before staging again."),
        )
    })?;
    let mut next = edit.clone();
    next.expected_index_entry = prepared_entry;
    Ok(next)
}
