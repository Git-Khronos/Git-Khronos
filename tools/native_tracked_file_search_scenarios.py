"""Verify a real unmerged Git index through the installed file-search palette."""
import json
from pathlib import Path
import time
import uuid

from native_setup_keyboard_scenarios import _chord


def copy_file_paths_from_native_menus(driver, fixtures, report):
    from native_acceptance import open_ui
    from native_clipboard_fixture import assert_private_clipboard
    from native_worktree_scenarios import checkout_footprint

    repository = fixtures.repository('file-menu-copy', commits=2)
    historical = 'café [1].txt'
    working = 'work café [2].txt'
    (repository / historical).write_bytes(b'Historical data\n')
    fixtures.git(repository, 'add', '--', historical)
    fixtures.git(repository, 'commit', '-qm', 'Track a literal historical path')
    (repository / working).write_bytes(b'Untracked data\n')
    files = (historical, working)
    footprint = checkout_footprint(fixtures, repository, files)
    repo_id = open_ui(driver, repository)

    def copy_from_menu(opener, path, *, previous=False, pointer=False):
        if pointer:
            driver.context_click(opener)
        else:
            driver.wait('return !!document.querySelector(' + json.dumps(opener) + ')')
            driver.script('document.querySelector(arguments[0]).focus()', opener)
            driver.key('\ue03a', modifiers=('\ue008',))  # Shift+F10: native keyboard context menu.
        if previous:
            heading = driver.wait("""const node = document.querySelector('gk-file-action-menu .previous-path');
              return node ? {text: node.textContent.trim(), path: node.title} : null;""")
            assert heading == {'text': 'Previous: ' + path, 'path': path}, heading
        title = 'Copy previous file path' if previous else 'Copy file path'
        driver.activate_visible_by_key('gk-file-action-menu [role=menuitem]', title)
        driver.wait("return document.querySelector('[data-git-operation-status]')?.textContent.includes("
                    + json.dumps('Copied file path: ' + path) + ")")
        assert_private_clipboard(driver, path, '.statusbar')

    driver.activate_visible_by_key('.wip-nav')
    copy_from_menu('[aria-label=' + json.dumps('View changes in ' + working, ensure_ascii=False) + ']', working, pointer=True)
    assert checkout_footprint(fixtures, repository, files) == footprint
    report['scenarios'].append('native-working-file-menu-copies-literal-path-without-git-mutation')
    driver.activate_visible_by_key('.commit-row[data-commit-oid=' + json.dumps(footprint['head']) + ']')
    copy_from_menu('.commit-panel .commit-file', historical)
    assert checkout_footprint(fixtures, repository, files) == footprint
    report['scenarios'].append('native-commit-file-menu-copies-literal-path-without-git-mutation')
    rename_repo = fixtures.repository('file-menu-copy-renames', commits=2)
    committed_name = 'renamed café [3].txt'
    staged_name = 'staged café [4].txt'
    fixtures.git(rename_repo, 'mv', '--', 'fixture.txt', committed_name)
    fixtures.git(rename_repo, 'commit', '-qm', 'Commit a literal rename')
    fixtures.git(rename_repo, 'mv', '--', committed_name, staged_name)
    rename_files = (staged_name,)
    before_rename_copy = checkout_footprint(fixtures, rename_repo, rename_files)
    rename_repo_id = open_ui(driver, rename_repo)
    driver.activate_visible_by_key('.wip-nav')
    staged_row = '[aria-label=' + json.dumps('View staged changes in ' + staged_name, ensure_ascii=False) + ']'
    copy_from_menu(staged_row, committed_name, previous=True)
    driver.activate_visible_by_key('.commit-row[data-commit-oid=' + json.dumps(before_rename_copy['head']) + ']')
    committed_row = '[aria-label=' + json.dumps('Open diff for fixture.txt renamed to ' + committed_name,
                                               ensure_ascii=False) + ']'
    copy_from_menu(committed_row, 'fixture.txt', previous=True)
    assert checkout_footprint(fixtures, rename_repo, rename_files) == before_rename_copy
    report['scenarios'].append('native-rename-menus-copy-exact-previous-paths-without-git-mutation')
    return rename_repo, rename_repo_id


