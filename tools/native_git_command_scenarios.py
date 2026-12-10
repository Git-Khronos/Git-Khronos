"""Check actual packaged command bindings against disposable Git repositories."""
from uuid import uuid4


def git_command_workflows(driver, fixtures, report, *, keyboard_ui=False):
    from native_acceptance import open_ui

    repo = fixtures.repository('command-workflows', commits=3)
    fixtures.git(repo, 'config', 'user.name', 'Notes tester')
    fixtures.git(repo, 'config', 'user.email', 'notes@example.test')
    oid = fixtures.git(repo, 'rev-parse', 'HEAD')
    fixtures.git(repo, 'tag', 'candidate', 'HEAD~1')
    (repo / 'fixture.txt').write_text('staged version\n')
    fixtures.git(repo, 'add', '--', 'fixture.txt')
    (repo / 'fixture.txt').write_text('draft\nunique search result\n')
    owner = open_ui(driver, repo)
    call = lambda command, **args: driver.invoke(command, repoId=owner, **args)
    fixtures.git(repo, 'config', '--global', '--add', 'scalar.repo', str(repo))
    assert driver.invoke('list_scalar_registrations') == [str(repo)]
    before = fixtures.git(repo, 'status', '--porcelain')
    preview = call('preview_history_drop', tip=oid, oid=oid)
    assert '0 later' in preview['summary'] and '1 file changed' in preview['summary']
    assert preview['paths'] == [{'change': 'Modified', 'path': 'fixture.txt'}] and not preview['pathsTruncated']
    assert fixtures.git(repo, 'rev-parse', 'HEAD') == oid and fixtures.git(repo, 'status', '--porcelain') == before
    report['scenarios'].append('package-scalar-list-and-isolated-history-drop')

    hits = call('search_repository_content', query='unique search result', operationId=str(uuid4()))
    assert hits == {'truncated': False, 'matches': [{'path': 'fixture.txt', 'line': 2, 'text': 'unique search result'}]}
    assert call('describe_commit', oid=oid).startswith('candidate-1-g')
    counts = call('summarize_contributors', tip=oid, base=fixtures.git(repo, 'rev-parse', 'HEAD~2'))
    assert counts['contributors'] == [{'name': 'Native Fixture', 'commits': 2}]
    report['scenarios'].append('package-search-description-and-contributor-range')

    if keyboard_ui:
        git_command_keyboard_ui(driver, fixtures, repo, oid, report)

    note = call('review_commit_note', oid=oid)
    assert note['text'] is None
    call('save_commit_note', review=note, text='Packaged note')
    assert fixtures.git(repo, 'notes', 'show', oid) == 'Packaged note'
    call('save_commit_note', review=call('review_commit_note', oid=oid), text=None)
    assert call('review_commit_note', oid=oid)['text'] is None
    report['scenarios'].append('package-add-read-and-remove-local-note')

    move = call('review_repository_file_move', source='fixture.txt', destination='renamed.txt', head=oid, branch='main')
    result = call('move_repository_file', review=move)
    assert result['refreshError'] is None and result['snapshot']['id'] == owner
    call('collect_repository_objects', reviewedPath=str(repo))
    assert fixtures.git(repo, 'show', ':renamed.txt') == 'staged version'
    assert (repo / 'renamed.txt').read_text() == 'draft\nunique search result\n'
    assert not (repo / 'fixture.txt').exists()
    assert fixtures.git(repo, 'rev-parse', 'HEAD') == oid
    report['scenarios'].append('package-move-and-collect-preserve-index-working-file-and-head')

    fixtures.git(repo, 'config', 'uploadpack.allowFilter', 'true')
    partial = fixtures.root / 'partial-workflows'
    fixtures.git(repo, 'clone', '--filter=blob:none', repo.as_uri(), str(partial))
    owner = open_ui(driver, partial)
    missing = lambda: any(line.startswith('?') for line in fixtures.git(partial, 'rev-list', '--objects', 'HEAD', '--missing=print').splitlines())
    assert missing()
    plan = call('review_backfill')
    assert plan['tip'] == oid and plan['remotes'] == ['origin'] and missing()
    call('download_promised_objects', review=plan, operationId=str(uuid4()))
    assert not missing() and fixtures.git(partial, 'rev-parse', 'HEAD') == oid
    report['scenarios'].append('package-backfill-fetches-only-after-confirmation')
    return partial, owner


def git_command_keyboard_ui(driver, fixtures, repo, oid, report):
    """Use trusted WebDriver key input; never dispatch write IPC from a test control."""
    before = fixtures.git(repo, 'status', '--porcelain')
    row_button = f'.commit-row[data-commit-oid="{oid}"] [aria-haspopup="menu"][aria-label^="Commit actions for"]'
    driver.activate_visible_by_key(row_button)
    driver.activate_visible_by_key('.graph-action-menu [role="menuitem"]', 'Preview dropping this commit')
    driver.wait("""return document.querySelector('#commit-drop-preview[open]')?.contains(document.activeElement)
      && document.activeElement?.textContent.trim() === 'Close preview'""")
    driver.wait("""return document.querySelector('#commit-drop-preview[open]')?.textContent.includes('fixture.txt')""")
    driver.key('\ue00c')
    driver.wait("""return !document.querySelector('#commit-drop-preview[open]')
      && document.activeElement?.textContent.trim() === 'Preview dropping this commit'""")
    driver.key('\ue00c')
    driver.wait("return !document.querySelector('.graph-action-menu') && document.activeElement?.matches(" + repr(row_button) + ")")
    report['scenarios'].append('package-keyboard-drop-preview-escapes-one-layer-at-a-time')

    driver.click_visible('[aria-label="Command palette"]')
    driver.wait("""return document.activeElement?.matches('[role=combobox][aria-label="Search commands"]')""")
    for character in 'git grep':
        driver.key(character)
    driver.key('\ue007')
    field = 'gk-workspace-center form[aria-label="Repository contents"] input[type=search]'
    driver.wait("return document.activeElement?.matches(" + repr(field) + ")")
    assert not driver.script("return !!document.querySelector('gk-workspace-center .file-tools')")
    for character in 'unique':
        driver.key(character)
    assert not driver.script("return !!document.querySelector('gk-workspace-center [aria-label=\"Matching lines\"] li')")
    driver.key('\ue007')
    driver.wait("""return document.querySelector('gk-workspace-center [aria-label="Matching lines"] mark')?.textContent === 'unique'""")
    driver.activate_visible_by_key('gk-workspace-center button', 'Clear search')
    driver.wait("return document.activeElement?.matches(" + repr(field) + ") && document.activeElement.value === ''")
    assert not driver.script("return !!document.querySelector('gk-workspace-center [aria-label=\"Matching lines\"] li')")
    driver.activate_visible_by_key('gk-workspace-center button', 'Browse repository files')
    driver.wait("""return document.activeElement?.matches('gk-workspace-center .file-tools input[type=search]')""")
    driver.key('\ue00c')
    driver.wait("return !document.querySelector('gk-workspace-center')")
    assert fixtures.git(repo, 'rev-parse', 'HEAD') == oid and fixtures.git(repo, 'status', '--porcelain') == before
    report['scenarios'].append('package-keyboard-search-highlight-and-clear-restore-focus')
