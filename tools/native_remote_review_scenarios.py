"""Real publishing, pinned force-push and LFS cleanup using owned local fixtures."""
import hashlib
import json
import os
import time

from native_worktree_scenarios import checkout_footprint


def _preserved(before, after, config=True):
    keys = ['head', 'branch', 'status', 'indexSha256', 'files']
    if config:
        keys.append('configSha256')
    for key in keys:
        assert before[key] == after[key], 'Remote review changed unrelated checkout data: ' + key


def remote_review_workflows(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository('remote-review-workflows', commits=2)
    remote = fixtures.root / 'owned-review-remote.git'
    remote.mkdir()
    fixtures.git(remote, 'init', '--bare')
    fixtures.git(repository, 'remote', 'add', 'origin', str(remote))
    assert fixtures.git(repository, 'remote', 'get-url', '--push', 'origin') == str(remote)
    fixtures.git(repository, 'tag', '-a', 'main', '-m', 'Same-named tag must stay local')
    fixtures.git(repository, 'tag', '-a', 'local-only', '-m', 'Unselected tag must stay local')
    fixtures.git(repository, 'branch', 'unpublished', 'HEAD')
    fixtures.git(repository, 'config', 'push.followTags', 'true')
    fixtures.git(repository, 'config', 'push.recurseSubmodules', 'only')
    inspect_remote_refs = lambda: fixtures.git(remote, 'for-each-ref', '--format=%(refname)').splitlines()
    (repository / 'fixture.txt').write_text('Staged remote-review contents must stay local.\n')
    fixtures.git(repository, 'add', 'fixture.txt')
    (repository / 'untracked-note.txt').write_text('Untracked remote-review contents.\n')
    marker = repository / '.git/remote-review-commit-attempted'
    hook = repository / '.git/hooks/pre-commit'
    hook.write_text('#!/bin/sh\nprintf attempted > "$(git rev-parse --git-path remote-review-commit-attempted)"\nexit 1\n')
    hook.chmod(0o700)
    files = ('fixture.txt', 'untracked-note.txt')
    snapshot = lambda: checkout_footprint(fixtures, repository, files)
    open_ui(driver, repository)
    original = snapshot()
    driver.click_visible('[aria-label="Publish main to origin"]')
    publish = 'gk-repository-confirmations [aria-label="Publish main"]'
    driver.wait('return !!document.querySelector(' + json.dumps(publish) + ')')
    assert str(repository) in driver.script('return document.querySelector(arguments[0]).textContent', publish)
    driver.click_visible(publish + ' .confirm-action', 'Publish Branch')
    outcome = driver.wait("""return (() => {
      if (document.querySelector('.activity-status')?.textContent.includes('Published main to origin')) return 'published';
      const error = document.querySelector('.error-toast');
      return error?.getClientRects().length ? error.textContent.trim() : false;
    })()""")
    assert outcome == 'published', f'Publish Branch did not finish: {outcome}'
    assert fixtures.git(remote, 'rev-parse', 'refs/heads/main') == original['head']
    published_refs = inspect_remote_refs()
    assert published_refs == ['refs/heads/main'], published_refs
    assert fixtures.git(repository, 'config', 'branch.main.remote') == 'origin'
    assert fixtures.git(repository, 'config', 'branch.main.merge') == 'refs/heads/main'
    published = snapshot()
    _preserved(original, published, config=False)  # Setting the upstream is intentional.
    assert not marker.exists()
    report['scenarios'].append('native-publish-review-writes-only-owned-local-remote-and-sets-upstream')

    # Change only HEAD's commit identity, keeping its tree and dirty index/files.
    tree = fixtures.git(repository, 'rev-parse', 'HEAD^{tree}')
    child = fixtures.git(repository, 'commit-tree', tree, '-p', original['head'], '-m', 'Owned reviewed local commit')
    fixtures.git(repository, 'update-ref', 'refs/heads/main', child)
    open_ui(driver, repository)
    before_force = snapshot()
    force = 'gk-repository-confirmations [aria-labelledby="force-push-title"]'

    def open_force(expected_remote, expected_local=child):
        driver.click_visible('[aria-label="Push options"]')
        driver.click_visible('.push-menu button:not(:disabled) strong', 'Force Push with Lease…')
        driver.wait('return !!document.querySelector(' + json.dumps(force) + ')')
        text = driver.script('return document.querySelector(arguments[0]).textContent', force)
        assert str(repository) in text and expected_remote[:12] in text and expected_local[:12] in text, text
        driver.wait('return !!document.querySelector(' + json.dumps(force + ' .force-push-destinations') + ')')

    open_force(original['head'])
    remote_tree = fixtures.git(remote, 'rev-parse', 'refs/heads/main^{tree}')
    remote_child = fixtures.git(remote, 'commit-tree', remote_tree, '-p', original['head'], '-m', 'Owned concurrent remote commit')
    fixtures.git(remote, 'update-ref', 'refs/heads/main', remote_child)
    driver.click_visible(force + ' .confirm-action', 'Force Push with Lease')
    driver.wait("return !!document.querySelector('.error-toast')?.getClientRects().length")
    assert fixtures.git(remote, 'rev-parse', 'refs/heads/main') == remote_child, 'A stale reviewed lease overwrote a newer remote commit'
    _preserved(before_force, snapshot())
    assert not marker.exists()
    report['scenarios'].append('native-force-review-pinned-lease-refuses-owned-remote-update-after-review')

    # A new explicit review after an owned fetch can intentionally replace it.
    fixtures.git(repository, 'fetch', 'origin')
    open_ui(driver, repository)
    open_force(remote_child)
    before_fresh = snapshot()
    driver.click_visible(force + ' .confirm-action', 'Force Push with Lease')
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Force push with lease complete')")
    assert fixtures.git(remote, 'rev-parse', 'refs/heads/main') == child
    forced_refs = inspect_remote_refs()
    assert forced_refs == published_refs, forced_refs
    assert fixtures.git(repository, 'config', 'push.followTags') == 'true'
    assert fixtures.git(repository, 'config', 'push.recurseSubmodules') == 'only'
    assert fixtures.git(repository, 'tag', '--list').splitlines() == ['local-only', 'main']
    _preserved(before_fresh, snapshot())
    assert not marker.exists()
    report['scenarios'].append('native-fresh-force-review-pushes-reviewed-head-to-owned-local-remote')
    report['scenarios'].append('native-scoped-branch-publish-and-force-do-not-transfer-unselected-refs')

    # An OID lease alone also matches a fork at the same base. Rebind only the
    # owned fixture's push URL after review and require refusal before any push.
    rebound = fixtures.root / 'owned-rebound-review-remote.git'
    fixtures.git(fixtures.root, 'clone', '--bare', str(remote), str(rebound))
    assert fixtures.git(rebound, 'rev-parse', 'refs/heads/main') == child
    rebound_head = fixtures.git(repository, 'commit-tree', tree, '-p', child, '-m', 'Owned rebound destination review')
    fixtures.git(repository, 'update-ref', 'refs/heads/main', rebound_head)
    open_ui(driver, repository)
    open_force(child, rebound_head)
    fixtures.git(repository, 'remote', 'set-url', '--push', 'origin', str(rebound))
    assert fixtures.git(repository, 'remote', 'get-url', '--push', 'origin') == str(rebound)
    before_rebound = snapshot()
    driver.click_visible(force + ' .confirm-action', 'Force Push with Lease')
    driver.wait("return document.querySelector('.error-toast')?.textContent.includes('push destinations changed')")
    assert fixtures.git(remote, 'rev-parse', 'refs/heads/main') == child
    assert fixtures.git(rebound, 'rev-parse', 'refs/heads/main') == child
    _preserved(before_rebound, snapshot())
    report['scenarios'].append('native-force-review-refuses-rebound-owned-push-url-before-either-remote-is-written')

    open_ui(driver, repository)
    open_force(child, rebound_head)
    assert str(rebound) in driver.script('return document.querySelector(arguments[0]).textContent', force)
    driver.click_visible(force + ' .confirm-action', 'Force Push with Lease')
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Force push with lease complete')")
    assert fixtures.git(rebound, 'rev-parse', 'refs/heads/main') == rebound_head
    assert fixtures.git(remote, 'rev-parse', 'refs/heads/main') == child
    _preserved(before_rebound, snapshot())
    assert not marker.exists()
    report['scenarios'].append('native-fresh-force-review-writes-only-explicitly-reviewed-rebound-local-destination')
    fixtures.git(repository, 'config', '--unset', 'remote.origin.pushurl')

    # The actual toolbar only exposes LFS actions for initialized repositories.
    # Initialize this owned fixture before taking the preservation snapshot;
    # creating an object directory alone does not enable Git LFS.
    fixtures.git(repository, 'lfs', 'install', '--local')
    payload = b'Owned unreferenced LFS review cache contents.\n'
    oid = hashlib.sha256(payload).hexdigest()
    cache = repository / '.git/lfs/objects' / oid[:2] / oid[2:4] / oid
    cache.parent.mkdir(parents=True)
    cache.write_bytes(payload)
    old = time.time() - 7200
    os.utime(cache, (old, old))
    open_ui(driver, repository)
    before_lfs = snapshot()
    driver.click_visible('[aria-label="Git LFS options"]')
    driver.click_visible('.lfs-menu button:not(:disabled) strong', 'Clean LFS storage')
    lfs = 'gk-lfs-prune-dialog [aria-labelledby="prune-lfs-title"]'
    driver.wait('return !!document.querySelector(' + json.dumps(lfs + ' [title="sha256:' + oid + '"]') + ')')
    assert str(repository) in driver.script('return document.querySelector(arguments[0]).textContent', lfs)
    driver.click_visible(lfs + ' .confirm-action', 'Remove 1 Object')
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Reviewed unreferenced LFS objects removed')")
    assert not cache.exists()
    after_lfs = snapshot()
    _preserved(before_lfs, after_lfs)
    assert before_lfs['references'] == after_lfs['references']
    assert not marker.exists()
    report['scenarios'].append('native-lfs-review-removes-only-owned-unreferenced-cache-object')
    report['remoteReviewWorkflows'] = {
        'source': str(repository), 'localBareRemote': str(remote), 'networkRemoteUsed': False,
        'original': original, 'published': published, 'reviewedHead': child,
        'rejectedRemoteHead': remote_child, 'finalRemoteHead': fixtures.git(remote, 'rev-parse', 'refs/heads/main'),
        'publishedRefs': published_refs, 'forcedRefs': forced_refs,
        'reboundLocalBareRemote': str(rebound), 'finalReboundHead': fixtures.git(rebound, 'rev-parse', 'refs/heads/main'),
        'beforeLfs': before_lfs, 'afterLfs': after_lfs, 'removedLfsOid': oid, 'commitAttempted': marker.exists(),
    }

    from native_reference_review_scenarios import reference_review_workflows, stale_remote_tag_reviews
    reference_review_workflows(driver, fixtures, report)
    stale_remote_tag_reviews(driver, fixtures, report)


def fetch_all_without_pruning(driver, fixtures, report):
    from native_acceptance import open_ui

    repository = fixtures.repository('owned-fetch-all-client', commits=2)
    remotes = {name: fixtures.repository('owned-fetch-all-' + name, commits=1)
               for name in ('origin', 'mirror')}
    for name, source in remotes.items():
        fixtures.git(repository, 'remote', 'add', name, str(source))
    fixtures.git(remotes['origin'], 'branch', 'keep-stale')
    fixtures.git(repository, 'fetch', '--all')
    fixtures.git(repository, 'config', 'fetch.prune', 'true')
    stale_ref = 'refs/remotes/origin/keep-stale'
    stale_oid = fixtures.git(repository, 'rev-parse', stale_ref)
    fixtures.git(remotes['origin'], 'branch', '-D', 'keep-stale')

    previous, expected = {}, {}
    for name, source in remotes.items():
        ref = f'refs/remotes/{name}/main'
        previous[ref] = fixtures.git(repository, 'rev-parse', ref)
        (source / 'fixture.txt').write_text(f'New owned {name} contents\n')
        fixtures.git(source, 'add', 'fixture.txt')
        fixtures.git(source, 'commit', '-m', f'Advance {name}')
        expected[ref] = fixtures.git(source, 'rev-parse', 'HEAD')
        assert previous[ref] != expected[ref]

    (repository / 'fixture.txt').write_text('Owned staged content must stay intact.\n')
    fixtures.git(repository, 'add', 'fixture.txt')
    (repository / 'note.txt').write_text('Owned unstaged content must stay intact.\n')
    snapshot = lambda: checkout_footprint(fixtures, repository, ('fixture.txt', 'note.txt'))
    before = snapshot()
    open_ui(driver, repository)

    def open_fetch():
        driver.click_visible('[aria-label="Command palette"]')
        search = 'gk-command-palette input[aria-label="Search commands"]'
        driver.wait(f"return !!document.querySelector({json.dumps(search)})")
        driver.script("""const field = document.querySelector(arguments[0]);
          field.value = 'Fetch All'; field.dispatchEvent(new Event('input', {bubbles: true}));""", search)

    def run_fetch():
        driver.click_scrolled_text('gk-command-palette [role=option] strong', 'Fetch All', wait_for_ready=True)

    open_fetch()
    assert {ref: fixtures.git(repository, 'rev-parse', ref) for ref in expected} == previous
    run_fetch()
    driver.wait("""return !document.querySelector('.progress-line')
      && document.querySelector('.activity-status')?.textContent.includes('Fetch complete');""")

    assert {ref: fixtures.git(repository, 'rev-parse', ref) for ref in expected} == expected
    assert fixtures.git(repository, 'rev-parse', stale_ref) == stale_oid
    after = snapshot()
    _preserved(before, after)
    local_refs = lambda state: sorted(line for line in state['references'].splitlines()
                                      if not line.split()[-1].startswith('refs/remotes/'))
    assert local_refs(before) == local_refs(after)
    report['scenarios'].append('native-fetch-all-updates-both-owned-remotes-without-pruning-or-changing-checkout')

    origin = remotes['origin']
    (origin / 'fixture.txt').write_text('Second owned origin update\n')
    fixtures.git(origin, 'add', 'fixture.txt')
    fixtures.git(origin, 'commit', '-m', 'Advance origin while mirror is unavailable')
    new_origin = fixtures.git(origin, 'rev-parse', 'HEAD')
    mirror = remotes['mirror']
    mirror.rename(mirror.with_name(mirror.name + '-offline'))
    open_fetch()
    assert fixtures.git(repository, 'rev-parse', 'refs/remotes/origin/main') != new_origin
    run_fetch()
    failure = driver.wait("""const text = document.querySelector('.error-toast')?.textContent.trim();
      return !document.querySelector('.progress-line') && text?.includes('Git transport failed.') && text;""")
    assert 'Some remotes may have updated' in failure, failure
    assert 'Check the remote URL' in failure, failure
    assert fixtures.git(repository, 'rev-parse', 'refs/remotes/origin/main') == new_origin
    assert fixtures.git(repository, 'rev-parse', 'refs/remotes/mirror/main') == expected['refs/remotes/mirror/main']
    assert fixtures.git(repository, 'rev-parse', stale_ref) == stale_oid
    partial = snapshot()
    _preserved(before, partial)
    assert local_refs(before) == local_refs(partial)
    report['scenarios'].append('native-fetch-all-partial-transport-failure-explains-updated-refs-and-preserves-checkout')
