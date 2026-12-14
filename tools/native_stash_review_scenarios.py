"""Packaged stash review workflows with independent owned-file and Git oracles."""
import hashlib
import json
import time

from native_setup_keyboard_scenarios import _chord
from native_worktree_scenarios import checkout_footprint


def stash_hunk_scope(driver, fixtures, report):
    from native_acceptance import open_ui
    from native_clipboard_fixture import assert_private_clipboard

    repository = fixtures.repository('stash-hunk-scope', commits=1)
    relative = 'packages/core/fixture.txt'
    edited = repository / relative
    other = repository / 'other.txt'
    untracked = repository / 'untracked.txt'
    base = ''.join(f'line {number:02}\n' for number in range(1, 25))
    sibling = base.replace('line 03', 'keep this edit')
    edited.parent.mkdir(parents=True)
    edited.write_text(base)
    other.write_text('base for other file\n')
    fixtures.git(repository, 'add', '--', relative, other.name)
    fixtures.git(repository, 'commit', '-qm', 'Prepare granular stash')
    edited.write_text(sibling.replace('line 22', 'save this edit'))
    other.write_text('staged separately\n')
    fixtures.git(repository, 'add', '--', other.name)
    untracked.write_text('leave this file alone\n')
    index_entries = fixtures.git(repository, 'ls-files', '--stage')
    head = fixtures.git(repository, 'rev-parse', 'HEAD')
    repo_id = open_ui(driver, repository)
    driver.click_visible('.wip-nav')
    driver.click_visible(f'[aria-label="View changes in {relative}"]')
    driver.click_visible('[data-diff-mode="hunk"]')
    action = '[aria-label="Stash Hunk 2"]'
    driver.click_scrolled_text(action, 'Stash Hunk', wait_for_ready=True)
    driver.wait("return document.activeElement?.matches('[data-file-dialog-cancel]');")
    driver.key('\ue00c')
    driver.wait("return !document.querySelector('#file-confirmation-operation');")
    assert not fixtures.git(repository, 'stash', 'list')
    assert edited.read_text() == sibling.replace('line 22', 'save this edit')

    driver.click_scrolled_text(action, 'Stash Hunk', wait_for_ready=True)
    driver.click_scrolled_text('.confirmation-dialog .confirm-action', 'Save to Stashes', wait_for_ready=True)
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Hunk saved to Stashes');")
    assert edited.read_text() == sibling
    assert other.read_text() == 'staged separately\n'
    assert untracked.read_text() == 'leave this file alone\n'
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == head
    assert fixtures.git(repository, 'ls-files', '--stage') == index_entries
    assert fixtures.git(repository, 'diff', '--name-only', 'stash@{0}^1', 'stash@{0}').strip() == relative
    assert fixtures.git(repository, 'show', f'stash@{{0}}:{relative}').splitlines() == (
        base.replace('line 22', 'save this edit').splitlines()
    )
    report['scenarios'].append('native-nested-hunk-stash-keeps-other-hunks-index-and-untracked-files')

    driver.click_visible('.activity-status')
    driver.click_visible('#activity-tab-application')
    driver.click_visible('.activity-diagnostics summary')
    summary = driver.wait("""return document.querySelector('.activity-diagnostics[open] textarea')?.value;""")
    assert 'Git: ' + fixtures.git(repository, 'version').split()[2] in summary, summary
    assert 'Stash hunk: Available' in summary, summary
    assert str(repository) not in summary and edited.name not in summary, summary
    driver.click_scrolled_text('.activity-diagnostics button', 'Copy diagnostic summary', wait_for_ready=True)
    feedback = "return document.querySelector('.activity-diagnostics [role=status]')?.textContent.trim();"
    result = driver.wait(feedback)
    if result == 'Could not copy automatically. The summary is selected for manual copy.':
        # A clipboard refusal is a completed action, not a pending write.
        # Exercise the actual selection without focusing or selecting it for the app.
        assert driver.script("""const field = document.querySelector('.activity-diagnostics[open] textarea');
            return field === document.activeElement && field.readOnly && field.value === arguments[0]
                && field.selectionStart === 0 && field.selectionEnd === field.value.length;""", summary)
        driver.key('c', modifiers=('\ue009',))
        assert_private_clipboard(driver, summary, '.activity-diagnostics')
        report['scenarios'].append('native-support-diagnostics-manual-copy-after-refusal')
        # Do not let a successful manual paste mask a broken automatic copy.
        # Replace the clipboard with a known prefix before a fresh keyboard action.
        driver.script("""const field = document.querySelector('.activity-diagnostics[open] textarea');
            field.focus(); field.setSelectionRange(0, 1);""")
        driver.key('c', modifiers=('\ue009',))
        assert_private_clipboard(driver, summary[:1], '.activity-diagnostics')
        driver.activate_visible_by_key('.activity-diagnostics button', 'Copy diagnostic summary')
        result = driver.wait(feedback)
    assert result == 'Diagnostic summary copied.', result
    assert_private_clipboard(driver, summary, '.activity-diagnostics')
    report['scenarios'].append('native-support-diagnostics-copy-compatibility-without-repository-data')
    return repository, repo_id


