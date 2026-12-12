"""Gate native reviewed editor requests before an owned external file or index update."""

import time
import uuid

from native_worktree_scenarios import checkout_footprint


def held_write(driver, gate, repository, command, request, external, *, stop_at):
    for name in ('started', 'failure', 'inherit-stdout'):
        (gate / name).unlink(missing_ok=True)
    (gate / 'mode').write_text(stop_at)
    (gate / 'target').write_text(str(repository))
    (gate / 'hold').touch()
    try:
        driver.script("""
          const [command, request] = arguments;
          const state = window.__ownedEditorRewrite = {settled: null};
          window.__TAURI_INTERNALS__.invoke(command, request).then(
            value => { state.settled = {value}; },
            error => { state.settled = {error}; }
          );
        """, command, {**request, 'operationId': str(uuid.uuid4())})
        deadline = time.monotonic() + 8
        while not (gate / 'started').is_file() and time.monotonic() < deadline:
            time.sleep(.025)
        assert (gate / 'started').is_file(), f'{command} did not reach the owned native read gate'
        external()
    finally:
        (gate / 'target').unlink(missing_ok=True)
        (gate / 'hold').unlink(missing_ok=True)
    return driver.wait('return window.__ownedEditorRewrite.settled', 15)


def reviewed_editor_rewrites(driver, fixtures, report):
    cases = (
        ('save-disk', 'save_working_file_editor', 'disk', '--absolute-git-dir'),
        ('stage-disk', 'stage_saved_working_file_editor', 'disk', '--absolute-git-dir'),
        ('stage-disk-after-preflight', 'stage_saved_working_file_editor', 'disk', 'add'),
        ('stage-target-index', 'stage_saved_working_file_editor', 'target-index', '--absolute-git-dir'),
        ('stage-sibling-index', 'stage_saved_working_file_editor', 'sibling-index', '--absolute-git-dir'),
    )
    outcomes = report['reviewedEditorRewrites'] = []
    target = 'selected [draft].txt'
    sibling = 'unrelated.txt'
    for name, command, change, stop_at in cases:
        repo = fixtures.repository('editor-rewrite-' + name, commits=2)
        (repo / target).write_text('tracked original\n')
        (repo / sibling).write_text('unrelated baseline\n')
        fixtures.git(repo, 'add', '--', target, sibling)
        fixtures.git(repo, 'commit', '-qm', 'Own editor paths')
        (repo / target).write_text('reviewed saved text\n')
        (repo / sibling).write_text('unrelated staged bytes\n')
        fixtures.git(repo, 'add', '--', sibling)
        (repo / sibling).write_text('unrelated unstaged bytes\n')
        repo_id = driver.invoke('open_repository', path=str(repo))['id']
        opened = driver.invoke('open_working_file_editor', repoId=repo_id,
                               path=target, operationId=str(uuid.uuid4()))
        assert opened['text'] == 'reviewed saved text\n'
        request = {'editorId': opened['editorId'], 'revision': opened['revision']}
        if command == 'save_working_file_editor':
            request.update(text='new editor draft\n', stage=False)
        files = (target, sibling)
        external_state = {}

        def external():
            if change == 'disk':
                (repo / target).write_text('external disk text\n')
            else:
                index_path = target if change == 'target-index' else sibling
                blob = fixtures.git(repo, 'hash-object', '-w', '--stdin',
                                    input=b'externally staged bytes\n')
                fixtures.git(repo, 'update-index', '--cacheinfo', '100644', blob, index_path)
            external_state.update(checkout_footprint(fixtures, repo, files))
            external_state['selectedIndex'] = fixtures.git(repo, 'show', ':' + target)
            external_state['unrelatedIndex'] = fixtures.git(repo, 'show', ':' + sibling)

        try:
            result = held_write(driver, fixtures.history_gate, repo, command, request, external, stop_at=stop_at)
            after = checkout_footprint(fixtures, repo, files)
            selected = fixtures.git(repo, 'show', ':' + target)
            unrelated = fixtures.git(repo, 'show', ':' + sibling)
            assert all(after[key] == external_state[key] for key in ('branch', 'head', 'references', 'configSha256', 'files'))
            assert unrelated == external_state['unrelatedIndex']
            if change == 'sibling-index':
                accepted = result.get('value', {}).get('stage') == 'staged'
                verified = accepted and selected == 'reviewed saved text'
            else:
                normalized = result.get('value', {})
                refused = 'error' in result or (normalized.get('stage') == 'unconfirmed' and normalized.get('stageError'))
                verified = bool(refused and selected == external_state['selectedIndex']
                                and after['indexSha256'] == external_state['indexSha256'])
            evidence = {'case': name, 'protected': verified, 'nativeResult': result,
                        'selectedBefore': external_state['selectedIndex'], 'selectedAfter': selected}
            outcomes.append(evidence)
            if verified:
                report['scenarios'].append('reviewed-editor-refuses-or-preserves-' + name)
            if change == 'target-index' and verified:
                # Reload creates a new review. Retrying the old revision still
                # has no authority to replace the external index entry.
                replay = held_write(driver, fixtures.history_gate, repo, command, request,
                                    lambda: None, stop_at='--absolute-git-dir')
                assert replay.get('error', {}).get('kind') == 'workingFileStageReviewChanged', replay
                assert checkout_footprint(fixtures, repo, files) == after
                fresh = driver.invoke('open_working_file_editor', repoId=repo_id,
                                      path=target, operationId=str(uuid.uuid4()))
                try:
                    accepted = driver.invoke(command, editorId=fresh['editorId'], revision=fresh['revision'],
                                             operationId=str(uuid.uuid4()))
                    assert accepted['stage'] == 'staged' and accepted['disk'] == 'unchanged', accepted
                    assert fixtures.git(repo, 'show', ':' + target) == 'reviewed saved text'
                    assert fixtures.git(repo, 'show', ':' + sibling) == external_state['unrelatedIndex']
                    assert checkout_footprint(fixtures, repo, files)['files'] == after['files']
                    evidence['freshReviewStaged'] = True
                    report['scenarios'].append('reviewed-editor-explicit-reload-allows-a-new-stage')
                finally:
                    driver.invoke('close_working_file_editor', editorId=fresh['editorId'])
        finally:
            driver.invoke('close_working_file_editor', editorId=opened['editorId'])
    assert all(record['protected'] for record in outcomes), [
        (r['case'], r['selectedBefore'], r['selectedAfter']) for r in outcomes if not r['protected']
    ]
    return repo, repo_id
