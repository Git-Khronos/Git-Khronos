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
        driver.click_visible('.wip-nav')
        driver.wait(f"return !!document.querySelector({row!r})")
        driver.script("document.querySelector(arguments[0]).focus()", row)
        driver.key('\ue03a', modifiers=('\ue008',))  # Shift+F10
        driver.click_scrolled_text(menu + ' [role="menuitem"]', action, wait_for_ready=True)
        driver.wait(f"""const pane = document.querySelector({panel!r});
          return pane?.textContent.includes({json.dumps(original)})
            && pane.textContent.includes({json.dumps(expected)})
            && !pane.textContent.includes('owned unstaged line');""")
        driver.click_visible('[aria-label="Back to commit graph"]')
        driver.wait("return document.activeElement?.matches('button.wip-nav')")
        assert not (repository / original).exists()
        assert checkout_footprint(fixtures, repository, (renamed,)) == before
    report["scenarios"].append("native-working-file-menu-reads-the-committed-rename-source-without-changing-the-checkout")
    return repository, repo_id