def stash_requires_initial_commit(driver, fixtures, report):
    from native_acceptance import restore_ui

    repository = fixtures.root / 'stash-before-first-commit'
    repository.mkdir()
    fixtures.git(repository, 'init', '-q', '-b', 'main')
    staged = repository / 'first-staged.txt'
    unstaged = repository / 'first-untracked.txt'
    staged.write_text('staged before first commit\n')
    unstaged.write_text('untracked before first commit\n')
    fixtures.git(repository, 'add', '--', staged.name)
    index_tree = fixtures.git(repository, 'write-tree')
    status = fixtures.git(repository, '--no-optional-locks', 'status', '--porcelain=v1')

    restore_ui(driver, repository, require_history=False)
    reason = 'Create the first commit before stashing changes.'
    quick_button = '.toolbar-split button.split-main[aria-label="Stash all changes"]'
    driver.wait(f"return document.querySelector({quick_button!r})?.getClientRects().length > 0")
    driver.click_visible('[aria-label="Stash options"]')
    driver.wait("""return document.querySelector('#stash-options-menu .toolbar-menu-context b')
      ?.textContent.trim() === '2 changes';""")
    quick_state = driver.script("""const button = document.querySelector(arguments[0]);
      return {disabled: button.disabled, title: button.title};""", quick_button)
    assert quick_state == {'disabled': True, 'title': reason}, quick_state
    menu_state = driver.script("""return [...document.querySelectorAll('#stash-options-menu button[role=menuitem]')]
      .map(button => [button.disabled, button.querySelector('small').textContent.trim()]);""")
    assert menu_state == [[True, reason], [True, reason]], menu_state
    driver.key('\ue00c')
    assert not fixtures.git(repository, 'stash', 'list')
    assert fixtures.git(repository, 'write-tree') == index_tree
    assert fixtures.git(repository, '--no-optional-locks', 'status', '--porcelain=v1') == status
    assert staged.read_text() == 'staged before first commit\n'
    assert unstaged.read_text() == 'untracked before first commit\n'
    report['scenarios'].append('native-stash-controls-explain-the-first-commit-requirement-without-changing-files')


def stash_refuses_external_head_change(driver, fixtures, report):
    repository = fixtures.repository('stash-native-head-precondition', commits=2)
    (repository / 'fixture.txt').write_text('reviewed dirty change\n')
    reviewed = fixtures.git(repository, 'rev-parse', 'HEAD')
    repo_id = driver.invoke('open_repository', path=str(repository))['id']
    options = dict(mode='all', includeUntracked=False, paths=['fixture.txt'], message='Reviewed selected stash')
    # Hold the inventory read after IPC dispatch and before Git can stash.
    gate = fixtures.history_gate
    (gate / 'target').write_text(str(repository))
    (gate / 'mode').write_text('--cached')
    (gate / 'hold').touch()
    try:
        driver.script("""window.__ownedStashReview = null;
          window.__TAURI_INTERNALS__.invoke('stash_selected', {
            repoId: arguments[0], expectedHeadOid: arguments[1], options: arguments[2]
          }).then(value => window.__ownedStashReview = {value},
            error => window.__ownedStashReview = {error});""", repo_id, reviewed, options)
        deadline = time.monotonic() + 5
        while not (gate / 'started').is_file() and time.monotonic() < deadline:
            time.sleep(0.02)
        assert (gate / 'started').is_file(), 'The native stash did not start preparing its path scope'
        fixtures.git(repository, 'commit', '--allow-empty', '-qm', 'External commit during stash planning')
        before = checkout_footprint(fixtures, repository, ('fixture.txt',))
        (gate / 'hold').unlink()
        result = driver.wait('return window.__ownedStashReview', timeout=10)
        assert result.get('error', {}).get('kind') == 'staleStashHead', result.keys()
        assert checkout_footprint(fixtures, repository, ('fixture.txt',)) == before
        assert not fixtures.git(repository, 'stash', 'list')
    finally:
        for marker in ('target', 'mode', 'hold', 'started'):
            (gate / marker).unlink(missing_ok=True)

    driver.invoke('stash_selected', repoId=repo_id, options=options, expectedHeadOid=before['head'])
    assert fixtures.git(repository, 'rev-parse', 'refs/stash^1') == before['head']
    assert fixtures.git(repository, 'show', 'refs/stash:fixture.txt') == 'reviewed dirty change'
    report['scenarios'].append('native-stash-refuses-head-change-during-planning-and-succeeds-after-new-review')


