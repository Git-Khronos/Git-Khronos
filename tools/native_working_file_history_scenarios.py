"""Packaged read-only history and blame from a changed-file context menu."""
import json

from native_worktree_scenarios import checkout_footprint


def working_file_menu_reads_committed_rename(driver, fixtures, report):
    """History and Blame from Changes use the exact source still at HEAD."""
    from native_acceptance import open_ui

    repository = fixtures.repository("working-menu-history-rename", commits=1)
    original = "source [literal] β.txt"
    renamed = "renamed file.txt"
    (repository / original).write_text("owned committed source\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", original)
    fixtures.git(repository, "commit", "-qm", "Introduce owned source")
    fixtures.git(repository, "mv", "--", original, renamed)
    with (repository / renamed).open("a", encoding="utf-8") as stream:
        stream.write("owned unstaged line\n")
    before = checkout_footprint(fixtures, repository, (renamed,))
    repo_id = open_ui(driver, repository)
    row = f'.staged-section .file-name-button[aria-label="View staged changes in {renamed}"]'
    menu = '.file-context-menu[role="menu"]'
    for action, panel, expected in (
        ("View committed file history", "gk-file-history", "Introduce owned source"),
        ("Blame committed file", "gk-file-blame", "owned committed source"),
    ):
        driver.activate_visible_by_key('.wip-nav')
        driver.wait(f"return !!document.querySelector({row!r})")
        driver.script("document.querySelector(arguments[0]).focus()", row)
        driver.key('\ue03a', modifiers=('\ue008',))  # Shift+F10
        driver.activate_visible_by_key(menu + ' [role="menuitem"]', action)
        driver.wait(f"""const pane = document.querySelector({panel!r});
          return pane?.textContent.includes({json.dumps(original)})
            && pane.textContent.includes({json.dumps(expected)})
            && !pane.textContent.includes('owned unstaged line');""")
        driver.activate_visible_by_key('[aria-label="Back to changed files"]')
        driver.wait(f"return document.activeElement?.matches({row!r})")
        assert not (repository / original).exists()
        assert checkout_footprint(fixtures, repository, (renamed,)) == before
    report["scenarios"].append("native-working-file-menu-reads-the-committed-rename-source-without-changing-the-checkout")
    return repository, repo_id


