#[test]
fn stash_overlap_groups_local_paths_and_keeps_index_only_and_untracked_stash_entries() {
    let repo = TestRepository::new();
    for file in ["f", "same", "other"] {
        repo.write(file, "base");
    }
    repo.git(&["add", "."]);
    repo.git(&["commit", "-m", "base"]);
    repo.write("f", "saved index");
    repo.git(&["add", "f"]);
    repo.write("f", "base");
    repo.write("same", "stash");
    repo.write("dir", "saved untracked");
    repo.git(&["stash", "push", "-u"]);
    let oid = reference_tip(&repo.path, "stash@{0}").unwrap();
    let clean = review_stash_overlap(&repo.path, "stash@{0}", &oid).unwrap();
    assert!(
        !clean.incomplete
            && clean.staged_paths.is_empty()
            && clean.unstaged_paths.is_empty()
            && clean.untracked_paths.is_empty()
    );
    repo.write("f", "index");
    repo.write("same", "index");
    repo.git(&["add", "."]);
    repo.write("same", "local");
    repo.write("other", "unrelated");
    fs::create_dir(repo.path.join("dir")).unwrap();
    repo.write("dir/new", "local untracked");
    let index = fs::read(repo.path.join(".git/index")).unwrap();
    let result = review_stash_overlap(&repo.path, "stash@{0}", &oid).unwrap();
    assert_eq!(result.staged_paths, ["f", "same"]);
    assert_eq!(result.unstaged_paths, ["same"]);
    assert_eq!(result.untracked_paths, ["dir/new"]);
    assert!(!result.incomplete);
    assert_eq!(fs::read(repo.path.join(".git/index")).unwrap(), index);
    repo.git(&["stash", "push", "-u"]);
    assert_eq!(
        review_stash_overlap(&repo.path, "stash@{0}", &oid)
            .unwrap_err()
            .kind,
        "staleStash"
    );
}

#[test]
fn stash_overlap_reports_bounded_results_without_a_clean_claim() {
    let repo = TestRepository::new();
    repo.write("tracked", "base");
    repo.git(&["add", "."]);
    repo.git(&["commit", "-m", "base"]);
    repo.write("dir", "saved untracked");
    repo.git(&["stash", "push", "-u"]);
    let oid = reference_tip(&repo.path, "stash@{0}").unwrap();
    fs::create_dir(repo.path.join("dir")).unwrap();
    for i in 0..140 {
        repo.write(&format!("dir/{i}"), "local");
    }
    let result = review_stash_overlap(&repo.path, "stash@{0}", &oid).unwrap();
    assert_eq!(result.untracked_paths.len(), 128);
    assert!(result.incomplete);
}

#[test]
fn stash_overlap_does_not_label_unmerged_entries_as_ordinary_changes() {
    let repo = TestRepository::new();
    repo.write("f", "base");
    repo.git(&["add", "."]);
    repo.git(&["commit", "-m", "base"]);
    repo.write("f", "saved");
    repo.git(&["stash", "push"]);
    let oid = reference_tip(&repo.path, "stash@{0}").unwrap();
    repo.git(&["checkout", "-b", "side"]);
    repo.write("f", "side");
    repo.git(&["commit", "-am", "side"]);
    repo.git(&["checkout", "main"]);
    repo.write("f", "main");
    repo.git(&["commit", "-am", "main"]);
    assert!(
        !run_git(&repo.path, &["merge", "side"])
            .unwrap()
            .status
            .success()
    );
    let result = review_stash_overlap(&repo.path, "stash@{0}", &oid).unwrap();
    assert!(
        result.incomplete && result.staged_paths.is_empty() && result.unstaged_paths.is_empty()
    );
}

#[test]
fn stash_overlap_observes_explicit_case_policy() {
    let repo = TestRepository::new();
    repo.write("base", "base");
    repo.git(&["add", "."]);
    repo.git(&["commit", "-m", "base"]);
    repo.write("SAVED", "saved");
    repo.git(&["stash", "push", "-u"]);
    let oid = reference_tip(&repo.path, "stash@{0}").unwrap();
    repo.write("saved", "different spelling");
    for (setting, expected) in [("false", false), ("true", true)] {
        repo.git(&["config", "core.ignorecase", setting]);
        let result = review_stash_overlap(&repo.path, "stash@{0}", &oid).unwrap();
        assert_eq!(!result.untracked_paths.is_empty(), expected);
        assert!(!result.incomplete);
    }
}