def stash_untracked_whole_checkout(driver, fixtures, report):
    """Whole-checkout save honors untracked inclusion without saving ignored files."""
    from native_acceptance import open_ui

    repository = fixtures.repository('stash-untracked-whole-checkout', commits=2)
    note = repository / 'new note.txt'
    ignored = repository / 'ignored.txt'
    (repository / '.git/info/exclude').write_text('/ignored.txt\n')
    note.write_bytes(b'Owned untracked contents\n')
    ignored.write_bytes(b'Owned ignored contents\n')
    open_ui(driver, repository)
    index = fixtures.git(repository, 'write-tree')
    head = fixtures.git(repository, 'rev-parse', 'HEAD')
    driver.click_visible('[aria-label="Stash options"]')
    driver.click_visible('#stash-options-menu button[role=menuitem]',
                         'Stash with options…Choose which changes and files to save')
    modal = 'gk-stash-options-dialog [role=dialog]'
    checkbox = modal + ' input[name=stashUntracked]'
    confirm = modal + ' footer .primary'
    driver.wait(f"return !!document.querySelector({checkbox!r})")
    if driver.script("return document.querySelector(arguments[0]).checked", checkbox):
        driver.click_visible(checkbox)
    driver.wait(f"return document.querySelector({confirm!r})?.disabled === true")
    assert note.exists() and not fixtures.git(repository, 'stash', 'list')
    driver.click_visible(checkbox)
    driver.wait(f"return document.querySelector({confirm!r})?.disabled === false")
    driver.click_visible(confirm, 'Create stash')
    driver.wait(f"return !document.querySelector({modal!r})")
    stash = fixtures.git(repository, 'rev-parse', 'refs/stash')
    assert fixtures.git(repository, 'rev-parse', stash + '^1') == head
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == head
    assert fixtures.git(repository, 'write-tree') == index
    assert fixtures.git(repository, 'ls-tree', '-r', '--name-only', stash + '^3') == note.name
    assert fixtures.git(repository, 'show', stash + '^3:' + note.name) == 'Owned untracked contents'
    assert not note.exists() and ignored.read_bytes() == b'Owned ignored contents\n'
    report['scenarios'].append('native-whole-checkout-stash-only-saves-untracked-files-when-included')


def stash_selection_pagination(driver, fixtures, report):
    """Reach a later native status page without widening the stash scope."""
    from native_acceptance import open_ui

    repository = fixtures.repository('stash-selection-paginated', commits=2)
    for index in range(1001):
        (repository / f'a-{index:04}.txt').touch()
    (repository / 'z-last.txt').write_text('Selected from the next page\n')
    open_ui(driver, repository)
    before = checkout_footprint(fixtures, repository, ('a-0000.txt', 'a-0001.txt', 'z-last.txt'))
    driver.click_visible('[aria-label="Stash options"]')
    driver.click_visible('#stash-options-menu button[role=menuitem]',
                         'Stash with options…Choose which changes and files to save')
    modal = 'gk-stash-options-dialog [role=dialog]'
    driver.click_scrolled_text(modal + ' summary', 'Choose specific files', wait_for_ready=True)
    driver.click_scrolled_text(modal + ' label.check', 'Save only selected files', wait_for_ready=True)
    first = modal + ' [aria-label="Stash a-0000.txt"]'
    last = modal + ' [aria-label="Stash z-last.txt"]'
    driver.wait(f"return !!document.querySelector({first!r}) && !document.querySelector({last!r})")
    driver.click_scrolled_text(first, '', wait_for_ready=True)
    driver.click_scrolled_text(modal + ' button', 'Load more files to select', wait_for_ready=True)
    driver.wait(f"""return document.querySelector({first!r})?.checked
      && document.querySelector({last!r})?.checked === false
      && ![...document.querySelectorAll({(modal + ' button')!r})].some(button => button.textContent.includes('Load more files to select'))""")
    assert checkout_footprint(fixtures, repository, ('a-0000.txt', 'a-0001.txt', 'z-last.txt')) == before
    filter_field = modal + ' input[name=stashFileFilter]'
    driver.script(f"document.querySelector({filter_field!r}).focus()")
    for character in 'Z-LAST':
        driver.key(character)
    driver.wait(f"return !document.querySelector({first!r}) && !!document.querySelector({last!r})")
    driver.click_scrolled_text(modal + ' button', 'Select matching files', wait_for_ready=True)
    driver.wait(f"return document.querySelector({last!r})?.checked")
    driver.click_scrolled_text(modal + ' footer .primary', 'Create stash', wait_for_ready=True)
    driver.wait(f"return !document.querySelector({modal!r})")
    stash = fixtures.git(repository, 'rev-parse', 'refs/stash')
    assert fixtures.git(repository, 'ls-tree', '-r', '--name-only', stash + '^3').splitlines() == ['a-0000.txt', 'z-last.txt']
    assert (repository / 'a-0001.txt').exists()
    assert not (repository / 'a-0000.txt').exists() and not (repository / 'z-last.txt').exists()
    report['scenarios'].append('native-stash-selection-loads-more-files-and-saves-only-explicit-paths')
    report['scenarios'].append('native-stash-path-filter-keeps-hidden-selection-in-exact-stash')
    report['scenarios'].append('native-stash-select-matching-adds-only-filtered-loaded-paths')


