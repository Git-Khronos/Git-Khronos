"""Packaged local gitlink review against independent Git reachability."""
import json
import shlex
from uuid import uuid4

from native_worktree_scenarios import checkout_footprint


def qualify_gitlink_range(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository('parent', commits=1)
    source = fixtures.repository('engine-source', commits=53)
    file = 'nested engine'
    fixtures.git(repo, 'submodule', 'add', source.as_uri(), file)
    nested = repo / file
    new = fixtures.git(nested, 'rev-parse', 'HEAD')
    old = fixtures.git(nested, 'rev-parse', 'HEAD~52')
    fixtures.git(nested, 'checkout', '--detach', old)
    fixtures.git(repo, 'add', '--', file)
    fixtures.git(repo, 'commit', '-m', 'Initial nested revision')
    fixtures.git(nested, 'checkout', '--detach', new)
    fixtures.git(repo, 'add', '--', file)
    fixtures.git(repo, 'commit', '-m', 'Advance engine')
    target = fixtures.git(repo, 'rev-parse', 'HEAD')
    expected = fixtures.git(nested, 'rev-list', '--topo-order', old + '..' + new).splitlines()
    assert len(expected) == 52
    fixtures.git(nested, 'checkout', '--detach', 'HEAD~2')
    (nested / 'fixture.txt').write_text('Owned dirty worktree\n')
    receipt = fixtures.root / 'unexpected-upload'
    helper = fixtures.root / 'owned-upload'
    helper.write_text('#!/bin/sh\ntouch ' + shlex.quote(str(receipt)) + '\nexit 1\n')
    helper.chmod(0o700)
    fixtures.git(nested, 'config', 'remote.origin.uploadpack', str(helper))
    fixtures.git(nested, 'config', 'remote.origin.promisor', 'true')
    missing = 'a' * len(old)
    fixtures.git(repo, 'update-index', '--add', '--cacheinfo', '160000', missing, file)
    fixtures.git(repo, 'commit', '-m', 'Unavailable revision')
    missing_target = fixtures.git(repo, 'rev-parse', 'HEAD')

    def snapshot():
        return [checkout_footprint(fixtures, path) for path in (repo, nested)]

    before = snapshot()
    repo_id = open_ui(driver, repo)
    driver.click_visible(f'.commit-row[data-commit-oid="{target}"] .commit-main')
    driver.activate_visible_by_key(f'gk-revision-inspector [aria-label="Open diff for {file}"]')
    driver.activate_visible_by_key('.diff-insight-toggle button', 'Content')
    panel = 'gk-gitlink-range'
    driver.activate_visible_by_key(panel + ' button', 'Show local commit range')
    driver.wait(f"return document.querySelectorAll('{panel} li').length === 50")
    assert driver.script(f"return [...document.querySelectorAll('{panel} li code')].map(n=>n.textContent)") == expected[:50]
    driver.activate_visible_by_key(panel + ' button', 'Next commits')
    driver.wait(f"return document.querySelectorAll('{panel} li').length === 2")
    assert driver.script(f"return [...document.querySelectorAll('{panel} li code')].map(n=>n.textContent)") == expected[50:]
    report['scenarios'].append('historical-gitlink-pages-match-stock-git-with-dirty-nested-checkout')
    try:
        driver.invoke('inspect_gitlink_range', repoId=repo_id, operationId=str(uuid4()), beforeOid=new, afterOid=missing,
                      page=0, request=dict(context=dict(kind='commit', oid=missing_target), path=file, previousPath=None))
    except RuntimeError as err:
        error = json.loads(str(err))
        assert error['kind'] == 'gitlinkRangeUnavailable' and missing in error['message'], error
    else:
        raise AssertionError('The missing gitlink was not refused')
    assert not receipt.exists()
    assert snapshot() == before
    report['scenarios'].append('missing-gitlink-does-not-fetch-or-move-either-checkout')
    return repo, repo_id