def file_history_parent_versions(driver, fixtures, report):
    """Use keyboard input and independent Git trees for single/merge/deleted rows."""
    from native_acceptance import open_ui

    repository = fixtures.repository("file-history-exact-parent-versions", commits=1)
    source = "source [file] β.txt"
    left = "left [file] β.txt"
    right = "right [file] β.txt"
    merged = "resolved [file] β.txt"
    added = "only in merge.txt"
    stable = "unchanged owned text preserves rename similarity\n" * 24
    (repository / source).write_text(stable + "base content\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", source)
    fixtures.git(repository, "commit", "-qm", "Start parent version fixture")
    base = fixtures.git(repository, "rev-parse", "HEAD")
    fixtures.git(repository, "branch", "right-parent")
    fixtures.git(repository, "mv", "--", source, left)
    (repository / left).write_text(stable + "exact left content\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", left)
    fixtures.git(repository, "commit", "-qm", "Rename along left parent")
    left_oid = fixtures.git(repository, "rev-parse", "HEAD")

    fixtures.git(repository, "switch", "right-parent")
    fixtures.git(repository, "mv", "--", source, right)
    (repository / right).write_text(stable + "exact right content\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", right)
    fixtures.git(repository, "commit", "-qm", "Rename along right parent")
    right_oid = fixtures.git(repository, "rev-parse", "HEAD")
    fixtures.git(repository, "mv", "--", right, merged)
    (repository / added).write_text("introduced only in this merge\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", added)
    tree = fixtures.git(repository, "write-tree")
    merge_oid = fixtures.git(
        repository, "commit-tree", tree, "-p", left_oid, "-p", right_oid,
        "-m", "Merge two independent renames under a third path",
    )
    fixtures.git(repository, "switch", "-c", "merged-parents", merge_oid)
    fixtures.git(repository, "rm", "--", merged)
    fixtures.git(repository, "commit", "-qm", "Remove resolved file")
    deleted_oid = fixtures.git(repository, "rev-parse", "HEAD")
    before = checkout_footprint(fixtures, repository, (added,))
    assert not any((repository / path).exists() for path in (source, left, right, merged))
    repo_id = open_ui(driver, repository)
    pane = 'gk-file-history'
    dialog = 'gk-file-content-dialog [role="dialog"]'

    def open_history(revision, file_label):
        row = f'.commit-row[data-commit-oid="{revision}"]'
        driver.click_visible(row)
        file_button = '.commit-file[aria-label=' + json.dumps(file_label, ensure_ascii=False) + ']'
        driver.wait("return !!document.querySelector(" + json.dumps(file_button) + ")")
        driver.click_visible(file_button)
        driver.click_navigation('.diff-insight-toggle button', 'History', wait_for_ready=True)
        driver.wait(f"return !!document.querySelector({pane!r}) && document.querySelector({pane!r} + ' section')?.getAttribute('aria-busy') === 'false'")

    def read_version(scope, order, oid, path):
        # Stock Git is the oracle for both the literal object address and its bytes.
        expected = fixtures.git(repository, "show", f"{oid}:{path}")
        button = f'Open parent {order} · {path}'
        driver.activate_visible_by_key(scope + ' .parent-version button', button)
        driver.wait(f"""
            const dialog = document.querySelector({json.dumps(dialog)});
            return dialog?.querySelector('h2')?.textContent === {json.dumps(path)}
              && dialog.textContent.includes({json.dumps(f'Revision {oid[:12]}')})
              && dialog.querySelector('.readonly-text pre')?.textContent.trimEnd() === {json.dumps(expected)};
        """)
        assert driver.script("""
            const dialog = document.querySelector(arguments[0]);
            return !Array.from(dialog.querySelectorAll('button')).some(button =>
                button.textContent.includes('Edit working copy') || button.textContent.includes('external program'));
        """, dialog)
        driver.activate_visible_by_key(dialog + ' [aria-label="Close file content"]')
        driver.wait("return document.activeElement?.textContent.trim() === " + json.dumps(button))

    open_history(left_oid, f"Open diff for {source} renamed to {left}")
    row = f'{pane} .history-entry[data-history-oid="{left_oid}"]'
    driver.activate_visible_by_key(row + ' .history-parents')
    read_version(row, 1, base, source)
    driver.activate_visible_by_key('[aria-label="Back to changed files"]')
    report["scenarios"].append("native-history-rename-row-opens-the-exact-single-parent-content")

    open_history(merge_oid, f"Open diff for {left} renamed to {merged}")
    anchor = f'{pane} [data-history-oid="{merge_oid}"]'
    driver.activate_visible_by_key(anchor + ' .history-parents')
    read_version(anchor, 1, left_oid, left)
    read_version(anchor, 2, right_oid, right)
    driver.activate_visible_by_key('[aria-label="Back to changed files"]')
    report["scenarios"].append("native-history-merge-revision-opens-both-parent-specific-rename-paths")

    open_history(merge_oid, f"Open diff for {added}")
    driver.activate_visible_by_key(anchor + ' .history-parents')
    driver.wait(f"""return [...document.querySelectorAll({(anchor + ' .parent-version')!r})]
        .filter(row => row.textContent.includes('File absent')).length === 2;""")
    assert not driver.script(f"return !!document.querySelector({(anchor + ' .parent-version button')!r})")
    driver.activate_visible_by_key('[aria-label="Back to changed files"]')
    report["scenarios"].append("native-history-merge-distinguishes-absent-files-from-parent-versions")

    open_history(deleted_oid, f"Open diff for {merged}")
    row = f'{pane} .history-entry[data-history-oid="{deleted_oid}"]'
    driver.activate_visible_by_key(row + ' .history-parents')
    read_version(row, 1, merge_oid, merged)
    driver.activate_visible_by_key('[aria-label="Back to changed files"]')
    assert checkout_footprint(fixtures, repository, (added,)) == before
    assert not any((repository / path).exists() for path in (source, left, right, merged))
    report["scenarios"].append("native-history-deletion-opens-last-parent-bytes-without-changing-checkout")
    return repository, repo_id