def tracked_file_search_cancellation(driver, fixtures, report):
    from native_worktree_scenarios import checkout_footprint

    repository = fixtures.repository('cancel-owned-tracked-search', commits=2)
    repo_id = driver.invoke('open_repository', path=str(repository))['id']
    before = checkout_footprint(fixtures, repository, ('fixture.txt',))
    gate = fixtures.history_gate
    operation = str(uuid.uuid4())
    (gate / 'target').write_text(str(repository))
    (gate / 'mode').write_text(':(icase)*obsolete-search*')
    (gate / 'hold').touch()
    try:
        driver.script("""window.__ownedCancelledSearch = null;
          window.__TAURI_INTERNALS__.invoke('search_tracked_files', {
            repoId: arguments[0], query: 'obsolete-search', limit: 10, operationId: arguments[1]
          }).then(value => { window.__ownedCancelledSearch = {value}; },
            error => { window.__ownedCancelledSearch = {error}; });""", repo_id, operation)
        deadline = time.monotonic() + 3
        while not (gate / 'started').is_file() and time.monotonic() < deadline:
            time.sleep(.025)
        assert (gate / 'started').is_file(), 'The obsolete search never reached the owned Git gate'
        pid = int((gate / 'started').read_text())
        assert driver.invoke('cancel_git_operation', operationId=operation)
        result = driver.wait('return window.__ownedCancelledSearch', timeout=3)
        assert result.get('error', {}).get('kind') == 'operationCancelled', result
        assert not (Path('/proc') / str(pid)).exists(), 'The cancelled Git search was not reaped'
        current = driver.invoke('search_tracked_files', repoId=repo_id, query='fixture', limit=10)
        assert current == {'paths': ['fixture.txt'], 'truncated': False}, current
        assert checkout_footprint(fixtures, repository, ('fixture.txt',)) == before
    finally:
        for marker in ('hold', 'target', 'mode', 'started'):
            (gate / marker).unlink(missing_ok=True)
    report['scenarios'].append('native-obsolete-tracked-file-search-cancels-and-reaps-owned-git')


