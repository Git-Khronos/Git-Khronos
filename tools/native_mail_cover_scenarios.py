"""Packaged mail review/export with the actual Git selected by the harness."""
import hashlib
import json
import re

from native_worktree_scenarios import checkout_footprint


def qualify_cover(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repo = fixtures.repository('cover-version', commits=3)
    repo_id = open_ui(driver, repo)
    before = checkout_footprint(fixtures, repo)
    version = driver.invoke('system_info')['gitVersion']
    parsed = re.search(r'(\d+)\.(\d+)\.', version)
    assert parsed and version in fixtures.git(repo, '--version')
    supported = tuple(map(int, parsed.groups())) >= (2, 43)
    commits = fixtures.git(repo, 'rev-list', '--reverse', 'HEAD~2..HEAD').splitlines()
    assert len(commits) == 2
    cover = 'Owned series\n\nReview both patches.\n\nChanges in v2:\n- Preserve literal text.\n'
    arguments = dict(repoId=repo_id, oids=commits, submissionVersion=2,
                     recipients={'to': ['reviewer@example.test'], 'cc': []})
    result = report['coverVersion'] = dict(version=version, supported=supported, commits=commits)
    destination = fixtures.root / 'owned messages'

    def refused(command, **kwargs):
        try:
            driver.invoke(command, **kwargs)
        except RuntimeError as err:
            reason = json.loads(str(err))['message']
            assert 'Git 2.43 or newer' in reason and 'export without a cover letter' in reason, reason
            assert not destination.exists()
            return reason
        raise AssertionError('The selected Git does not support a cover letter')

    if not supported:
        result['guidance'] = refused('review_mail_patch_export', **arguments, coverLetter=cover)
    review = driver.invoke('review_mail_patch_export', **arguments, coverLetter=cover if supported else None)
    request = review['request']
    assert request['oids'] == commits and request.get('coverLetter') == (cover if supported else None)
    if not supported:
        refused('export_mail_patch_files', repoId=repo_id, destination=str(destination),
                request=request | {'coverLetter': cover})
        report['scenarios'].append('unsupported-cover-refuses-before-writing-and-explains-fallback')
    names = (['0000-cover-letter.patch'] if supported else []) + ['0001.patch', '0002.patch']
    messages = [driver.invoke('preview_mail_patch_message', repoId=repo_id, request=request,
                              messageIndex=index) for index in range(len(names))]
    assert not destination.exists()
    assert driver.invoke('export_mail_patch_files', repoId=repo_id, request=request,
                         destination=str(destination)) == len(names)
    assert sorted(p.name for p in destination.iterdir()) == names
    hashes = {}
    for name, preview in zip(names, messages):
        data = (destination / name).read_bytes()
        assert preview == dict(filename=name, bytes=len(data), text=data.decode('utf-8'), truncated=False, lossy=False)
        if name.startswith('0000'):
            assert 'Owned series' in preview['text'] and cover.split('\n\n', 1)[1] in preview['text']
        else:
            assert commits[int(name[:4]) - 1] in preview['text']
        hashes[name] = hashlib.sha256(data).hexdigest()
        (output / name).write_bytes(data)
    base = fixtures.git(repo, 'rev-parse', 'HEAD~2')
    assert [index for index, message in enumerate(messages) if 'base-commit: ' + base in message['text']] == [0]
    result['sha256'] = hashes
    assert checkout_footprint(fixtures, repo) == before
    report['scenarios'].append('cover-series-exact-bytes' if supported else 'explicit-no-cover-fallback-exact-bytes')
    return repo, repo_id
