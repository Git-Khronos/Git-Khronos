"""Owned merge-preview fixtures compared against a separate real Git merge."""
import shutil
import subprocess
import uuid

from native_worktree_scenarios import checkout_footprint


CASES = ('rename-edit', 'rename-rename', 'add-add', 'modify-delete')


def git(fixtures, repo, *args, status=0):
    output = subprocess.run(['git', '-C', str(repo), '--no-optional-locks', *args],
                            env=fixtures.env, check=False, capture_output=True, timeout=30)
    assert output.returncode == status, (args, output.returncode, output.stderr, output.stdout)
    return output.stdout


def rev(fixtures, repo, object_name):
    return git(fixtures, repo, 'rev-parse', '--verify', object_name).strip().decode()


def stages(data):
    out = set()
    for entry in data:
        if not entry:
            continue
        fields, path = entry.split(b'\t', 1)
        mode, oid, stage = fields.decode().split()
        out.add((path.decode(), int(stage), mode, oid))
    return out


def setup(fixtures, case):
    repo = fixtures.repository('preview-' + case, commits=2)
    original, source, target = 'original.txt', 'source name\nrenamed.txt', 'target renamed.txt'
    shared = 'both added.txt'
    base_bytes = b''.join(f'independent base content {i:02}\n'.encode() for i in range(40))
    edited_bytes = base_bytes.replace(b'content 19', b'content nineteen')
    if case != 'add-add':
        (repo / original).write_bytes(base_bytes)
    (repo / 'preserve.txt').write_bytes(b'base\n')
    git(fixtures, repo, 'add', '--all')
    git(fixtures, repo, 'commit', '-qm', 'owned merge base')
    base = rev(fixtures, repo, 'HEAD')
    git(fixtures, repo, 'switch', '-qc', 'topic')
    if case in ('rename-edit', 'rename-rename'):
        git(fixtures, repo, 'mv', '--', original, source)
    elif case == 'add-add':
        (repo / shared).write_bytes(b'topic version\n')
    else:
        git(fixtures, repo, 'rm', '--', original)
    git(fixtures, repo, 'add', '--all')
    git(fixtures, repo, 'commit', '-qm', 'owned topic edits')
    src = rev(fixtures, repo, 'HEAD')
    git(fixtures, repo, 'switch', '-q', 'main')
    if case in ('rename-edit', 'modify-delete'):
        (repo / original).write_bytes(edited_bytes)
    elif case == 'rename-rename':
        git(fixtures, repo, 'mv', '--', original, target)
    else:
        (repo / shared).write_bytes(b'main version\n')
    git(fixtures, repo, 'add', '--all')
    git(fixtures, repo, 'commit', '-qm', 'owned main edits')
    dst = rev(fixtures, repo, 'HEAD')

    def oid(commit, name):
        return rev(fixtures, repo, f'{commit}:{name}')

    if case == 'rename-edit':
        expected = set()
    elif case == 'rename-rename':
        expected = {(original, 1, '100644', oid(base, original)),
                    (target, 2, '100644', oid(dst, target)),
                    (source, 3, '100644', oid(src, source))}
    elif case == 'add-add':
        expected = {(shared, 2, '100644', oid(dst, shared)), (shared, 3, '100644', oid(src, shared))}
    else:
        expected = {(original, 1, '100644', oid(base, original)),
                    (original, 2, '100644', oid(dst, original))}
    ref = {'source': 'refs/heads/topic', 'target': 'refs/heads/main', 'sourceOid': src, 'targetOid': dst}
    return repo, ref, expected, (original, source, target, shared), edited_bytes


def verify_git_peer(fixtures, repo, case, ref, expected, paths, edited_bytes):
    peer = fixtures.root / (repo.name + '-actual')
    assert not peer.exists() and repo.parent == fixtures.root
    shutil.copytree(repo, peer)
    conflict = int(bool(expected))
    git(fixtures, peer, '-c', 'rerere.enabled=false', 'merge', '--no-ff', '--no-commit', '--strategy=ort',
        ref['source'], status=conflict)
    real = stages(git(fixtures, peer, 'ls-files', '--unmerged', '-z').split(b'\0'))
    assert real == expected, (case, expected, real)
    assert rev(fixtures, peer, 'HEAD') == ref['targetOid']
    assert rev(fixtures, peer, 'MERGE_HEAD') == ref['sourceOid']
    if case == 'rename-edit':
        assert not (peer / paths[0]).exists()
        assert (peer / paths[1]).read_bytes() == edited_bytes
    return real


def footprint(fixtures, repo, paths):
    present = tuple(name for name in paths if (repo / name).is_file())
    snapshot = checkout_footprint(fixtures, repo, present)
    snapshot['absent'] = sorted(set(paths) - set(present))
    assert not (repo / '.git/MERGE_HEAD').exists()
    assert not git(fixtures, repo, 'ls-files', '--unmerged', '-z')
    return snapshot


def merge_preview_parity(driver, fixtures, report):
    from native_acceptance import open_ui

    for case in CASES:
        repo, ref, expected, paths, edited = setup(fixtures, case)
        peer = verify_git_peer(fixtures, repo, case, ref, expected, paths, edited)
        # Preview publishes paths, not stage tuples. Independently request
        # detailed merge-tree output to compare the exact tuples with git merge.
        isolated = fixtures.root / (repo.name + '-merge-tree')
        shutil.copytree(repo, isolated)
        output = git(fixtures, isolated, 'merge-tree', '--write-tree', '--no-messages', '-z',
                   ref['targetOid'], ref['sourceOid'], status=int(bool(expected)))
        assert output.endswith(b'\0')
        entries = stages(output.split(b'\0')[1:])
        assert entries == peer, (case, entries, peer)
        (repo / 'preserve.txt').write_bytes(b'staged unrelated\n')
        git(fixtures, repo, 'add', '--', 'preserve.txt')
        (repo / 'fixture.txt').write_bytes(b'unstaged unrelated\n')
        (repo / 'untracked.txt').write_bytes(b'untracked unrelated\n')
        names = paths + ('preserve.txt', 'fixture.txt', 'untracked.txt')
        repo_id = open_ui(driver, repo)
        before = footprint(fixtures, repo, names)
        actual = driver.invoke('preview_merge', repoId=repo_id, request=ref, operationId=str(uuid.uuid4()))
        assert actual['request'] == ref and actual['clean'] is (not peer), actual
        assert sorted(actual['conflictedPaths']) == sorted({p for p, *_ in peer}), (case, actual, peer)
        assert before == footprint(fixtures, repo, names), case
        report.setdefault('mergePreviewParity', []).append({
            'case': case, 'request': ref, 'preview': actual, 'readOnly': True,
            'realUnmergedStages': sorted(peer), 'mergeTreeStages': sorted(entries),
        })
        report['scenarios'].append('native-merge-preview-matches-real-git-' + case)
