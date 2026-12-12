#[cfg(all(test, target_os = "linux"))]
mod ordinary_commit_cancellation {
    use super::*;
    use std::{os::unix::fs::PermissionsExt, time::Instant};

    fn cancel_held_hook(hook: &str) -> (TestRepository, String, String, AppError) {
        let repo = TestRepository::new();
        repo.write("cancel.txt", "original\n");
        repo.git(&["add", "--", "cancel.txt"]);
        repo.git(&["commit", "-m", "original"]);
        repo.write("cancel.txt", "staged\n");
        repo.git(&["add", "--", "cancel.txt"]);
        let previous = repo.git_output(&["rev-parse", "HEAD"]);
        let tree = repo.git_output(&["write-tree"]);

        let hooks = repo.path.join(".git/hooks");
        fs::create_dir_all(&hooks).unwrap();
        let script = hooks.join(hook);
        fs::write(
            &script,
            "#!/bin/sh\nprintf '%s' held > .git/commit-cancel-hook-held\nsleep 30\n",
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        let token = CancellationToken::default();
        let marker = repo.path.join(".git/commit-cancel-hook-held");
        let root = repo.path.clone();
        let request = token.clone();
        let (sender, receiver) = std::sync::mpsc::channel();
        let worker = thread::spawn(move || {
            let result = commit_with_cancellation(
                &root,
                "reviewed draft",
                false,
                Some(false),
                &CommitPolicy::default(),
                &request,
            );
            sender.send(result).unwrap();
        });
        let until = Instant::now() + Duration::from_secs(8);
        while !marker.is_file() && Instant::now() < until {
            thread::sleep(Duration::from_millis(10));
        }
        let held = marker.is_file();
        token.cancel();
        let error = receiver
            .recv_timeout(Duration::from_secs(8))
            .expect("owned commit did not settle")
            .unwrap_err();
        worker.join().unwrap();
        assert!(held, "owned hook did not run: {error:?}");
        (repo, previous, tree, error)
    }

    #[test]
    fn commit_cancellation_stops_pre_commit_without_changing_head_or_index() {
        let (repo, previous, tree, error) = cancel_held_hook("pre-commit");
        assert_eq!(error.kind, "operationCancelled");
        assert_eq!(repo.git_output(&["rev-parse", "HEAD"]), previous);
        assert_eq!(repo.git_output(&["write-tree"]), tree);
        assert!(!repo.path.join(".git/index.lock").exists());
    }

    #[test]
    fn commit_cancellation_after_publication_never_reports_a_safe_retry() {
        let (repo, previous, tree, error) = cancel_held_hook("post-commit");
        assert_eq!(error.kind, "commitCancellationUncertain");
        assert_ne!(repo.git_output(&["rev-parse", "HEAD"]), previous);
        assert_eq!(repo.git_output(&["rev-parse", "HEAD^"]), previous);
        assert_eq!(repo.git_output(&["rev-parse", "HEAD^{tree}"]), tree);
    }
}
