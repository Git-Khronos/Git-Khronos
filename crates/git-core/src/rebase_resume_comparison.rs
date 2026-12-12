//! Optional evidence for a reviewed rebase, owned by Git's live sequencer.
use super::*;

const FILE_NAME: &str = "git-khronos-comparison.json";
const RECORD_LIMIT: u64 = 4096;

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Review {
    version: u8,
    source_ref: String,
    previous_base: String,
    previous_tip: String,
    onto: String,
}

impl Review {
    pub(super) fn record(
        directory: &Path,
        source_ref: &str,
        plan: &InteractiveRebasePlan,
        onto: &str,
    ) {
        if plan.base.is_empty()
            || !(1..=mail_patch::MAX_COMPARED_COMMITS).contains(&plan.commits.len())
        {
            return;
        }
        let review = Self {
            version: 1,
            source_ref: source_ref.into(),
            previous_base: plan.base.clone(),
            previous_tip: plan.tips.source_oid.clone(),
            onto: onto.into(),
        };
        // This is optional provenance: losing it must not change the result
        // of a Git operation that has already started or completed.
        let _ =
            git_cancellation::inspect_within(Duration::from_secs(2), || -> Result<(), AppError> {
                if review.owns(directory) {
                    let bytes = serde_json::to_vec(&review).map_err(|_| unavailable())?;
                    if bytes.len() as u64 <= RECORD_LIMIT {
                        create_receipt(directory, &bytes).map_err(|_| unavailable())?;
                    }
                }
                Ok(())
            });
    }

    pub(super) fn read(path: &Path) -> Option<Self> {
        git_cancellation::inspect_within(
            Duration::from_secs(2),
            || -> Result<Option<Self>, AppError> {
                let directory = active_directory(path)?;
                let Some(bytes) = operation_storage::read_bounded(
                    &directory,
                    FILE_NAME,
                    RECORD_LIMIT,
                    unavailable,
                )?
                else {
                    return Ok(None);
                };
                let review: Self = serde_json::from_slice(&bytes).map_err(|_| unavailable())?;
                Ok(review.owns(&directory).then_some(review))
            },
        )
        .ok()
        .flatten()
    }

    fn owns(&self, directory: &Path) -> bool {
        let matches = |name, expected: &str| {
            operation_storage::read_bounded(directory, name, RECORD_LIMIT, unavailable)
                .ok()
                .flatten()
                .is_some_and(|bytes| {
                    bytes.strip_suffix(b"\n").unwrap_or(&bytes) == expected.as_bytes()
                })
        };
        self.version == 1
            && self.source_ref.starts_with("refs/heads/")
            && validate_commit_oid(&self.previous_base).is_ok()
            && validate_commit_oid(&self.previous_tip).is_ok()
            && validate_commit_oid(&self.onto).is_ok()
            && matches("head-name", &self.source_ref)
            && matches("orig-head", &self.previous_tip)
            && matches("onto", &self.onto)
    }

    pub(super) fn completed(self, path: &Path) -> Option<(String, RebaseComparison)> {
        git_cancellation::inspect_within(Duration::from_secs(2), || {
            without_lazy_fetch(|| -> Result<Option<(String, RebaseComparison)>, AppError> {
                if rebase_in_progress(path)? {
                    return Ok(None);
                }
                let branch = run_git(path, &["symbolic-ref", "--quiet", "HEAD"])?;
                if !branch.status.success()
                    || branch.stdout.strip_suffix(b"\n") != Some(self.source_ref.as_bytes())
                {
                    return Ok(None);
                }
                let head = run_git(
                    path,
                    &[
                        "--no-replace-objects",
                        "rev-parse",
                        "--verify",
                        "HEAD^{commit}",
                    ],
                )?;
                ensure_success("read the completed rebase revision", &head)?;
                let current_tip = String::from_utf8_lossy(&head.stdout).trim().to_owned();
                validate_commit_oid(&current_tip)?;
                if current_tip == self.previous_tip {
                    return Ok(None);
                }
                let Some(branch) = self.source_ref.strip_prefix("refs/heads/") else {
                    return Ok(None);
                };
                exchange_files::require_local_exchange_objects(path)?;
                mail_patch::linear_range(path, &self.previous_base, &self.previous_tip)?;
                mail_patch::linear_range(path, &self.onto, &current_tip)?;
                Ok(Some((
                    branch.to_owned(),
                    RebaseComparison {
                        previous_base: self.previous_base,
                        previous_tip: self.previous_tip,
                        current_base: self.onto,
                        current_tip,
                    },
                )))
            })
        })
        .ok()
        .flatten()
    }
}

fn unavailable() -> AppError {
    AppError::new(
        "rebaseComparisonUnavailable",
        "No live reviewed rebase comparison is available.",
        None,
    )
}

fn active_directory(path: &Path) -> Result<PathBuf, AppError> {
    operation_storage::git_entry(path, "rebase-merge")
}

// Put the receipt in Git's temporary sequencer directory, not beside it:
// external completion/abort removes it too. Never replace an existing entry.
fn create_receipt(directory: &Path, bytes: &[u8]) -> std::io::Result<()> {
    #[cfg(unix)]
    let mut file = {
        use rustix::fs::{Mode, OFlags, open, openat};
        let directory = open(
            directory,
            OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::empty(),
        )?;
        let file = openat(
            directory,
            FILE_NAME,
            OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC,
            Mode::RUSR | Mode::WUSR,
        )?;
        fs::File::from(file)
    };
    #[cfg(not(unix))]
    let mut file = {
        let metadata = fs::symlink_metadata(directory)?;
        if !metadata.is_dir() || metadata.is_symlink() {
            return Err(std::io::Error::other("Invalid rebase metadata directory"));
        }
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(directory.join(FILE_NAME))?
    };
    file.write_all(bytes)
}