def stash_selection_scope(driver, fixtures, report):
    """The scoped stash must match the eligible paths visible at confirmation."""
    from native_acceptance import open_ui

    repository = fixtures.repository('stash-selection-scope', commits=2)
    staged_file = repository / 'fixture.txt'
    dirty_file = repository / 'dirty.txt'
    untracked_file = repository / 'new note.txt'
    original = staged_file.read_bytes()
    dirty_file.write_bytes(b'Committed neighbour\n')
    fixtures.git(repository, 'add', '--', dirty_file.name)
    fixtures.git(repository, 'commit', '-qm', 'Record neighbour')
    staged = b'Only this staged change should be saved\n'
    staged_file.write_bytes(staged)
    fixtures.git(repository, 'add', '--', staged_file.name)
    dirty_file.write_bytes(b'Preserve the unstaged neighbour\n')
    untracked_file.write_bytes(b'Preserve the untracked neighbour\n')
    repo_id = open_ui(driver, repository)
    files = (staged_file.name, dirty_file.name, untracked_file.name)
    before = checkout_footprint(fixtures, repository, files)
    before_index = fixtures.git(repository, '--no-optional-locks', 'ls-files', '--stage', '-z')
    evidence = report['stashSelectionScope'] = {}
    try:
        driver.invoke('stash_selected', repoId=repo_id, options={
            'mode': 'staged-only', 'includeUntracked': False,
            'paths': [staged_file.name, dirty_file.name], 'message': 'Refuse mixed scope',
        })
    except RuntimeError as error:
        detail = json.loads(str(error))
        assert detail['kind'] == 'staleStashSelection' and dirty_file.name in detail['message'], detail
        evidence['nativeRefusal'] = detail['kind']
    else:
        evidence['unexpectedStash'] = fixtures.git(repository, 'stash', 'list', '--format=%H')
        raise AssertionError('A request with an ineligible path was partially applied')
    after = checkout_footprint(fixtures, repository, files)
    assert {key: value for key, value in before.items() if key != 'indexSha256'} == {
        key: value for key, value in after.items() if key != 'indexSha256'}
    assert fixtures.git(repository, '--no-optional-locks', 'ls-files', '--stage', '-z') == before_index
    assert not fixtures.git(repository, 'stash', 'list')
    report['scenarios'].append('native-stash-refuses-mixed-mode-selection-without-changing-index-stash-or-files')

    driver.click_visible('[aria-label="Stash options"]')
    driver.click_visible('#stash-options-menu button[role=menuitem]',
                         'Stash with options…Choose which changes and files to save')
    modal = 'gk-stash-options-dialog [role=dialog]'
    driver.click_scrolled_text(modal + ' summary', 'Choose specific files', wait_for_ready=True)
    driver.click_scrolled_text(modal + ' label.check', 'Save only selected files', wait_for_ready=True)
    driver.click_scrolled_text(modal + ' button', 'Select all eligible files', wait_for_ready=True)
    driver.wait(f"return document.querySelector({json.dumps(modal)})?.textContent.includes('3 of 3 eligible files selected')")
    driver.script("""const input = document.querySelector(arguments[0]);
      if (!input || input.disabled) throw Error('Stash mode input unavailable');
      input.value = 'staged-only'; input.dispatchEvent(new Event('change', { bubbles: true }));
    """, modal + ' select[name=stashMode]')
    driver.wait(f"return document.querySelector({json.dumps(modal)})?.textContent.includes('1 of 1 eligible files selected')")
    driver.click_visible(modal + ' footer .primary', 'Create stash')
    driver.wait(f"return !document.querySelector({json.dumps(modal)})")
    stashes = fixtures.git(repository, 'stash', 'list', '--format=%H').splitlines()
    assert len(stashes) == 1 and fixtures.git(repository, 'show', stashes[0] + ':fixture.txt') == staged.decode().strip()
    assert fixtures.git(repository, 'diff', '--name-only', stashes[0] + '^1', stashes[0]) == staged_file.name
    assert staged_file.read_bytes() == original
    assert dirty_file.read_bytes() == b'Preserve the unstaged neighbour\n'
    assert untracked_file.read_bytes() == b'Preserve the untracked neighbour\n'
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == before['head']
    assert not fixtures.git(repository, 'diff', '--cached', '--name-only')
    evidence['savedPaths'] = [staged_file.name]
    report['scenarios'].append('native-stash-mode-change-saves-only-currently-eligible-selected-paths')
    return repository, repo_id


def stash_large_literal_selection(driver, fixtures, report):
    """Exercise the guarded scope and the staged-deletion fallback at scale."""
    paths = [f'tree/group-{n % 11}/file [x]-{n:04}.txt' for n in range(1100)]
    selected, preserved = paths[:64], paths[64]
    for delete_one in (False, True):
        repository = fixtures.repository(f'large-literal-stash-{delete_one}', commits=2)
        for path in paths:
            file = repository / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(b'base\n')
        fixtures.git(repository, 'add', '--', 'tree')
        fixtures.git(repository, 'commit', '-qm', 'Populate large stash index')
        head = fixtures.git(repository, 'rev-parse', 'HEAD')
        for path in selected:
            (repository / path).write_bytes(b'selected edit\n')
        if delete_one:
            fixtures.git(repository, 'rm', '-f', '--', selected[0])
        (repository / preserved).write_bytes(b'preserved edit\n')
        untracked = 'tree/group-0/keep untracked.txt'
        (repository / untracked).write_bytes(b'preserved untracked\n')
        repo_id = driver.invoke('open_repository', path=str(repository))['id']
        driver.invoke('stash_selected', repoId=repo_id, options={
            'mode': 'all', 'includeUntracked': True, 'paths': selected, 'message': 'Many literal paths',
        })
        saved = fixtures.git(repository, 'diff', '--name-only', '-z', 'refs/stash^1', 'refs/stash')
        assert set(saved.split('\0')) - {''} == set(selected), saved
        saved_index = fixtures.git(repository, 'diff', '--name-only', '-z', 'refs/stash^1', 'refs/stash^2')
        assert saved_index.rstrip('\0') == (selected[0] if delete_one else ''), saved_index
        assert fixtures.git(repository, 'rev-parse', 'HEAD') == head
        assert fixtures.git(repository, 'write-tree') == fixtures.git(repository, 'rev-parse', 'HEAD^{tree}')
        assert all((repository / path).read_bytes() == b'base\n' for path in selected)
        assert (repository / preserved).read_bytes() == b'preserved edit\n'
        assert (repository / untracked).read_bytes() == b'preserved untracked\n'
        report['scenarios'].append(
            'native-large-literal-stash-preserves-neighbors-with-staged-deletion' if delete_one
            else 'native-large-literal-stash-preserves-neighbors')