def tracked_file_search_during_merge(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository('tracked-file-search-conflict', commits=2)
    conflict = repository / 'scoped-search-conflict.txt'
    neighbour = repository / 'scoped-search-neighbour.txt'
    ignored_for_search = repository / 'scoped-search-untracked.txt'
    conflict.write_text('common line\n')
    neighbour.write_text('unrelated tracked contents\n')
    unicode_path = repository / 'École [2026].txt'
    unicode_path.write_text('exact tracked Unicode path\n')
    nested_path = Path('src/Feature[old]/deep/details.txt')
    nested_file = repository / nested_path
    nested_file.parent.mkdir(parents=True)
    nested_file.write_text('tracked beneath a search-matching directory\n')
    fixtures.git(repository, 'add', '--', conflict.name, neighbour.name, unicode_path.name, nested_path.as_posix())
    fixtures.git(repository, 'commit', '-qm', 'Record search fixture')
    fixtures.git(repository, 'checkout', '-qb', 'search-side')
    conflict.write_text('side change\n')
    fixtures.git(repository, 'commit', '-qam', 'Side changes the searched path')
    fixtures.git(repository, 'checkout', '-q', 'main')
    conflict.write_text('main change\n')
    fixtures.git(repository, 'commit', '-qam', 'Main changes the searched path')
    try:
        fixtures.git(repository, 'merge', '--no-edit', 'search-side')
    except RuntimeError:
        pass  # Prove this was a real merge conflict with the Git index below.
    else:
        raise AssertionError('The search fixture unexpectedly merged cleanly')
    ignored_for_search.write_text('untracked search fixture\n')
    assert len(fixtures.git(repository, 'ls-files', '--unmerged', '--', conflict.name).splitlines()) == 3
    repo_id = open_ui(driver, repository)

    def footprint():
        return {
            'indexEntries': fixtures.git(repository, '--no-optional-locks', 'ls-files', '--stage', '-z'),
            'refs': fixtures.git(repository, 'show-ref'),
            'mergeHead': (repository / '.git/MERGE_HEAD').read_bytes(),
            'files': [path.read_bytes() for path in (conflict, neighbour, ignored_for_search, unicode_path, nested_file)],
        }
    before = footprint()
    paths = [conflict.name, neighbour.name]
    result = driver.invoke('search_tracked_files', repoId=repo_id, query='scoped-search-', limit=2)
    assert result == {'paths': paths, 'truncated': False}, result
    report['scenarios'].append('native-tracked-file-search-uses-distinct-unmerged-paths-before-the-result-limit')
    unicode_result = driver.invoke('search_tracked_files', repoId=repo_id, query='éCOLE [2026]', limit=10)
    assert unicode_result == {'paths': [unicode_path.name], 'truncated': False}, unicode_result
    report['scenarios'].append('native-tracked-file-search-matches-literal-unicode-case-variants')
    nested_result = driver.invoke('search_tracked_files', repoId=repo_id, query='SRC/feature[OLD]/', limit=10)
    assert nested_result == {'paths': [nested_path.as_posix()], 'truncated': False}, nested_result
    report['scenarios'].append('native-tracked-file-search-matches-descendants-of-a-literal-parent-path')

    _chord(driver, 'h', shift=True)
    driver.wait("""const field = document.querySelector('gk-command-palette input[aria-label="Search tracked files"]');
      return !!field && document.activeElement === field;""")
    driver.script("""const field = document.activeElement;
      field.value = 'scoped-search-'; field.dispatchEvent(new Event('input', { bubbles: true }));""")
    driver.wait("""return [...document.querySelectorAll('gk-command-palette [role=option] strong')]
      .some(node => node.textContent.includes('scoped-search-neighbour.txt'));""")
    options = driver.script("""return [...document.querySelectorAll('gk-command-palette [role=option] strong')]
      .map(node => node.textContent.trim());""")
    assert sorted(options) == sorted([
        *(prefix + path for prefix in ('File History: ', 'Blame: ') for path in paths),
        'File history for exact path: scoped-search-',
    ]), options
    report['scenarios'].append('native-tracked-file-palette-keeps-one-history-and-blame-per-path-without-changing-merge-state')
    driver.script("""const field = document.querySelector('gk-command-palette input');
      field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));""", 'SRC/feature[OLD]/')
    history_label = f'File History: {nested_path.as_posix()}'
    driver.wait("""return [...document.querySelectorAll('gk-command-palette [role=option] strong')]
      .some(node => node.textContent.trim() === """ + json.dumps(history_label) + ');')
    assert driver.script("""return [...document.querySelectorAll('gk-command-palette [role=option] strong')]
      .some(node => node.textContent.trim() === arguments[0]);""", f'Blame: {nested_path.as_posix()}')
    assert not driver.script("""return [...document.querySelectorAll('gk-command-palette [role=option] strong')]
      .some(node => node.textContent.includes('scoped-search-'));""")
    driver.click_scrolled_text('gk-command-palette [role=option] strong', history_label, wait_for_ready=True)
    driver.wait("return !document.querySelector('gk-command-palette')")
    driver.wait("""return document.querySelector('gk-file-history .history-entry .history-subject')
      ?.textContent.trim() === 'Record search fixture';""")
    assert footprint() == before, 'Searching and opening nested file history changed an active merge or its files'
    report['trackedFileSearchPaths'] = paths
    report['scenarios'].append('native-tracked-file-palette-opens-history-for-a-descendant-of-a-literal-parent-path')
    return repository, repo_id

def deleted_file_history_from_exact_path(driver, fixtures, report, *, verify_search_copy=False):
    from native_acceptance import open_ui

    repository = fixtures.repository('history-of-deleted-path', commits=2)
    fixtures.git(repository, 'config', 'user.name', 'GC_HISTORY')
    oldest = repository / 'original [notes] naïve.txt'
    path = 'archived [1] résumé.txt' if verify_search_copy else 'archived [1].txt'
    oldest.write_text('last committed contents before deletion\n')
    fixtures.git(repository, 'add', '--', oldest.name)
    fixtures.git(repository, 'commit', '-qm', 'GC_HISTORY')
    fixtures.git(repository, 'mv', '--', oldest.name, path)
    fixtures.git(repository, 'commit', '-qm', 'Rename historical file')
    rename_tip = fixtures.git(repository, 'rev-parse', 'HEAD')
    fixtures.git(repository, 'tag', 'history-start', rename_tip)
    fixtures.git(repository, 'branch', 'history/branch', rename_tip)
    fixtures.git(repository, 'rm', '--', path)
    deletion_subject = 'DeleteHistoricalFile' * 30
    fixtures.git(repository, 'commit', '-qm', deletion_subject)
    tip = fixtures.git(repository, 'rev-parse', 'HEAD')
    index = (repository / '.git/index').read_bytes()
    repo_id = open_ui(driver, repository)

    _chord(driver, 'h', shift=True)
    driver.wait("""const field = document.querySelector('gk-command-palette input[aria-label="Search tracked files"]');
      return !!field && document.activeElement === field;""")
    driver.script("""const field = document.activeElement;
      field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));""", path)
    driver.click_scrolled_text('gk-command-palette [role=option] strong', 'File history for exact path: ' + path, wait_for_ready=True)
    driver.wait("""return [...document.querySelectorAll('.file-insight-panel .history-entry small')]
      .some(node => node.textContent.includes('Deleted'));""")
    subjects = driver.script("return [...document.querySelectorAll('.file-insight-panel .history-entry .history-subject')].map(node => node.textContent.trim())")
    assert subjects == [deletion_subject, 'Rename historical file', 'GC_HISTORY'], subjects
    try:
        driver.request('POST', driver.path('window/rect'), {'width': 820, 'height': 720})
        compact = driver.wait("""if (innerWidth < 780 || innerWidth > 900) return null;
          const row = document.querySelector('gk-file-history .history-entry');
          const subject = row?.querySelector('.history-subject');
          const path = row?.querySelector('.copy-history-path');
          const commit = row?.querySelector('.copy-history-commit');
          if (![subject, path, commit].every(node => node?.getClientRects().length)) return null;
          const [titleBox, pathBox, commitBox] = [subject, path, commit].map(node => node.getBoundingClientRect());
          const style = getComputedStyle(subject);
          return subject.title === subject.textContent.trim() && style.textOverflow === 'ellipsis'
            && style.overflowX === 'hidden' && subject.scrollWidth > subject.clientWidth
            && titleBox.right <= pathBox.left && pathBox.right <= commitBox.left
            && commitBox.right <= innerWidth ? {innerWidth} : null;""")
        report['compactFileHistory'] = compact
        report['scenarios'].append('native-file-history-long-subject-keeps-copy-actions-visible')
    finally:
        driver.request('POST', driver.path('window/rect'), {'width': 1440, 'height': 900})
    driver.wait('return innerWidth >= 1300')
    if verify_search_copy:
        worktree = fixtures.git(repository, '--no-optional-locks', 'status', '--porcelain=v1', '-z')
        selector = 'gk-file-history .copy-history-search-path'
        driver.click_scrolled_text(selector, 'Copy searched path', wait_for_ready=True)
        driver.wait("return document.querySelector('gk-file-history .copy-feedback')?.textContent.trim()"
                    " === " + json.dumps('Copied searched path: ' + path))
        driver.script("""
          const field = document.createElement('input');
          field.id = 'file-history-clipboard-check';
          field.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483647';
          document.body.append(field);
          field.focus();
        """)
        try:
            driver.key('v', modifiers=('\ue009',))
            driver.wait("return document.querySelector('#file-history-clipboard-check')?.value === "
                        + json.dumps(path))
        finally:
            driver.script("document.querySelector('#file-history-clipboard-check')?.remove()")
        assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
        assert (repository / '.git/index').read_bytes() == index
        assert not (repository / path).exists()
        assert fixtures.git(repository, '--no-optional-locks', 'status', '--porcelain=v1', '-z') == worktree
        report['scenarios'].append('native-file-history-copies-searched-path-to-system-clipboard')
    copy_commit = '.file-insight-panel .history-entry:first-child .copy-history-commit'
    driver.click_scrolled_text(copy_commit, tip[:8], wait_for_ready=True)
    driver.wait("return document.querySelector('gk-file-history .copy-feedback')?.textContent.trim()"
                " === " + json.dumps('Copied commit ID: ' + tip))
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
    assert (repository / '.git/index').read_bytes() == index
    assert not (repository / path).exists()
    report['scenarios'].append('native-file-history-copies-full-commit-id-without-git-mutation')
    driver.click_scrolled_text('.file-insight-panel .history-entry:first-child .copy-history-path',
                               'Copy path', wait_for_ready=True)
    driver.wait("""return document.querySelector('gk-file-history .copy-feedback')?.textContent.trim()
        === 'Copied file path: ' + """ + json.dumps(path))
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
    assert (repository / '.git/index').read_bytes() == index
    assert not (repository / path).exists()
    report['scenarios'].append('native-file-history-copies-deleted-path-without-git-mutation')
    previous_path = '.file-insight-panel .history-entry .copy-history-previous-path'
    assert driver.script("return document.querySelectorAll(arguments[0]).length", previous_path) == 1
    driver.click_scrolled_text(previous_path, 'Previous path: ' + oldest.name, wait_for_ready=True)
    driver.wait("return document.querySelector('gk-file-history .copy-feedback')?.textContent.trim()"
                " === " + json.dumps('Copied previous path: ' + oldest.name))
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
    assert (repository / '.git/index').read_bytes() == index
    assert not (repository / path).exists() and not oldest.exists()
    report['scenarios'].append('native-file-history-copies-previous-rename-path-without-git-mutation')
    driver.click('gk-file-history .history-start summary')
    driver.script("const field=document.querySelector('gk-file-history .history-start input'); if(!field) throw Error('Missing history starting point field'); field.value='history-start'; field.dispatchEvent(new Event('input',{bubbles:true}));")
    driver.click_scrolled_text('gk-file-history .history-start button', 'Search from revision', wait_for_ready=True)
    driver.wait("return document.querySelector('gk-file-history .history-start summary')?.textContent.includes('history-start') && [...document.querySelectorAll('gk-file-history .history-entry .history-subject')].map(button=>button.textContent.trim()).join('|') === 'Rename historical file|GC_HISTORY'")
    assert driver.script("return document.querySelector('gk-file-history .copy-feedback')?.textContent.trim()") == ''
    report['scenarios'].append('native-file-history-clears-copied-path-feedback-on-starting-revision-change')
    for starting_point in ('history/branch', rename_tip):
        driver.script("const field=document.querySelector('gk-file-history .history-start input'); field.value=arguments[0]; field.dispatchEvent(new Event('input',{bubbles:true}));", starting_point)
        driver.click_scrolled_text('gk-file-history .history-start button', 'Search from revision', wait_for_ready=True)
        driver.wait(f"return document.querySelector('gk-file-history .history-start summary')?.textContent.includes({json.dumps(starting_point)}) && [...document.querySelectorAll('gk-file-history .history-entry .history-subject')].map(button=>button.textContent.trim()).join('|') === 'Rename historical file|GC_HISTORY'")
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
    assert (repository / '.git/index').read_bytes() == index
    driver.click_scrolled_text('gk-file-history .history-start button', 'Use diff revision', wait_for_ready=True)
    driver.wait("return document.querySelector('gk-file-history .history-entry .history-subject')?.textContent.trim() === "
                + json.dumps(deletion_subject))
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
    assert (repository / '.git/index').read_bytes() == index
    report['scenarios'].append('native-file-history-selects-tag-branch-and-commit-start-points-and-restores-diff-revision')

    driver.click_scrolled_text('.file-insight-panel .history-entry .history-subject', deletion_subject, wait_for_ready=True)
    driver.wait("return document.querySelector('.diff-primary-view')?.textContent.includes('last committed contents before deletion')")
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == tip
    assert (repository / '.git/index').read_bytes() == index
    assert not (repository / path).exists()
    report['scenarios'].append('native-file-history-opens-a-deleted-literal-path-and-its-removal-diff')
    return repository, repo_id
