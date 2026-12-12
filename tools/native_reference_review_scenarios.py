"""Explicit reference actions through the packaged UI; owned local bare remote only."""
import json

from native_setup_keyboard_scenarios import _chord
from native_worktree_scenarios import checkout_footprint


def reference_review_workflows(driver, fixtures, report):
    from native_acceptance import open_ui, seed_commit_draft

    repository = fixtures.repository('reference-review-workflows', commits=2)
    remote = fixtures.root / 'owned-reference-review-remote.git'
    remote.mkdir()
    fixtures.git(remote, 'init', '--bare')
    fixtures.git(repository, 'remote', 'add', 'origin', str(remote))
    fixtures.git(repository, 'push', 'origin', 'HEAD:refs/heads/owned-reference-topic')
    fixtures.git(repository, 'tag', '-a', 'owned-reference-tag', '-m', 'Owned annotation retained across rename')
    tag_object = fixtures.git(repository, 'rev-parse', 'refs/tags/owned-reference-tag')
    (repository / 'fixture.txt').write_text('Reference reviews must preserve staged contents.\n')
    fixtures.git(repository, 'add', 'fixture.txt')
    (repository / 'untracked-note.txt').write_text('Reference reviews must preserve untracked contents.\n')
    marker = repository / '.git/reference-review-commit-attempted'
    hook = repository / '.git/hooks/pre-commit'
    hook.write_text('#!/bin/sh\nprintf attempted > "$(git rev-parse --git-path reference-review-commit-attempted)"\nexit 1\n')
    hook.chmod(0o700)
    open_ui(driver, repository)
    draft = 'Reference dialogs must not commit this staged draft'
    seed_commit_draft(driver, repository, draft)
    driver.click_visible('#reference-section-tags .sidebar-heading')
    modal = 'gk-reference-action-dialog [role=alertdialog]'
    before = checkout_footprint(fixtures, repository, ('fixture.txt', 'untracked-note.txt'))
    evidence = []

    def preserved(action):
        after = checkout_footprint(fixtures, repository, ('fixture.txt', 'untracked-note.txt'))
        for key in ('head', 'branch', 'status', 'indexSha256', 'configSha256', 'files'):
            assert after[key] == before[key], 'Reference action changed unrelated data: ' + action + ': ' + key
        assert not marker.exists(), 'Reference dialog attempted a real commit'
        assert driver.script('return document.querySelector(\'[aria-label="Commit summary"]\').value') == draft
        assert fixtures.git(repository, 'remote', 'get-url', '--push', 'origin') == str(remote)
        assert fixtures.git(repository, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads') == heads
        evidence.append({'action': action, 'checkout': after, 'commitAttempted': marker.exists()})
        report['scenarios'].append('native-reviewed-' + action + '-preserves-dirty-checkout-and-writes-only-owned-refs')

    def review(kind, name, action):
        driver.context_click('[aria-label="' + kind + ' ' + name + '"]')
        driver.click_scrolled_text('.graph-action-menu button', action, wait_for_ready=True)
        driver.wait('return !!document.querySelector(' + json.dumps(modal) + ')')
        assert str(repository) in driver.script('return document.querySelector(arguments[0]).textContent', modal)

    def confirm(label):
        driver.click_visible(modal + ' footer button:not(:disabled)', label)
        driver.wait('return !document.querySelector(' + json.dumps(modal) + ')')

    def has_ref(path, ref):
        return ref in fixtures.git(path, 'for-each-ref', '--format=%(refname)').splitlines()

    heads = fixtures.git(repository, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads')
    review('Tag', 'owned-reference-tag', 'Push this tag…')
    confirm('Push tag')
    assert fixtures.git(remote, 'rev-parse', 'refs/tags/owned-reference-tag') == tag_object
    preserved('push-tag')

    review('Tag', 'owned-reference-tag', 'Rename tag…')
    driver.wait("return document.activeElement?.id === 'reference-new-name'")
    driver.script('''const field = document.querySelector('#reference-new-name');
      field.value = 'owned-reference-renamed'; field.dispatchEvent(new Event('input', { bubbles: true }));''')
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
    driver.click_visible(modal + ' input[name=referenceRenameRemote]')
    driver.click_visible(modal + ' button', 'Check remote tag')
    driver.wait('return document.querySelector(' + json.dumps(modal) + ')?.textContent.includes(' + json.dumps('Expected remote object: ' + tag_object) + ')')
    confirm('Rename tag here and on remote')
    for path in (repository, remote):
        assert not has_ref(path, 'refs/tags/owned-reference-tag')
        assert fixtures.git(path, 'rev-parse', 'refs/tags/owned-reference-renamed') == tag_object
    preserved('rename-tag')

    review('Tag', 'owned-reference-renamed', 'Delete tag on remote…')
    driver.click_visible(modal + ' button', 'Check remote tag')
    driver.wait('return document.querySelector(' + json.dumps(modal) + ')?.textContent.includes(' + json.dumps('Expected remote object: ' + tag_object) + ')')
    confirm('Delete remote reference')
    assert not has_ref(remote, 'refs/tags/owned-reference-renamed')
    assert fixtures.git(repository, 'rev-parse', 'refs/tags/owned-reference-renamed') == tag_object
    preserved('delete-remote-tag')

    review('Tag', 'owned-reference-renamed', 'Delete tag locally…')
    confirm('Delete local tag')
    assert not has_ref(repository, 'refs/tags/owned-reference-renamed')
    recovered_objects = fixtures.git(repository, 'for-each-ref', '--format=%(objectname)', 'refs/git-khronos/recovery').splitlines()
    assert tag_object in recovered_objects, 'Local tag deletion must retain the exact annotated object in native recovery refs'
    preserved('delete-tag')

    review('Remote branch', 'origin/owned-reference-topic', 'Rename branch on remote…')
    driver.script('''const field = document.querySelector('#reference-new-name');
      field.value = 'owned-reference-topic-renamed'; field.dispatchEvent(new Event('input', { bubbles: true }));''')
    confirm('Rename remote branch')
    assert not has_ref(remote, 'refs/heads/owned-reference-topic')
    assert fixtures.git(remote, 'rev-parse', 'refs/heads/owned-reference-topic-renamed') == before['head']
    preserved('rename-remote-branch')

    review('Remote branch', 'origin/owned-reference-topic-renamed', 'Delete branch on remote…')
    confirm('Delete remote reference')
    assert not has_ref(remote, 'refs/heads/owned-reference-topic-renamed')
    preserved('delete-remote-branch')
    report['referenceReviewWorkflows'] = {'source': str(repository), 'localBareRemote': str(remote),
        'networkRemoteUsed': False, 'originalTagObject': tag_object, 'before': before, 'actions': evidence}


def stale_remote_tag_reviews(driver, fixtures, report):
    """Retarget the annotated tag in an owned bare remote after the UI read."""
    from native_acceptance import open_ui

    repository = fixtures.repository('stale-remote-tag-review', commits=2)
    remote = fixtures.root / 'owned-stale-tag-remote.git'
    remote.mkdir()
    fixtures.git(remote, 'init', '--bare')
    fixtures.git(repository, 'remote', 'add', 'origin', str(remote))
    name, replacement, sentinel = 'owned-reviewed-tag', 'owned-renamed-tag', 'owned-alternate-tag'
    ref = lambda tag: 'refs/tags/' + tag
    fixtures.git(repository, 'tag', '-a', name, '-m', 'Original reviewed annotation')
    fixtures.git(repository, 'tag', '-a', sentinel, '-m', 'Different annotation on the same commit')
    original = fixtures.git(repository, 'rev-parse', ref(name))
    alternate = fixtures.git(repository, 'rev-parse', ref(sentinel))
    assert original != alternate
    assert (fixtures.git(repository, 'rev-parse', ref(name) + '^{commit}')
            == fixtures.git(repository, 'rev-parse', ref(sentinel) + '^{commit}'))
    fixtures.git(repository, 'push', 'origin', 'HEAD:refs/heads/owned-unrelated-branch', ref(name), ref(sentinel))
    (repository / 'fixture.txt').write_text('Preserve staged ref review fixture contents.\n')
    fixtures.git(repository, 'add', '--', 'fixture.txt')
    (repository / 'untracked.txt').write_text('Keep this untracked file.\n')
    open_ui(driver, repository)
    driver.click_visible('#reference-section-tags .sidebar-heading')
    modal = 'gk-reference-action-dialog [role=alertdialog]'
    check = modal + ' button'
    footer = modal + ' footer button'
    evidence = {'originalTagObject': original, 'alternateTagObject': alternate, 'actions': []}
    report['staleRemoteTagReviews'] = evidence

    def snapshot():
        def refs(repo):
            rows = fixtures.git(repo, 'for-each-ref', '--format=%(refname) %(objectname)').splitlines()
            return dict(row.split(' ', 1) for row in rows)
        checkout = checkout_footprint(fixtures, repository, ('fixture.txt', 'untracked.txt'))
        del checkout['references']  # Compared by exact ref name and object below.
        return {'checkout': checkout, 'localRefs': refs(repository), 'remoteRefs': refs(remote)}

    def review(tag, action):
        driver.context_click(f'[aria-label="Tag {tag}"]')
        driver.click_scrolled_text('.graph-action-menu button', action, wait_for_ready=True)
        driver.wait('return !!document.querySelector(' + json.dumps(modal) + ')')

    def check_remote(oid):
        driver.activate_visible_by_key(check, 'Check remote tag')
        driver.wait(f"""return document.querySelector({modal!r})?.textContent
            .includes({('Expected remote object: ' + oid)!r});""")

    def refuse(label, tag, reviewed, moved):
        fixtures.git(remote, 'update-ref', ref(tag), moved, reviewed)
        before = snapshot()
        driver.activate_visible_by_key(footer, label)
        refusal = driver.wait(f"""const review = document.querySelector({modal!r});
            const check = [...(review?.querySelectorAll('button') ?? [])]
              .find(button => button.textContent.trim() === 'Check remote tag');
            return check && !check.disabled && review.querySelector('[role=alert]')?.textContent;
        """)
        after = snapshot()
        assert after == before, f'Stale {label} changed state: {after!r}'
        assert 'stale info' in refusal.lower() or 'lease' in refusal.lower(), refusal
        confirmation_disabled = driver.script(
            "return [...document.querySelectorAll(arguments[0])].find(button => "
            "button.textContent.trim() === arguments[1])?.disabled === true;", footer, label,
        )
        evidence['actions'].append({
            'action': label, 'reviewed': reviewed, 'moved': moved, 'refusal': refusal,
            'confirmationDisabled': confirmation_disabled, 'unchanged': after,
        })
        assert confirmation_disabled, f'{label} remained enabled after stale remote refusal'
        assert not driver.script(
            "return document.querySelector(arguments[0])?.textContent.includes('Expected remote object: ');", modal,
        )

    def succeed(label):
        driver.activate_visible_by_key(footer, label)
        driver.wait(f'return !document.querySelector({modal!r})')

    initial = snapshot()
    review(name, 'Rename tag…')
    driver.script("""const field = document.querySelector('#reference-new-name');
      field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));""", replacement)
    driver.click_visible(modal + ' input[name=referenceRenameRemote]')
    check_remote(original)
    refuse('Rename tag here and on remote', name, original, alternate)
    report['scenarios'].append('native-remote-tag-rename-refuses-a-new-annotation-without-changing-refs')

    # A two-sided rename still needs the old name to identify the same object
    # locally and remotely. Restore agreement externally, then request review.
    fixtures.git(remote, 'update-ref', ref(name), original, alternate)
    check_remote(original)
    succeed('Rename tag here and on remote')
    renamed_expected = snapshot()
    assert renamed_expected['checkout'] == initial['checkout']
    for side in ('localRefs', 'remoteRefs'):
        expected = dict(initial[side])
        del expected[ref(name)]
        expected[ref(replacement)] = original
        assert renamed_expected[side] == expected
    report['scenarios'].append('native-remote-tag-rename-retry-requires-a-fresh-review')

    review(replacement, 'Delete tag on remote…')
    check_remote(original)
    refuse('Delete remote reference', replacement, original, alternate)
    report['scenarios'].append('native-remote-tag-deletion-refuses-a-new-annotation-without-changing-refs')

    check_remote(alternate)
    succeed('Delete remote reference')
    final = snapshot()
    remote_expected = dict(renamed_expected['remoteRefs'])
    del remote_expected[ref(replacement)]
    assert final['remoteRefs'] == remote_expected
    assert final['localRefs'] == renamed_expected['localRefs']
    assert final['checkout'] == initial['checkout']
    evidence['final'] = final
    report['scenarios'].append('native-remote-tag-deletion-retry-deletes-only-the-newly-reviewed-ref')