def stash_apply_collision_scope(driver, fixtures, report, *, saved_as_tracked=False):
    from native_acceptance import open_ui

    case = 'tracked' if saved_as_tracked else 'untracked'
    expected_error = 'stashTrackedPathObstruction' if saved_as_tracked else 'stashUntrackedPathObstruction'
    evidence = report.setdefault('stashRestoreCollisions', {}).setdefault(case, {})
    for command in ('apply_stash', 'pop_stash_entry', 'apply_stash_options'):
        repository = fixtures.repository(f'owned-{command}-{case}-collision', commits=2)
        tracked, note, moved = (repository / name for name in (
            'fixture.txt', 'settings.local', 'saved-settings.local'))
        baseline = tracked.read_bytes()
        staged = b'Saved staged change.\n'
        working = b'Saved working change.\n'
        local = b'The only copy of live local settings.\n'
        tracked.write_bytes(staged)
        fixtures.git(repository, 'add', '--', tracked.name)
        tracked.write_bytes(working)
        saved_note = b'Saved settings.\n'
        staged_note = b'Saved staged settings.\n'
        if saved_as_tracked:
            note.write_bytes(staged_note)
            fixtures.git(repository, 'add', '--', note.name)
        note.write_bytes(saved_note)
        flags = () if saved_as_tracked else ('--include-untracked',)
        fixtures.git(repository, 'stash', 'push', *flags, '-m', 'Collision probe')
        oid = fixtures.git(repository, 'rev-parse', 'refs/stash')
        fixtures.git(repository, 'commit', '--allow-empty', '-qm', 'A later receiver commit')
        (repository / '.git/info/exclude').write_text(f'/{note.name}\n/{moved.name}\n')
        note.write_bytes(local)
        assert fixtures.git(repository, 'check-ignore', '--', note.name) == note.name
        repo_id = open_ui(driver, repository)
        files = (tracked.name, note.name)
        before = checkout_footprint(fixtures, repository, files)
        arguments = {'repoId': repo_id, 'reference': 'stash@{0}', 'expectedOid': oid}
        if command == 'apply_stash_options':
            arguments['restoreIndex'] = True
        try:
            driver.invoke(command, **arguments)
        except RuntimeError as error:
            detail = json.loads(str(error))
            evidence[command] = {
                'error': detail['kind'],
                'checkoutUnchanged': checkout_footprint(fixtures, repository, files) == before,
            }
            assert detail['kind'] == expected_error and note.name in detail['message'], detail
        else:
            evidence[command] = {'checkoutUnchanged': checkout_footprint(fixtures, repository, files) == before}
            raise AssertionError(f'{command} accepted an occupied {case} stash destination')
        assert evidence[command]['checkoutUnchanged']
        assert tracked.read_bytes() == baseline and note.read_bytes() == local
        assert fixtures.git(repository, 'rev-parse', 'refs/stash') == oid

        note.rename(moved)
        driver.invoke(command, **arguments)
        assert tracked.read_bytes() == working
        assert note.read_bytes() == saved_note and moved.read_bytes() == local
        assert fixtures.git(repository, 'rev-parse', 'HEAD') == before['head']
        actual_staged = fixtures.git(repository, 'show', f':{tracked.name}')
        expected_staged = staged if command == 'apply_stash_options' else baseline
        assert actual_staged == expected_staged.decode().strip()
        if saved_as_tracked:
            expected_note = staged_note if command == 'apply_stash_options' else saved_note
            assert fixtures.git(repository, 'show', f':{note.name}') == expected_note.decode().strip()
        remaining = fixtures.git(repository, 'stash', 'list', '--format=%H')
        assert remaining == ('' if command == 'pop_stash_entry' else oid)
        evidence[command]['safeRetry'] = True
    report['scenarios'].append(
        'native-stash-restore-preserves-ignored-file-against-tracked-addition'
        if saved_as_tracked else 'native-stash-restore-refuses-local-untracked-collision-before-applying'
    )
    return repository, repo_id


