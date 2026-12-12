use super::*;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let mut bytes = [0; 12];
        getrandom::fill(&mut bytes).unwrap();
        let name: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        let root = std::env::temp_dir().join(format!("khronos-issue-branch-{name}"));
        fs::create_dir(&root).unwrap();
        let f = Self(root);
        f.git(&["init", "--initial-branch=main"]);
        f.git(&["config", "user.name", "Owned issue fixture"]);
        f.git(&["config", "user.email", "issue@example.test"]);
        f.git(&["config", "commit.gpgsign", "false"]);
        f.git(&["config", "core.hooksPath", "/dev/null"]);
        fs::write(f.0.join("file"), b"owned\n").unwrap();
        f.git(&["add", "--", "file"]);
        f.git(&["commit", "-qm", "Base"]);
        f.git(&["branch", "release/topic"]);
        f.git(&["commit", "-qm", "New checkout tip", "--allow-empty"]);
        f.git(&[
            "remote",
            "add",
            "origin",
            "https://github.com/owned/project.git",
        ]);
        fs::write(f.0.join("file"), b"retained working bytes\n").unwrap();
        f
    }
    fn git(&self, args: &[&str]) -> String {
        let output = run_git(&self.0, args).unwrap();
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap().trim().into()
    }
    fn review(&self, detached: bool) -> (String, IssueBranchReview) {
        let review = IssueBranchReview {
            remote: "origin".into(),
            repository: "owned/project".into(),
            issue_number: 19,
            checkout_branch: (!detached).then(|| "main".into()),
            checkout_oid: self.git(&["rev-parse", "HEAD"]),
            base_branch: "release/topic".into(),
        };
        (self.git(&["rev-parse", "release/topic"]), review)
    }
    fn state(&self) -> (String, Vec<u8>, Vec<u8>, Vec<u8>) {
        (
            self.git(&["rev-parse", "HEAD"]),
            fs::read(self.0.join(".git/index")).unwrap(),
            fs::read(self.0.join(".git/config")).unwrap(),
            fs::read(self.0.join("file")).unwrap(),
        )
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).ok();
    }
}

#[test]
fn issue_branch_creates_only_local_ref_at_reviewed_non_checkout_base() {
    for detached in [false, true] {
        let f = Fixture::new();
        if detached {
            f.git(&["checkout", "--detach", "HEAD"]);
        }
        let (oid, review) = f.review(detached);
        let before = f.state();
        create_reviewed_issue_branch(&f.0, "issues/19-owned", &oid, &review).unwrap();
        assert_eq!(f.git(&["rev-parse", "refs/heads/issues/19-owned"]), oid);
        assert_eq!(f.state(), before);
        assert!(create_reviewed_issue_branch(&f.0, "issues/19-owned", &oid, &review).is_err());
    }
}

#[test]
fn issue_branch_refuses_changed_branch_base_or_remote() {
    for change in ["checkout", "base", "remote"] {
        let f = Fixture::new();
        let (oid, review) = f.review(false);
        match change {
            "checkout" => {
                f.git(&["switch", "-c", "same-head-different-branch"]);
            }
            "base" => {
                f.git(&["branch", "-f", "release/topic", "HEAD"]);
            }
            _ => {
                f.git(&[
                    "remote",
                    "set-url",
                    "origin",
                    "https://github.com/other/project.git",
                ]);
            }
        }
        assert_eq!(
            create_reviewed_issue_branch(&f.0, "issues/19-owned", &oid, &review)
                .unwrap_err()
                .kind,
            "issueBranchReviewChanged"
        );
        assert!(!f.git(&["branch", "--list"]).contains("issues/19-owned"));
    }
}
