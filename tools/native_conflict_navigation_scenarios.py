"""Installed conflict navigation and reviewed conflict resolution."""
import json
import subprocess

from native_worktree_scenarios import checkout_footprint


def conflict_reuse_preferences(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository('owned-conflict-reuse', commits=2)
    fixtures.git(repository, 'config', '--local', 'rerere.autoupdate', 'false')
    (repository / 'fixture.txt').write_text('staged\n')
    fixtures.git(repository, 'add', 'fixture.txt')
    (repository / 'fixture.txt').write_text('unstaged\n')
    repo_id = open_ui(driver, repository)
    panel = 'gk-conflict-reuse-preferences'
    review = f'{panel} [aria-label="Review conflict resolution reuse"]'
    config = repository / '.git/config'
    index = repository / '.git/index'
    before_index = index.read_bytes()
    before_head = fixtures.git(repository, 'rev-parse', 'HEAD')
    driver.click_visible('[aria-label="Preferences"]')
    driver.click_visible('#preferences-tab-git')
    before_config = config.read_bytes()
    driver.click_scrolled_text(f'{panel} button', 'Review enabling reuse', wait_for_ready=True)
    driver.wait(f'return document.activeElement === document.querySelector({json.dumps(review)})')
    driver.key('\ue00c')  # Escape
    driver.wait("return document.activeElement?.textContent.trim() === 'Review enabling reuse'")
    assert config.read_bytes() == before_config
    report['scenarios'].append('native-rerere-cancel-restores-focus-without-writing-config')

    driver.click_scrolled_text(f'{panel} button', 'Review enabling reuse', wait_for_ready=True)
    driver.wait(f'return !!document.querySelector({json.dumps(review)})')
    fixtures.git(repository, 'config', '--local', 'khronos.fixture', 'external change')
    changed = config.read_bytes()
    driver.click_scrolled_text(f'{review} button', 'Apply local setting', wait_for_ready=True)
    driver.wait(f'''return document.querySelector('{panel} [role="alert"]')
        ?.textContent.includes('changed after review')''')
    assert config.read_bytes() == changed
    report['scenarios'].append('native-rerere-rejects-stale-config-without-overwriting-external-edit')

    for action, expected in [('enabling', 'true'), ('disabling', 'false')]:
        driver.click_scrolled_text(f'{panel} button', f'Review {action} reuse', wait_for_ready=True)
        driver.click_scrolled_text(f'{review} button', 'Apply local setting', wait_for_ready=True)
        receipt = 'enabled' if expected == 'true' else 'disabled'
        driver.wait(f'''return document.querySelector('{panel} [role="status"]')
            ?.textContent.includes('Conflict resolution reuse {receipt}.')''')
        assert fixtures.git(repository, 'config', '--local', '--get', 'rerere.enabled') == expected
    assert fixtures.git(repository, 'config', '--local', '--get', 'rerere.autoupdate') == 'false'
    assert fixtures.git(repository, 'config', '--local', '--get', 'khronos.fixture') == 'external change'
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == before_head
    assert index.read_bytes() == before_index
    assert (repository / 'fixture.txt').read_bytes() == b'unstaged\n'
    assert not (repository / '.git/rr-cache').exists()
    report['scenarios'].append('native-rerere-writes-only-reviewed-local-policy')

    fixtures.git(repository, 'config', '--local', 'rerere.autoupdate', 'true')
    driver.click_scrolled_text(f'{panel} button', 'Review turning off automatic staging', wait_for_ready=True)
    driver.wait(f'return document.activeElement === document.querySelector({json.dumps(review)})')
    assert 'Automatic staging: Enabled → Disabled' in driver.script(
        'return document.activeElement.textContent')
    assert fixtures.git(repository, 'config', '--local', '--get', 'rerere.autoupdate') == 'true'
    driver.click_scrolled_text(f'{review} button', 'Apply local setting', wait_for_ready=True)
    driver.wait(f'''return document.querySelector('{panel} [role="status"]')
        ?.textContent.includes('Automatic staging for reused resolutions is off')''')
    assert fixtures.git(repository, 'config', '--local', '--get', 'rerere.autoupdate') == 'false'
    assert fixtures.git(repository, 'config', '--local', '--get', 'rerere.enabled') == 'false'
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == before_head
    assert index.read_bytes() == before_index
    assert (repository / 'fixture.txt').read_bytes() == b'unstaged\n'
    assert not (repository / '.git/rr-cache').exists()
    report['scenarios'].append('native-rerere-turns-off-autostaging-without-changing-reuse-or-git-state')
    return repository, repo_id


def _focus_with_tab(driver, selector, text=None, limit=90):
    """Use only a bounded native Tab sequence; retain the visited labels on failure."""
    focus = """const active = document.activeElement;
      return { matched: active?.matches(arguments[0])
        && (arguments[1] === null || active.textContent.trim() === arguments[1]),
        label: active?.getAttribute('aria-label') || active?.title
          || active?.textContent.trim().slice(0, 100) };"""
    labels = []
    for _ in range(limit):
        result = driver.script(focus, selector, text)
        if result['matched']:
            return result['label']
        labels.append(result['label'])
        driver.key('\ue004')
    raise AssertionError(f'Native Tab did not reach {selector} {text!r}; visited {labels!r}')


def conflict_navigation(driver, fixtures, report, *, verify_copy_draft=False):
    from native_acceptance import open_ui

    repository = fixtures.repository('owned-conflict-navigation', commits=3)
    for path in ('output.txt', 'current.txt', 'deleted.txt'):
        (repository / path).write_text(f'base {path}\n')
    rename_base = 'root\nalpha\nbeta\ngamma\ndelta\nepsilon\n'
    (repository / 'rename-source.txt').write_text(rename_base)
    (repository / 'binary.dat').write_bytes(b'\0base binary\n')
    fixtures.git(repository, 'add', 'output.txt', 'current.txt', 'deleted.txt', 'binary.dat', 'rename-source.txt')
    fixtures.git(repository, 'commit', '-qm', 'Add conflict-resolution fixtures')
    submodule_source = fixtures.repository('owned-conflict-submodule-source', commits=1)
    submodule_base = fixtures.git(submodule_source, 'rev-parse', 'HEAD')
    fixtures.git(submodule_source, 'checkout', '-qb', 'submodule-side', submodule_base)
    (submodule_source / 'fixture.txt').write_text('side submodule commit\n')
    fixtures.git(submodule_source, 'add', 'fixture.txt')
    fixtures.git(submodule_source, 'commit', '-qm', 'Side submodule commit')
    submodule_side = fixtures.git(submodule_source, 'rev-parse', 'HEAD')
    fixtures.git(submodule_source, 'checkout', '-q', 'main')
    (submodule_source / 'fixture.txt').write_text('main submodule commit\n')
    fixtures.git(submodule_source, 'add', 'fixture.txt')
    fixtures.git(submodule_source, 'commit', '-qm', 'Main submodule commit')
    submodule_main = fixtures.git(submodule_source, 'rev-parse', 'HEAD')
    fixtures.git(repository, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q',
                  str(submodule_source), 'vendor/module')
    submodule_path = repository / 'vendor/module'
    fixtures.git(submodule_path, 'checkout', submodule_base)
    fixtures.git(repository, 'add', 'vendor/module')
    fixtures.git(repository, 'commit', '-qm', 'Add submodule conflict fixture')
    head = fixtures.git(repository, 'rev-parse', 'HEAD')
    for branch, contents in (('owned-side', 'side edit'), ('main', 'main edit')):
        if branch == 'owned-side':
            fixtures.git(repository, 'checkout', '-qb', branch, head)
        else:
            fixtures.git(repository, 'checkout', '-q', branch)
        for path in ('fixture.txt', 'output.txt', 'current.txt'):
            (repository / path).write_text(f'{contents} {path}\n')
        if branch == 'owned-side':
            fixtures.git(repository, 'mv', 'rename-source.txt', 'renamed-side.txt')
            (repository / 'renamed-side.txt').write_text('root\nSIDE\nbeta\ngamma\ndelta\nepsilon\n')
        else:
            (repository / 'rename-source.txt').write_text('root\nMAIN\nbeta\ngamma\ndelta\nepsilon\n')
        if branch == 'owned-side':
            (repository / 'deleted.txt').unlink()
            fixtures.git(submodule_path, 'checkout', submodule_side)
        else:
            (repository / 'deleted.txt').write_text('main modified deleted.txt\n')
            fixtures.git(submodule_path, 'checkout', submodule_base)
            fixtures.git(submodule_path, 'checkout', submodule_main)
        (repository / 'binary.dat').write_bytes(b'\0' + contents.encode() + b' binary\n')
        fixtures.git(repository, 'add', '-A')
        fixtures.git(repository, 'commit', '-qm', contents)
    merge = subprocess.run(['git', '-C', str(repository), 'merge', '--no-commit', 'owned-side'],
                           capture_output=True, env=fixtures.env, timeout=15)
    assert merge.returncode == 1, (merge.stdout, merge.stderr)
    assert set(fixtures.git(repository, 'diff', '--name-only', '--diff-filter=U').splitlines()) == {
        'binary.dat', 'current.txt', 'deleted.txt', 'fixture.txt', 'output.txt',
        'renamed-side.txt', 'vendor/module'}
    before = checkout_footprint(fixtures, repository)
    merge_head = (repository / '.git/MERGE_HEAD').read_bytes()
    repo_id = open_ui(driver, repository)
    row = f'[data-commit-oid="{before["head"]}"] .commit-main'
    driver.wait(f'return !!document.querySelector({json.dumps(row)})')
    driver.click_visible(row)
    driver.wait("return document.querySelector('#repository-commit-panel')?.getAttribute('aria-label') === 'Commit inspector'")
    driver.click_scrolled_text('.conflict-navigation button', 'Show conflicted files', wait_for_ready=True)
    driver.wait("""return document.activeElement?.textContent.trim() === 'Conflicted Files (7)'
        && document.activeElement?.getAttribute('aria-expanded') === 'true'
        && !!document.querySelector('[title="Open Merge Tool for fixture.txt"]')
        && !!document.querySelector('[title="Open Merge Tool for output.txt"]')
        && !!document.querySelector('[title="Open Merge Tool for current.txt"]')
        && !!document.querySelector('[title="Open Merge Tool for deleted.txt"]')
        && !!document.querySelector('[title="Open Merge Tool for binary.dat"]')
        && !!document.querySelector('[title="Open Merge Tool for renamed-side.txt"]')
        && !!document.querySelector('[title="Open Merge Tool for vendor/module"]')""")
    assert checkout_footprint(fixtures, repository) == before
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    report['scenarios'].append('native-show-conflicted-files-opens-and-focuses-the-list-without-changing-merge-state')

    # Exercise the packaged resolution UI, not only the native command. Choosing
    # Incoming must stage exactly that side and preserve the in-progress merge.
    driver.click_scrolled_text('[title="Open Merge Tool for fixture.txt"]', 'fixture.txt', wait_for_ready=True)
    driver.wait("return document.querySelector('[aria-label=\"Merge conflict editor\"]')?.textContent.includes('side edit')")
    fixtures.git(repository, 'config', 'rerere.enabled', 'true')
    fixtures.git(repository, 'config', 'rerere.autoupdate', 'true')
    config_before = (repository / '.git/config').read_bytes()
    index_before = (repository / '.git/index').read_bytes()
    output_before = (repository / 'fixture.txt').read_bytes()
    driver.click_scrolled_text('gk-conflict-editor button', 'Check resolution reuse settings', wait_for_ready=True)
    driver.wait("""return document.querySelector('gk-conflict-editor .merge-reuse-feedback')
        ?.textContent.includes('Git can stage a reused resolution automatically.')""")
    assert (repository / '.git/config').read_bytes() == config_before
    assert (repository / '.git/index').read_bytes() == index_before
    assert (repository / 'fixture.txt').read_bytes() == output_before
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    assert not (repository / '.git/rr-cache').exists()
    fixtures.git(repository, 'config', '--unset', 'rerere.autoupdate')
    fixtures.git(repository, 'config', '--unset', 'rerere.enabled')
    report['scenarios'].append('native-merge-tool-reuse-settings-inspection-does-not-create-a-cache-or-stage')

    driver.click_scrolled_text('gk-conflict-editor footer button', 'Take Incoming', wait_for_ready=True)
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    assert (repository / 'fixture.txt').read_text() == 'side edit fixture.txt\n'
    assert set(fixtures.git(repository, 'diff', '--name-only', '--diff-filter=U').splitlines()) == {
        'binary.dat', 'current.txt', 'deleted.txt', 'output.txt', 'renamed-side.txt', 'vendor/module'}
    assert fixtures.git(repository, 'show', ':fixture.txt') == 'side edit fixture.txt'
    report['scenarios'].append('native-merge-tool-takes-incoming-and-stages-exact-resolution')
    driver.wait("""return document.activeElement?.matches('.conflict-section .open-merge-tool')
        && document.querySelector('.merge-progress button.continue')?.disabled""")
    report['scenarios'].append('native-merge-resolution-focuses-a-remaining-conflict-without-continuing')

    driver.click_scrolled_text('[title="Open Merge Tool for renamed-side.txt"]', 'renamed-side.txt', wait_for_ready=True)
    driver.wait("return document.querySelector('[aria-label=\"Merge conflict editor\"]')?.textContent.includes('SIDE')")
    driver.click_scrolled_text('gk-conflict-editor footer button', 'Take Incoming', wait_for_ready=True)
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    assert not (repository / 'rename-source.txt').exists()
    expected_renamed = 'root\nSIDE\nbeta\ngamma\ndelta\nepsilon\n'
    assert (repository / 'renamed-side.txt').read_text() == expected_renamed
    assert fixtures.git(repository, 'show', ':renamed-side.txt') == expected_renamed.rstrip()
    report['scenarios'].append('native-merge-tool-resolves-rename-modify-conflict-at-destination-path')

    driver.click_scrolled_text('[title="Open Merge Tool for current.txt"]', 'current.txt', wait_for_ready=True)
    driver.wait("return document.querySelector('[aria-label=\"Merge conflict editor\"]')?.textContent.includes('main edit current.txt')")
    driver.click_scrolled_text('gk-conflict-editor footer button', 'Take Current', wait_for_ready=True)
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    assert (repository / 'current.txt').read_text() == 'main edit current.txt\n'
    assert fixtures.git(repository, 'show', ':current.txt') == 'main edit current.txt'
    report['scenarios'].append('native-merge-tool-takes-current-and-stages-exact-resolution')

    output_opener = '[title="Open Merge Tool for output.txt"]'
    editor = 'gk-conflict-editor'
    close_editor = editor + ' [aria-label="Close conflict editor"]'
    _focus_with_tab(driver, output_opener)
    driver.key('\ue007')
    driver.wait(f"return document.activeElement?.matches({close_editor!r})")
    driver.wait("return document.querySelector('gk-conflict-editor textarea[aria-label=\"Resolved output for output.txt\"]')?.value.includes('side edit output.txt')")
    draft_before = checkout_footprint(fixtures, repository, ('output.txt',))
    reviewed = driver.invoke('inspect_conflict', repoId=repo_id, path='output.txt')
    try:
        driver.invoke('resolve_conflict', repoId=repo_id, path='output.txt',
                      resolution='output', output=reviewed['output'], expectedState=reviewed['state'])
    except RuntimeError as error:
        assert json.loads(str(error))['kind'] == 'unresolvedConflictMarkers', error
    else:
        raise AssertionError('The native command accepted output still containing conflict markers')
    assert checkout_footprint(fixtures, repository, ('output.txt',)) == draft_before
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    report['scenarios'].append('native-merge-tool-refuses-to-stage-markers-without-changing-the-file')
    _focus_with_tab(driver, editor + ' button', 'Common ancestor')
    driver.key('\ue007')
    driver.wait("""return document.querySelector('gk-conflict-editor .base-preview')?.textContent === 'base output.txt\\n'""")
    block_action = 'gk-conflict-editor button[aria-label="Keep both for this block"]'
    _focus_with_tab(driver, block_action)
    driver.key('\ue007')
    driver.wait("""return document.querySelector('gk-conflict-editor textarea')?.value === 'main edit output.txt\\nside edit output.txt\\n'""")
    assert checkout_footprint(fixtures, repository, ('output.txt',)) == draft_before
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    report['scenarios'].append('native-common-ancestor-and-both-block-choice-edit-only-the-draft')
    _focus_with_tab(driver, editor + ' textarea[aria-label="Resolved output for output.txt"]')
    driver.key('a', modifiers=('\ue009',))
    for character in 'manually reconciled output':
        driver.key(character)
    driver.key('\ue007')
    driver.wait("return document.querySelector('gk-conflict-editor textarea')?.value === 'manually reconciled output\\n'")
    if verify_copy_draft:
        copy_before = checkout_footprint(fixtures, repository, ('output.txt',))
        driver.click_scrolled_text('gk-conflict-editor .merge-output header button', 'Copy draft', wait_for_ready=True)
        driver.wait("return document.querySelector('.merge-draft-copy-feedback')?.textContent.trim() === 'Copied merge draft.'")
        driver.script("""
          const target = document.createElement('textarea');
          target.id = 'owned-merge-draft-paste';
          target.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483647';
          document.querySelector('gk-conflict-editor .merge-tool').append(target);
          target.focus();
        """)
        try:
            driver.key('v', modifiers=('\ue009',))
            expected = json.dumps('manually reconciled output\n')
            driver.wait("return document.querySelector('#owned-merge-draft-paste')?.value === " + expected)
        finally:
            driver.script("document.querySelector('#owned-merge-draft-paste')?.remove()")
        assert checkout_footprint(fixtures, repository, ('output.txt',)) == copy_before
        assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
        report['scenarios'].append('native-merge-draft-copies-exact-output-without-resolving')
    unmerged = fixtures.git(repository, 'ls-files', '--unmerged', '--', 'output.txt')
    _focus_with_tab(driver, editor + ' footer button', 'Save Draft')
    driver.key('\ue007')
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    assert (repository / 'output.txt').read_text() == 'manually reconciled output\n'
    assert fixtures.git(repository, 'ls-files', '--unmerged', '--', 'output.txt') == unmerged
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    draft_after = checkout_footprint(fixtures, repository, ('output.txt',))
    for field in ('head', 'branch', 'references', 'indexSha256', 'configSha256'):
        assert draft_after[field] == draft_before[field], 'Save Draft changed ' + field
    driver.wait(f"return document.activeElement?.matches({output_opener!r})")
    report['scenarios'].append('native-merge-tool-saves-draft-without-resolving')
    driver.key('\ue007')  # Reopen the exact conflict from restored focus, with no pointer.
    driver.wait(f"return document.activeElement?.matches({close_editor!r})")
    driver.wait("""return document.querySelector('gk-conflict-editor textarea')?.value === 'manually reconciled output\\n'""")
    _focus_with_tab(driver, editor + ' footer button', 'Save Output & Mark Resolved')
    driver.key('\ue007')
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    assert (repository / 'output.txt').read_text() == 'manually reconciled output\n'
    assert fixtures.git(repository, 'show', ':output.txt') == 'manually reconciled output'
    assert not fixtures.git(repository, 'ls-files', '--unmerged', '--', 'output.txt')
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    assert fixtures.git(repository, 'rev-parse', 'HEAD') == before['head']
    driver.wait("return document.activeElement?.matches('.conflict-section .open-merge-tool')")
    remaining = fixtures.git(repository, 'diff', '--name-only', '--diff-filter=U').splitlines()
    focused_row = driver.script('''return document.activeElement.closest('.file-row')
      ?.querySelector('.file-name-button')?.title''')
    assert focused_row in [f'Open Merge Tool for {path}' for path in remaining], focused_row
    report['mergeToolKeyboard'] = {
        'draftIndexUnchanged': draft_after['indexSha256'] == draft_before['indexSha256'],
        'draftReturnedTo': 'output.txt',
        'resolutionFocus': focused_row,
        'remainingUnmerged': remaining,
    }
    report['scenarios'].append('native-merge-tool-saves-edited-output-and-stages-resolution')
    report['scenarios'].append('native-merge-tool-keyboard-draft-and-separate-stage-with-focus-restoration')

    driver.click_scrolled_text('[title="Open Merge Tool for vendor/module"]', 'vendor/module', wait_for_ready=True)
    driver.wait("return document.querySelector('[aria-label=\"Merge conflict editor\"]')?.textContent.includes('Submodule commit conflict')")
    submodule_head_before = fixtures.git(submodule_path, 'rev-parse', 'HEAD')
    submodule_status_before = fixtures.git(submodule_path, 'status', '--porcelain=v1')
    driver.click_scrolled_text('gk-conflict-editor footer button', 'Keep Incoming Commit', wait_for_ready=True)
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    submodule_index = fixtures.git(repository, 'ls-files', '--stage', '--', 'vendor/module')
    assert submodule_index.startswith(f'160000 {submodule_side} 0\tvendor/module')
    assert fixtures.git(submodule_path, 'rev-parse', 'HEAD') == submodule_head_before == submodule_main
    assert fixtures.git(submodule_path, 'status', '--porcelain=v1') == submodule_status_before
    report['scenarios'].append('native-merge-tool-selects-submodule-gitlink-without-touching-submodule-worktree')

    driver.click_scrolled_text('[title="Open Merge Tool for deleted.txt"]', 'deleted.txt', wait_for_ready=True)
    driver.wait("return document.querySelector('[aria-label=\"Merge conflict editor\"]')?.textContent.includes('Accept incoming deletion')")
    driver.click_scrolled_text('gk-conflict-editor footer button', 'Accept incoming deletion', wait_for_ready=True)
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    assert not (repository / 'deleted.txt').exists()
    assert fixtures.git(repository, 'ls-files', '--stage', '--', 'deleted.txt') == ''
    report['scenarios'].append('native-merge-tool-accepts-deleted-side-and-stages-removal')

    driver.click_scrolled_text('[title="Open Merge Tool for binary.dat"]', 'binary.dat', wait_for_ready=True)
    driver.wait("return document.querySelector('[aria-label=\"Merge conflict editor\"]')?.textContent.includes('Binary file conflict')")
    driver.click_scrolled_text('gk-conflict-editor footer button', 'Take Incoming', wait_for_ready=True)
    driver.wait("return !document.querySelector('[aria-label=\"Merge conflict editor\"]')")
    expected_binary = b'\0side edit binary\n'
    assert (repository / 'binary.dat').read_bytes() == expected_binary
    staged_binary = subprocess.run(['git', '-C', str(repository), 'show', ':binary.dat'],
                                   capture_output=True, env=fixtures.env, check=True, timeout=10).stdout
    assert staged_binary == expected_binary
    assert fixtures.git(repository, 'diff', '--name-only', '--diff-filter=U') == ''
    assert (repository / '.git/MERGE_HEAD').read_bytes() == merge_head
    report['scenarios'].append('native-merge-tool-resolves-binary-and-delete-modify-conflicts')
    driver.wait("""return document.activeElement?.matches('.staged-section .file-section-toggle')
        && document.querySelector('.merge-progress button.continue')?.disabled === false""")
    report['scenarios'].append('native-last-conflict-focuses-staged-files-before-explicit-continue')

    resolved_tree = fixtures.git(repository, 'write-tree')
    driver.click_scrolled_text('.merge-progress button.continue', 'Continue', wait_for_ready=True)
    driver.wait("return !document.querySelector('.merge-progress') && "
                "document.querySelector('.activity-status')?.textContent.includes('Merge complete')")
    assert not (repository / '.git/MERGE_HEAD').exists()
    assert fixtures.git(repository, 'symbolic-ref', 'HEAD') == 'refs/heads/main'
    parents = fixtures.git(repository, 'show', '-s', '--format=%P', 'HEAD').split()
    assert parents == [before['head'], merge_head.decode('ascii').strip()], parents
    assert fixtures.git(repository, 'rev-parse', 'HEAD^{tree}') == resolved_tree
    assert fixtures.git(repository, 'rev-parse', 'owned-side') == parents[1]
    assert fixtures.git(submodule_path, 'rev-parse', 'HEAD') == submodule_head_before
    assert fixtures.git(submodule_path, 'status', '--porcelain=v1') == submodule_status_before
    report['scenarios'].append('native-continue-merge-commits-exact-resolved-tree-with-both-parents')
    return repository, repo_id