def stash_overlap_is_read_only(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository('stash-overlap-review', commits=2)
    tracked = repository / 'fixture.txt'
    note = repository / 'saved-note.txt'
    tracked.write_text('saved tracked change\n')
    note.write_text('saved untracked note\n')
    fixtures.git(repository, 'stash', 'push', '--include-untracked', '-m', 'Overlap probe')
    tracked.write_text('local staged text\n')
    fixtures.git(repository, 'add', '--', tracked.name)
    tracked.write_text('local unstaged text\n')
    note.write_text('local untracked note\n')
    unrelated = repository / 'unrelated.txt'
    unrelated.write_text('unrelated local text\n')
    open_ui(driver, repository)
    driver.context_click('.commit-row.stash-row')
    driver.click_scrolled_text('.stash-context-menu button', 'Apply with staged-state options…', wait_for_ready=True)
    region = 'gk-stash-options-dialog [aria-label="Stash overlap review"]'
    driver.wait('return !!document.querySelector(' + json.dumps(region) + ')')
    before = checkout_footprint(fixtures, repository, (tracked.name, note.name, unrelated.name))
    driver.activate_visible_by_key(region + ' button', 'Check for overlapping files')
    driver.wait("""return ['Staged', 'Unstaged', 'Untracked'].every((name, i) => {
        const list = document.querySelector('gk-stash-options-dialog ul[aria-label="' + name + '"]');
        return list?.children.length === 1 && list.firstElementChild.textContent.trim() ===
          (i === 2 ? 'saved-note.txt' : 'fixture.txt');
    })""")
    driver.key('\ue00c')
    driver.wait("return !document.querySelector('gk-stash-options-dialog [role=dialog]')")
    assert checkout_footprint(fixtures, repository, (tracked.name, note.name, unrelated.name)) == before
    report['scenarios'].append('native-stash-overlap-check-shows-only-shared-paths-without-applying-or-changing-index')


def stash_pop_conflict_keeps_entry(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository('stash-pop-conflict', commits=2)
    file = repository / 'fixture.txt'
    file.write_text('saved version\n')
    fixtures.git(repository, 'stash', 'push', '-m', 'Conflicting saved change')
    oid = fixtures.git(repository, 'rev-parse', 'refs/stash')
    file.write_text('later committed version\n')
    fixtures.git(repository, 'commit', '-qam', 'Change the same line')
    head = fixtures.git(repository, 'rev-parse', 'HEAD')
    repo_id = open_ui(driver, repository)
    try:
        driver.invoke('pop_stash_entry', repoId=repo_id, reference='stash@{0}', expectedOid=oid)
    except RuntimeError as error:
        detail = json.loads(str(error))
        assert detail['kind'] == 'stashRestoreConflicts', detail
        assert 'Conflicted Files' in detail['hint'], detail
    else:
        raise AssertionError('Conflicting stash pop unexpectedly succeeded')
    assert fixtures.git(repository, 'rev-parse', 'refs/stash') == oid
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == head
    assert fixtures.git(repository, 'diff', '--name-only', '--diff-filter=U') == 'fixture.txt'
    assert not (repository / '.git/MERGE_HEAD').exists()
    report['scenarios'].append('native-stash-pop-conflict-keeps-object-and-unmerged-index-without-starting-a-merge')


def stash_review_workflows(driver, fixtures, report):
    from native_acceptance import open_ui

    stash_overlap_is_read_only(driver, fixtures, report)
    stash_pop_conflict_keeps_entry(driver, fixtures, report)
    repository = fixtures.repository('stash-review-workflows', commits=2)
    file = repository / 'fixture.txt'
    note = repository / 'untracked-note.txt'
    original = file.read_bytes()
    staged = b'Owned staged stash contents.\n'
    working = b'Owned staged and unstaged stash contents.\n'
    untracked = b'Owned untracked stash contents.\n'
    file.write_bytes(staged)
    fixtures.git(repository, 'add', 'fixture.txt')
    index_tree = fixtures.git(repository, 'write-tree')
    file.write_bytes(working)
    note.write_bytes(untracked)
    head = fixtures.git(repository, 'rev-parse', 'HEAD')
    config = (repository / '.git/config').read_bytes()
    marker = repository / '.git/stash-review-commit-attempted'
    hook = repository / '.git/hooks/pre-commit'
    hook.write_text('#!/bin/sh\nprintf attempted > "$(git rev-parse --git-path stash-review-commit-attempted)"\nexit 1\n')
    hook.chmod(0o700)
    modal = 'gk-stash-options-dialog [role=dialog]'
    draft = 'Stash reviews must not commit this draft'
    evidence = []

    def boot():
        open_ui(driver, repository)
        driver.wait("return !!document.querySelector('#commit-summary')")
        driver.script('''const field = document.querySelector('#commit-summary');
          field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));''', draft)

    def ready():
        driver.wait('return !!document.querySelector(' + json.dumps(modal) + ')')
        assert str(repository) in driver.script('return document.querySelector(arguments[0]).textContent', modal)

    def confirm(label):
        driver.click_visible(modal + ' footer .primary', label)
        driver.wait('return !document.querySelector(' + json.dumps(modal) + ')')

    def safe(action, branch):
        assert fixtures.git(repository, 'rev-parse', 'HEAD') == head
        assert fixtures.git(repository, 'branch', '--show-current') == branch
        assert (repository / '.git/config').read_bytes() == config
        assert not marker.exists(), 'Stash dialog attempted a normal commit'
        evidence.append({'action': action, 'head': head, 'branch': branch,
                         'indexTree': fixtures.git(repository, 'write-tree'),
                         'stashOids': fixtures.git(repository, 'stash', 'list', '--format=%H').splitlines(),
                         'commitAttempted': marker.exists()})
        report['scenarios'].append('native-reviewed-stash-' + action + '-retains-exact-saved-state-and-source')

    def reset_owned_fixture():
        # A test-only reset between independent restoration cases, never a UI retry.
        assert repository.resolve().is_relative_to(fixtures.root.resolve())
        fixtures.git(repository, 'reset', '--hard', 'HEAD')
        if note.exists():
            assert note.read_bytes() == untracked
            note.unlink()

    boot()
    before = checkout_footprint(fixtures, repository, ('fixture.txt', 'untracked-note.txt'))
    driver.script("""window.__ownedStashToolbarClicks = [];
      window.__ownedStashToolbarClickListener = event => {
        const item = event.target instanceof Element
          ? event.target.closest('#stash-options-menu button[role=menuitem]') : null;
        if (item) window.__ownedStashToolbarClicks.push({ trusted: event.isTrusted, target: event.target.tagName });
      };
      document.addEventListener('click', window.__ownedStashToolbarClickListener, true);""")
    driver.click_visible('[aria-label="Stash options"]')
    driver.click_visible('#stash-options-menu button[role=menuitem]', 'Stash with options…Choose which changes and files to save')
    report['stashToolbarClick'] = driver.script('''const clicks = window.__ownedStashToolbarClicks;
      document.removeEventListener('click', window.__ownedStashToolbarClickListener, true);
      return clicks;''')
    ready()
    driver.click_visible(modal + ' input[name=stashMessage]')
    driver.script('''const field = document.querySelector('[name=stashMessage]');
      field.value = 'Owned reviewed save'; field.dispatchEvent(new Event('input', { bubbles: true }));''')
    _chord(driver, '\ue007')
    _chord(driver, '\ue007', shift=True)
    _chord(driver, 'p')
    driver.request('POST', driver.path('execute/async'), {'script': '''
      const done = arguments[arguments.length - 1];
      requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
    ''', 'args': []})
    assert driver.script('return !!document.querySelector(arguments[0])', modal)
    assert not driver.script('return !!document.querySelector("gk-command-palette")')
    assert checkout_footprint(fixtures, repository, ('fixture.txt', 'untracked-note.txt')) == before
    confirm('Create stash')
    stash = fixtures.git(repository, 'rev-parse', 'refs/stash')
    assert fixtures.git(repository, 'rev-parse', stash + '^1') == head
    assert fixtures.git(repository, 'show', stash + '^2:fixture.txt') == staged.decode().strip()
    assert fixtures.git(repository, 'show', stash + ':fixture.txt') == working.decode().strip()
    assert fixtures.git(repository, 'show', stash + '^3:untracked-note.txt') == untracked.decode().strip()
    assert fixtures.git(repository, 'status', '--porcelain=v1') == ''
    assert file.read_bytes() == original and not note.exists()
    safe('save', 'main')

    driver.context_click('.commit-row.stash-row')
    driver.click_scrolled_text('.stash-context-menu button', 'Apply with staged-state options…', wait_for_ready=True)
    ready()
    confirm('Apply and keep stash')
    assert fixtures.git(repository, 'write-tree') == index_tree
    assert file.read_bytes() == working and note.read_bytes() == untracked
    assert fixtures.git(repository, 'rev-parse', 'refs/stash') == stash
    driver.click_visible('.wip-nav')
    driver.wait("return !!document.querySelector('#commit-summary')")
    assert driver.script('return document.querySelector(\'#commit-summary\').value') == draft
    safe('apply-index', 'main')

    reset_owned_fixture()
    boot()
    driver.click_visible('.commit-row.stash-row')
    driver.click_visible('.commit-panel .commit-file-list [aria-label="Open diff for fixture.txt"]')
    driver.click_scrolled_text('.commit-panel button', 'Apply selected stashed file…', wait_for_ready=True)
    ready()
    index_before_file = hashlib.sha256((repository / '.git/index').read_bytes()).hexdigest()
    confirm('Apply file and keep stash')
    assert file.read_bytes() == working and not note.exists()
    assert hashlib.sha256((repository / '.git/index').read_bytes()).hexdigest() == index_before_file
    assert fixtures.git(repository, 'rev-parse', 'refs/stash') == stash
    safe('apply-file', 'main')

    reset_owned_fixture()
    boot()
    driver.context_click('.commit-row.stash-row')
    driver.click_scrolled_text('.stash-context-menu button', 'Create branch from stash…', wait_for_ready=True)
    ready()
    driver.script('''const field = document.querySelector('[name=stashBranchName]');
      field.value = 'owned-stash-recovery'; field.dispatchEvent(new Event('input', { bubbles: true }));''')
    ignored_copy = b'Only copy of later ignored local contents.\n'
    saved_note = repository / 'saved-ignored-note.txt'
    (repository / '.git/info/exclude').write_text(f'/{note.name}\n/{saved_note.name}\n')
    note.write_bytes(ignored_copy)
    assert fixtures.git(repository, 'check-ignore', '--', note.name) == note.name
    before = checkout_footprint(fixtures, repository, (file.name, note.name))
    driver.click_visible(modal + ' footer .primary', 'Create branch and restore')
    expected = f"Ignored local contents at '{note.name}' obstruct restoring the selected stash."
    driver.wait(
        'return document.querySelector(' + json.dumps(modal + ' .error') + ')?.textContent.includes('
        + json.dumps(expected) + ')'
    )
    assert checkout_footprint(fixtures, repository, (file.name, note.name)) == before
    assert note.read_bytes() == ignored_copy
    note.rename(saved_note)
    confirm('Create branch and restore')
    assert fixtures.git(repository, 'write-tree') == index_tree
    assert file.read_bytes() == working and note.read_bytes() == untracked
    assert saved_note.read_bytes() == ignored_copy
    assert fixtures.git(repository, 'rev-parse', 'refs/stash') == stash
    report['scenarios'].append('native-stash-branch-refuses-ignored-obstruction-before-creating-branch')
    safe('branch', 'owned-stash-recovery')

    (repository / '.git/info/exclude').write_text(f'/{saved_note.name}\n')
    driver.context_click('[aria-label="Local branch main"]')
    driver.click_scrolled_text('.graph-action-menu button', 'Stash changes and checkout…', wait_for_ready=True)
    ready()
    confirm('Stash and checkout')
    assert fixtures.git(repository, 'status', '--porcelain=v1') == ''
    assert file.read_bytes() == original and not note.exists()
    stashes = fixtures.git(repository, 'stash', 'list', '--format=%H').splitlines()
    assert len(stashes) == 2 and stashes[1] == stash
    assert fixtures.git(repository, 'show', stashes[0] + '^2:fixture.txt') == staged.decode().strip()
    assert fixtures.git(repository, 'show', stashes[0] + ':fixture.txt') == working.decode().strip()
    assert fixtures.git(repository, 'show', stashes[0] + '^3:untracked-note.txt') == untracked.decode().strip()
    safe('switch', 'main')
    report['stashReviewWorkflows'] = {'source': str(repository), 'networkRemoteUsed': False,
        'originalHead': head, 'originalIndexTree': index_tree, 'reviewedStash': stash, 'actions': evidence}

    inline = fixtures.repository('inline-stash-keyboard', commits=2)
    inline_file = inline / 'fixture.txt'
    inline_note = inline / 'untracked-note.txt'
    inline_base = inline_file.read_bytes()
    inline_staged = b'Owned inline staged contents.\n'
    inline_working = b'Owned inline staged and unstaged contents.\n'
    inline_untracked = b'Owned inline untracked contents.\n'
    inline_file.write_bytes(inline_staged)
    fixtures.git(inline, 'add', 'fixture.txt')
    inline_index_tree = fixtures.git(inline, 'write-tree')
    inline_file.write_bytes(inline_working)
    inline_note.write_bytes(inline_untracked)
    working_oid = fixtures.git(inline, 'hash-object', '--stdin', input=inline_working)
    untracked_oid = fixtures.git(inline, 'hash-object', '--stdin', input=inline_untracked)
    inline_marker = inline / '.git/inline-stash-commit-attempted'
    inline_hook = inline / '.git/hooks/pre-commit'
    inline_hook.write_text('#!/bin/sh\nprintf attempted > "$(git rev-parse --git-path inline-stash-commit-attempted)"\nexit 1\n')
    inline_hook.chmod(0o700)
    inline_repo_id = open_ui(driver, inline)
    driver.wait("return !!document.querySelector('#commit-summary')")
    driver.script('''const field = document.querySelector('#commit-summary');
      field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));''', draft)
    driver.click_visible('input[aria-label="Stash message"]')
    inline_message = 'Owned inline keyboard save'
    driver.script('''const field = document.querySelector('input[aria-label="Stash message"]');
      field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));''', inline_message)
    inline_before = checkout_footprint(fixtures, inline, ('fixture.txt', 'untracked-note.txt'))
    _chord(driver, '\ue007')
    _chord(driver, '\ue007', shift=True)
    driver.request('POST', driver.path('execute/async'), {'script': '''
      const done = arguments[arguments.length - 1];
      requestAnimationFrame(() => requestAnimationFrame(() => done(true)));
    ''', 'args': []})
    assert checkout_footprint(fixtures, inline, ('fixture.txt', 'untracked-note.txt')) == inline_before
    assert not inline_marker.exists()
    assert driver.script("return document.querySelector('#commit-summary').value") == draft
    report['scenarios'].append('native-inline-stash-modifier-enter-preserves-dirty-state-and-commit-draft')

    # The same focused control must retain its explicit plain-Enter action.
    driver.key('\ue007')
    driver.wait('return document.querySelector(".activity-status")?.textContent.includes(' + json.dumps('Stash “' + inline_message + '” created') + ')')
    inline_stash = fixtures.git(inline, 'rev-parse', 'refs/stash')
    assert fixtures.git(inline, 'rev-parse', inline_stash + '^1') == inline_before['head']
    assert fixtures.git(inline, 'rev-parse', inline_stash + '^2^{tree}') == inline_index_tree
    assert fixtures.git(inline, 'rev-parse', inline_stash + ':fixture.txt') == working_oid
    assert fixtures.git(inline, 'rev-parse', inline_stash + '^3:untracked-note.txt') == untracked_oid
    assert inline_message in fixtures.git(inline, 'log', '-1', '--format=%s', 'refs/stash')
    assert fixtures.git(inline, 'rev-parse', 'HEAD') == inline_before['head']
    assert fixtures.git(inline, 'branch', '--show-current') == inline_before['branch']
    assert fixtures.git(inline, 'status', '--porcelain=v1') == ''
    assert hashlib.sha256((inline / '.git/config').read_bytes()).hexdigest() == inline_before['configSha256']
    assert inline_file.read_bytes() == inline_base and not inline_note.exists()
    assert not inline_marker.exists()
    assert driver.script("return document.querySelector('#commit-summary').value") == draft
    report['scenarios'].append('native-inline-stash-plain-enter-saves-exact-index-working-and-untracked-objects-once')
    report['inlineStashKeyboard'] = {'source': str(inline), 'before': inline_before,
        'savedStash': inline_stash, 'savedIndexTree': inline_index_tree,
        'savedWorkingBlob': working_oid, 'savedUntrackedBlob': untracked_oid,
        'commitAttempted': inline_marker.exists()}
    return inline, inline_repo_id
