"""Verify local commit history and patch reads in a real partial clone."""
import json
import shlex
import shutil
from uuid import uuid4

from native_worktree_scenarios import checkout_footprint


def qualify_offline_promised(driver, fixtures, report, output):
    from native_acceptance import open_ui

    origin = fixtures.repository('owned-origin', commits=2)
    fixtures.git(origin, 'config', 'uploadpack.allowFilter', 'true')
    partial = fixtures.root / 'owned-partial'
    fixtures.git(origin, 'clone', '--filter=blob:none', origin.as_uri(), str(partial))

    # Credential-aware Git commands deliberately disable tracing. The owned
    # file-only transport independently records each server invocation.
    upload_pack = shutil.which('git-upload-pack')
    assert upload_pack
    receipt = output / 'upload-pack-receipt.txt'
    helper = fixtures.root / 'owned-upload-pack'
    helper.write_text('#!/bin/sh\nprintf "owned file transport\\n" >> ' + shlex.quote(str(receipt.resolve()))
                      + '\nexec ' + shlex.quote(upload_pack) + ' "$@"\n')
    helper.chmod(0o700)
    fixtures.git(partial, 'config', 'remote.origin.uploadpack', str(helper))
    offline = origin.with_name('offline-origin')
    origin.rename(offline)

    head = fixtures.git(partial, 'rev-parse', 'HEAD')
    older = fixtures.git(partial, 'rev-parse', 'HEAD~1')
    blob = fixtures.git(partial, 'rev-parse', 'HEAD~1:fixture.txt')
    assert fixtures.git(partial, 'config', 'remote.origin.promisor') == 'true'
    assert fixtures.git(partial, 'remote', 'get-url', 'origin') == origin.as_uri()
    assert not origin.exists()

    def missing():
        objects = fixtures.git(partial, 'rev-list', '--objects', 'HEAD', '--missing=print')
        return [line[1:] for line in objects.splitlines() if line.startswith('?')]

    assert missing() == [blob]
    before = checkout_footprint(fixtures, partial)
    owner = open_ui(driver, partial)
    evidence = report['offlinePromised'] = {'head': head, 'older': older, 'missingBlob': blob}

    def call(command, **args):
        return driver.invoke(command, repoId=owner, **args)

    def rejected(command, **args):
        try:
            call(command, **args)
        except RuntimeError as err:
            return json.loads(str(err))
        raise AssertionError(f'Expected {command} to report an error')

    trace_path = output / 'offline-git.jsonl'
    def assert_no_transfer():
        starts = [event['argv'] for event in map(json.loads, trace_path.read_text().splitlines())
                  if event.get('event') == 'start']
        assert starts, 'Git trace must cover the running application'
        assert not any('fetch' in args or 'upload-pack' in args or 'git-upload-pack' in args[0]
                       for args in starts)
        assert not receipt.exists()
        assert missing() == [blob]

    history = evidence['history'] = call('search_repository_history',
                                         query={'scope': 'HEAD', 'message': 'Native commit'},
                                         operationId=str(uuid4()))
    assert [entry['oid'] for entry in history['entries']] == [head, older]
    assert history['complete'] and history['scanned'] == 2 and history['cursor'] is None
    assert_no_transfer()

    inspector = 'gk-revision-inspector'
    row = f'.commit-row[data-commit-oid="{head}"] .commit-main'
    file_button = f'{inspector} [aria-label="Open diff for fixture.txt"]'
    driver.click_visible(row)
    driver.wait(f'return document.querySelector({file_button!r})?.getClientRects().length > 0')
    detail = evidence['detail'] = call('inspect_commit', oid=head)
    assert not detail['filesTruncated'] and detail['files'] == [
        {'status': 'M', 'path': 'fixture.txt', 'previousPath': None, 'additions': None, 'deletions': None}]
    diff_args = {'oid': head, 'path': 'fixture.txt'}
    message = 'This diff needs file content that is not available locally. No download was started.'
    driver.activate_visible_by_key(file_button)
    driver.wait(f'return document.body.innerText.includes({message!r})')
    error = evidence['diffError'] = rejected('inspect_commit_file', **diff_args)
    assert error['kind'] == 'promisedDiffContentMissing' and error['message'] == message
    absent = call('inspect_commit_file', oid=head, path='not-in-either-tree.txt')
    assert absent['patch'] == '' and not absent['truncated']

    revisions = {'baseOid': older, 'targetOid': head}
    compared = evidence['comparison'] = call('compare_commits', **revisions)
    assert compared['lineTotalsPartial'] and compared['files'] == detail['files']
    assert rejected('compare_commit_file', path='fixture.txt', **revisions)['kind'] == error['kind']
    working = evidence['workingTreeComparison'] = call('compare_commit_with_working_tree', baseOid=older)
    assert working['workingTree'] and working['lineTotalsPartial'] and working['files'] == detail['files']
    assert rejected('compare_commit_file_with_working_tree', baseOid=older, path='fixture.txt')['kind'] == error['kind']

    assert_no_transfer()

    plan = call('review_backfill')
    assert plan['tip'] == head and plan['remotes'] == ['origin']
    assert_no_transfer()
    offline.rename(origin)
    # Reconnecting the origin does not authorize an implicit download.
    assert rejected('inspect_commit_file', **diff_args)['kind'] == error['kind']
    assert_no_transfer()

    # With a reviewed explicit action, the exact missing blob becomes local.
    call('download_promised_objects', review=plan, operationId=str(uuid4()))
    evidence['localServerReceipt'] = receipt.read_text().splitlines()
    assert evidence['localServerReceipt'] and not missing()
    expected = fixtures.git(partial, '--literal-pathspecs', 'diff', '--no-ext-diff',
                            '--no-textconv', '--no-color', '-M', '--unified=3',
                            older, head, '--', 'fixture.txt')
    patch = evidence['localDiff'] = call('inspect_commit_file', **diff_args)
    assert not patch['truncated'] and patch['patch'].strip() == expected
    assert checkout_footprint(fixtures, partial) == before
    report['scenarios'].append('native-offline-history-and-diff-use-only-local-objects-until-reviewed-download')
    return partial, owner
