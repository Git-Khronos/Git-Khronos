"""Exercise incremental bundle review through installed WebKit and verify the Git artifact."""
import json
import os
import subprocess

from native_folder_picker import respond_to_owned_picker
from native_worktree_scenarios import checkout_footprint


def incremental_bundle_export(driver, fixtures, report):
    from native_acceptance import open_ui

    source = fixtures.repository('incremental-bundle-source', commits=2)
    base = fixtures.git(source, 'rev-parse', 'HEAD')
    receiver = fixtures.root / 'incremental-receiver'
    fixtures.git(fixtures.root, 'clone', '--no-hardlinks', '--', str(source), str(receiver))
    fixtures.git(receiver, 'config', 'user.name', 'Bundle Fixture')
    fixtures.git(receiver, 'config', 'user.email', 'bundle@example.test')
    (source / 'offline payload.bin').write_bytes(b'\x00\xff\x01\x02')
    fixtures.git(source, 'add', '--', 'offline payload.bin')
    fixtures.git(source, 'commit', '-qm', 'Offline update')
    tip = fixtures.git(source, 'rev-parse', 'HEAD')
    source_before = checkout_footprint(fixtures, source, ('fixture.txt', 'offline payload.bin'))
    receiver_before = checkout_footprint(fixtures, receiver)
    repo_id = open_ui(driver, source)

    panel = 'gk-bundle-exchange-panel'
    driver.click_visible('[aria-label="Preferences"]')
    driver.click_visible('#preferences-tab-git')
    driver.click_scrolled_text(panel + ' summary', 'Offline Git bundles', wait_for_ready=True)
    driver.wait('return !!document.getElementById("bundle-export-branch")?.querySelector(\'option[value="main"]\')')
    driver.script("""
      const select = document.getElementById('bundle-export-branch');
      select.value = 'main'; select.dispatchEvent(new Event('change', { bubbles: true }));
    """)
    driver.click_scrolled_text(panel + ' fieldset label', 'Export incrementally from a commit the recipient already has',
                               wait_for_ready=True)
    driver.wait('return !!document.getElementById("bundle-export-base")')
    driver.script("""
      const input = document.getElementById('bundle-export-base');
      input.value = arguments[0]; input.dispatchEvent(new Event('input', { bubbles: true }));
    """, base)
    driver.click_scrolled_text(panel + ' button', 'Review incremental range', wait_for_ready=True)
    driver.wait("""
      const review = document.querySelector('[aria-label="Incremental bundle export review"]');
      return review === document.activeElement && review?.textContent.includes('1 commit to export')
        && review.textContent.includes(arguments[0]) && review.textContent.includes(arguments[1]);
    """.replace('arguments[0]', json.dumps(base)).replace('arguments[1]', json.dumps(tip)))
    assert not list(fixtures.root.glob('*.bundle'))
    driver.click_scrolled_text(panel + ' button', 'Save incremental bundle…', wait_for_ready=True)
    picker = respond_to_owned_picker(driver.owned_display, driver.owned_session_application_pid,
                                     'Save a new incremental bundle outside the repository', fixtures.root)
    driver.wait("""return document.querySelector('[data-git-operation-status]')?.textContent.includes('Bundle export cancelled')""")
    assert not list(fixtures.root.glob('*.bundle'))
    report['scenarios'].append('native-incremental-bundle-review-pins-base-and-tip-and-cancelling-picker-writes-nothing')

    args = {'repoId': repo_id, 'branch': 'main', 'expectedOid': tip, 'baseOid': base}
    exact = driver.invoke('review_git_bundle_export_range', **args)
    assert exact == {'branch': 'main', 'tipOid': tip, 'baseOid': base, 'commitCount': 1}
    bundle = fixtures.root / 'incremental.bundle'
    written = driver.invoke('export_git_bundle', **args, destination=str(bundle))
    assert bundle.stat().st_size == written
    assert ('-' + base + ' ').encode() in bundle.read_bytes().split(b'\n\n', 1)[0]
    assert fixtures.git(receiver, 'bundle', 'list-heads', str(bundle)) == tip + ' refs/heads/main'
    empty = fixtures.root / 'incremental-empty'
    empty.mkdir()
    fixtures.git(empty, 'init', '-b', 'main')
    empty_id = driver.invoke('open_repository', path=str(empty))['id']
    try:
        driver.invoke('review_git_bundle', repoId=empty_id, file=str(bundle))
    except RuntimeError as error:
        assert 'prerequisite' in str(error).lower(), str(error)
    else:
        raise AssertionError('Bundle review accepted a recipient without the prerequisite')

    receiver_id = driver.invoke('open_repository', path=str(receiver))['id']
    verified = driver.invoke('review_git_bundle', repoId=receiver_id, file=str(bundle))
    captured_tip, = verified['request']['tips']
    recovered = driver.invoke('import_git_bundle', repoId=receiver_id, request=verified['request'], tip=captured_tip)
    assert fixtures.git(receiver, 'rev-parse', recovered) == tip
    assert fixtures.git(receiver, 'rev-parse', recovered + '^') == base
    assert fixtures.git(receiver, 'rev-parse', recovered + ':offline payload.bin') == fixtures.git(
        source, 'rev-parse', tip + ':offline payload.bin',
    )
    assert fixtures.git(receiver, 'rev-parse', 'HEAD') == base
    assert not (receiver / 'offline payload.bin').exists()
    receiver_after = checkout_footprint(fixtures, receiver)
    assert set(receiver_after['references'].splitlines()) == {
        *receiver_before['references'].splitlines(), f'{tip} {recovered}',
    }
    assert {**receiver_after, 'references': receiver_before['references']} == receiver_before
    assert checkout_footprint(fixtures, source, ('fixture.txt', 'offline payload.bin')) == source_before
    report['incrementalBundle'] = {'base': base, 'tip': tip, 'bytes': written, 'picker': picker}
    report['scenarios'].append('native-incremental-bundle-requires-the-base-and-imports-only-the-new-recovery-tip')
    # Exercise both directions with an independent Git process.
    # An explicit peer allows a cross-version run without changing app PATH.
    executable = os.environ.get('GK_BUNDLE_PEER_GIT', 'git')

    def peer(path, *args, missing=False, stdin=None):
        result = subprocess.run([executable, '-C', str(path), *args], env=fixtures.env | {'LC_ALL': 'C'},
                                input=stdin, capture_output=True, timeout=30)
        if missing:
            assert result.returncode != 0 and base.encode() in result.stderr, result.stderr
        else:
            assert result.returncode == 0, result.stderr
        return result.stdout if args[0] == 'show' else result.stdout.rstrip(b'\n')

    def assert_absent(path, oid):
        result = peer(path, 'cat-file', '--batch-check', stdin=(oid + '\n').encode())
        assert result == (oid + ' missing').encode(), result

    peer_version = peer(source, '--version').decode()
    peer_receiver = fixtures.root / 'peer-receiver'
    peer(fixtures.root, 'clone', '--single-branch', '--branch', 'main',
         receiver.as_uri(), str(peer_receiver))
    peer(peer_receiver, 'config', 'user.name', 'Standalone Git')
    peer(peer_receiver, 'config', 'user.email', 'peer@example.test')
    assert peer(peer_receiver, 'rev-parse', 'HEAD') == base.encode()
    assert_absent(peer_receiver, tip)
    peer(empty, 'bundle', 'verify', str(bundle), missing=True)
    peer(peer_receiver, 'bundle', 'verify', str(bundle))
    peer(peer_receiver, 'fetch', '--no-tags', str(bundle), 'refs/heads/main:refs/heads/received')
    assert peer(peer_receiver, 'rev-parse', 'refs/heads/received') == tip.encode()
    assert peer(peer_receiver, 'rev-parse', 'refs/heads/received^') == base.encode()
    assert peer(peer_receiver, 'show', 'refs/heads/received:offline payload.bin') == b'\x00\xff\x01\x02'
    assert peer(peer_receiver, 'rev-parse', 'HEAD') == base.encode()
    report['scenarios'].append('standalone-git-verifies-and-fetches-app-bundle-without-moving-head')

    # Use a distinct tip, absent from the app receiver, for the reverse handoff.
    (peer_receiver / 'peer.txt').write_text('standalone Git payload\n')
    peer(peer_receiver, 'add', '--', 'peer.txt')
    peer(peer_receiver, 'commit', '-qm', 'Standalone tip')
    peer_tip = peer(peer_receiver, 'rev-parse', 'HEAD').decode()
    assert_absent(receiver, peer_tip)
    peer_bundle = fixtures.root / 'peer.bundle'
    peer(peer_receiver, 'bundle', 'create', str(peer_bundle), base + '..refs/heads/main')
    header = peer_bundle.read_bytes().split(b'\n\n', 1)[0].splitlines()
    assert [line.split(b' ')[0] for line in header if line.startswith(b'-')] == [b'-' + base.encode()]
    try:
        driver.invoke('review_git_bundle', repoId=empty_id, file=str(peer_bundle))
    except RuntimeError as err:
        message = json.loads(str(err))['message']
        assert 'prerequisite' in message.lower() and base in message, message
    else:
        raise AssertionError('Standalone incremental bundle accepted without the prerequisite')
    assert not fixtures.git(empty, 'for-each-ref')
    reviewed = driver.invoke('review_git_bundle', repoId=receiver_id, file=str(peer_bundle))
    peer_ref, = reviewed['request']['tips']
    imported = driver.invoke('import_git_bundle', repoId=receiver_id, request=reviewed['request'], tip=peer_ref)
    assert fixtures.git(receiver, 'rev-parse', imported) == peer_tip
    assert fixtures.git(receiver, 'rev-parse', imported + '^') == base
    assert fixtures.git(receiver, 'show', imported + ':peer.txt') == 'standalone Git payload'
    final = checkout_footprint(fixtures, receiver)
    assert set(final['references'].splitlines()) == {*receiver_after['references'].splitlines(), f'{peer_tip} {imported}'}
    assert {**final, 'references': receiver_after['references']} == receiver_after
    report['incrementalBundle'].update(peerGit=peer_version, peerTip=peer_tip, refusal=message)
    report['scenarios'].append('app-verifies-and-imports-standalone-incremental-bundle-only-with-base')
    return source, repo_id
