"""Exercise focus return through real WebKitGTK virtual-row turnover."""
import json

from native_worktree_scenarios import checkout_footprint


def destructive_review_focus(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository('destructive-review-focus', commits=180)
    files = tuple(f'file-{index:03}.txt' for index in range(80))
    for name in files:
        (repo / name).write_text('base\n')
    fixtures.git(repo, 'add', '--', *files)
    fixtures.git(repo, 'commit', '-qm', 'Prepare files for focus return checks')
    for name in files:
        (repo / name).write_text('retained working edit\n')
    tip = fixtures.git(repo, 'rev-parse', 'HEAD~1')
    refs = ('active-review-target', *(f'branch-{index:03}' for index in range(80)))
    fixtures.git(repo, 'update-ref', '--stdin',
                 input=''.join(f'create refs/heads/{name} {tip}\n' for name in refs).encode())
    repo_id = open_ui(driver, repo)
    before = checkout_footprint(fixtures, repo, (*files, 'fixture.txt'))

    def focus(selector):
        driver.wait(f"""const control = document.querySelector({json.dumps(selector)});
          if (!control?.getClientRects().length || control.closest('[inert]')) return false;
          control.focus({{preventScroll: true}});
          return document.activeElement === control;""")

    def escape_after_virtualization(opener, list_selector, review_selector, kind, fallback=None):
        driver.wait(f"return document.activeElement?.matches({json.dumps(review_selector + f' button[data-{kind}-dialog-cancel]')})")
        # Save the actual original node to prove that a new node owns focus.
        driver.script('window.__ownedReviewOpener = document.querySelector(arguments[0]);', opener)
        assert driver.script('return !!window.__ownedReviewOpener?.isConnected;')
        # Graph rows recycle by slot rather than necessarily detaching their
        # DOM node. Cancel while the reviewed OID is outside the graph window.
        # WebKit can clamp the first scroll against the previous virtual
        # window. Drive the owned scroller until the semantic row leaves it.
        driver.wait(f"""if (!document.querySelector({json.dumps(opener)})) return true;
          const list = document.querySelector({json.dumps(list_selector)});
          list.scrollTo({{top: list.scrollHeight, behavior: 'instant'}});
          return false;""", 12)
        if fallback is None:
            assert driver.script('return window.__ownedReviewOpener.isConnected === false;')
            driver.script('document.querySelector(arguments[0]).scrollTop = 0;', list_selector)
            driver.wait(f"return !!document.querySelector({json.dumps(opener)})?.getClientRects().length;")
        offset = driver.script('return document.querySelector(arguments[0]).scrollTop;', list_selector)
        driver.key('\ue00c')  # Escape, delivered through WebDriver's keyboard input.
        driver.wait(f"""const current = document.querySelector({json.dumps(fallback or opener)});
          return !!current && current !== window.__ownedReviewOpener && document.activeElement === current
            && !document.querySelector({json.dumps(review_selector)});""")
        assert driver.script('return document.querySelector(arguments[0]).scrollTop;', list_selector) == offset
        assert checkout_footprint(fixtures, repo, (*files, 'fixture.txt')) == before

    graph = f'.commit-row[data-commit-oid="{tip}"]'
    focus(graph)
    driver.key('\ue03a', modifiers=('\ue008',))  # Shift+F10
    driver.click_visible('.context-menu[role="menu"] [role="menuitem"]', 'Revert commit')
    escape_after_virtualization(graph, '.commit-list', '[aria-labelledby="history-confirmation-title"]',
                                'history', fallback='.history-panel[aria-label="Commit history"]')
    report['scenarios'].append('native-graph-review-escape-refocuses-history-instead-of-recycled-row-without-writing')

    branch = '#reference-section-local .branch-item[aria-label="Local branch active-review-target"]'
    focus(branch)
    driver.key('\ue03a', modifiers=('\ue008',))
    driver.click_scrolled_text('.context-menu[role="menu"] [role="menuitem"]', 'Delete branch…', wait_for_ready=True)
    escape_after_virtualization(branch, '#reference-section-local .branch-list',
                                '[aria-labelledby="branch-confirmation-title"]', 'branch')
    report['scenarios'].append('native-branch-review-escape-refocuses-remounted-branch-without-writing')

    driver.click_visible('.wip-nav')
    discard = f'[aria-label="Discard changes in {files[0]}"]'
    focus(discard)
    driver.key('\ue007')  # Enter
    escape_after_virtualization(discard, '#unstaged-files-list', '[aria-labelledby~="file-confirmation-title"]', 'file')
    assert driver.invoke('load_discard_recoveries', repoId=repo_id) == []
    report['scenarios'].append('native-discard-review-escape-refocuses-remounted-file-without-writing')
    return repo, repo_id
