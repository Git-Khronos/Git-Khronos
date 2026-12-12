"""Qualify explicit stash restore outcomes through the packaged WebKitGTK UI."""

import subprocess


def stash_restore_outcomes(driver, fixtures, report):
    from native_acceptance import open_ui
    from native_worktree_scenarios import checkout_footprint

    names = ('fixture.txt', 'unstaged.txt', 'saved-note.txt')
    modal = 'gk-stash-options-dialog [role=dialog]'
    menu = '.stash-context-menu button[role=menuitem]'
    saved = ('Saved staged edit\n', 'Saved unstaged edit\n', 'Saved untracked contents\n')
    live = 'Keep this independent untracked file\n'
    evidence = report['stashRestoreOutcomes'] = {}

    def prepare(name, obstruction):
        repo = fixtures.repository(name, commits=2)
        (repo / names[1]).write_text('Unstaged baseline\n')
        fixtures.git(repo, 'add', '--', names[1])
        fixtures.git(repo, 'commit', '-qm', 'Record unstaged fixture')
        for path, contents in zip(names, saved, strict=True):
            (repo / path).write_text(contents)
        fixtures.git(repo, 'add', '--', names[0])
        fixtures.git(repo, 'stash', 'push', '--include-untracked', '-m', 'Owned mixed stash')
        if obstruction == 'conflict':
            (repo / names[1]).write_text('Competing committed edit\n')
            fixtures.git(repo, 'commit', '-qam', 'Change the same line')
        elif obstruction == 'collision':
            (repo / names[2]).write_text(live)
        return repo

    def snapshot(repo):
        present = tuple(name for name in names if (repo / name).exists())
        return checkout_footprint(fixtures, repo, present)

    def contents(repo):
        return [(repo / name).read_bytes() for name in names]

    def index(repo):
        return fixtures.git(repo, '--no-optional-locks', 'ls-files', '--stage', '-z')

    def confirm():
        driver.activate_visible_by_key(modal + ' footer .primary', 'Apply and keep stash')

    def start(indexed):
        driver.context_click('.commit-row.stash-row')
        driver.activate_visible_by_key(menu, 'Apply with staged-state options…' if indexed else 'Pop Stash')
        if indexed:
            driver.wait(f"return document.querySelector({modal!r})?.querySelector('[name=restoreStashIndex]')?.checked")
            confirm()

    def alert(indexed, expected):
        selector = modal + ' [role=alert]' if indexed else '.error-toast[role=alert]'
        return driver.wait(f"""const node = document.querySelector({selector!r});
          return node?.getClientRects().length && node.textContent.includes({expected!r})
            && node.textContent.trim();""")

    for indexed in (False, True):
        action = 'apply-index' if indexed else 'pop'
        for obstruction in ('conflict', 'collision'):
            case = f'{action}-{obstruction}'
            repo = prepare(f'owned-stash-{case}', obstruction)
            oid = fixtures.git(repo, 'rev-parse', 'refs/stash')
            repo_id = open_ui(driver, repo)
            before = snapshot(repo)
            start(indexed)
            if obstruction == 'conflict':
                message = alert(indexed, 'The stash was kept. Open Conflicted Files')
                # A nonzero Git result after a merge conflict can still restore
                # tracked and untracked bytes. Compare against an independent
                # stock Git run rather than inferring the index from the error.
                oracle = prepare(f'oracle-stash-{case}', obstruction)
                command = ['apply', '--index'] if indexed else ['pop']
                result = subprocess.run(
                    ['git', '-C', str(oracle), '-c', 'stash.index=false', 'stash', *command, 'stash@{0}'],
                    env=fixtures.env, capture_output=True, timeout=15,
                )
                assert result.returncode == 1, (result.stdout, result.stderr)
                after = snapshot(repo)
                assert after['status'] == snapshot(oracle)['status']
                assert fixtures.git(repo, 'diff', '--name-only', '--diff-filter=U') == names[1]
                assert index(repo) == index(oracle)
                assert contents(repo) == contents(oracle)
                assert (repo / names[2]).read_text() == saved[2]
                assert fixtures.git(repo, 'stash', 'list', '--format=%H') == oid
                assert not (repo / '.git/MERGE_HEAD').exists()
                for key in ('head', 'branch', 'references', 'configSha256'):
                    assert after[key] == before[key], key
                if indexed:
                    driver.activate_visible_by_key(modal + ' footer button', 'Cancel')
                    driver.wait(f'return !document.querySelector({modal!r})')
                driver.activate_visible_by_key('.wip-nav')
                heading = ".file-section-toggle"
                expanded = driver.wait(f"""const node = [...document.querySelectorAll({heading!r})]
                  .find(el => el.getClientRects().length && el.textContent.trim() === 'Conflicted Files (1)');
                  return node && [node.getAttribute('aria-expanded')];""")
                if expanded == ['false']:
                    driver.activate_visible_by_key(heading, 'Conflicted Files (1)')
                merge_action = f'[title="Open Merge Tool for {names[1]}"]'
                driver.wait(f'return !!document.querySelector({merge_action!r})?.getClientRects().length')
                evidence[case] = {'visibleMessage': message, 'status': after['status'],
                                  'stashRetained': True, 'matchesGitIndexAndBytes': True}
                report['scenarios'].append(f'native-stash-{case}-reports-partial-restore-and-keeps-stash')
                continue

            message = alert(indexed, 'No changes were applied.')
            assert names[2] in message and 'The stash was kept.' in message, message
            assert snapshot(repo) == before
            evidence[case] = {'visibleMessage': message, 'unchanged': before}
            report['scenarios'].append(f'native-stash-{case}-refuses-before-restoring-tracked-changes')
            moved = repo / 'moved-local-note.txt'
            (repo / names[2]).rename(moved)
            if indexed:
                confirm()
                driver.wait(f'return !document.querySelector({modal!r})')
            else:
                start(indexed)
                driver.wait("return !document.querySelector('.commit-row.stash-row')")
            after = snapshot(repo)
            assert contents(repo) == [s.encode() for s in saved]
            assert moved.read_text() == live
            assert fixtures.git(repo, 'diff', '--cached', '--name-only') == (names[0] if indexed else '')
            worktree = set(fixtures.git(repo, 'diff', '--name-only').splitlines())
            assert worktree == ({names[1]} if indexed else set(names[:2]))
            assert fixtures.git(repo, 'stash', 'list', '--format=%H') == (oid if indexed else '')
            for key in ('head', 'branch', 'configSha256'):
                assert after[key] == before[key], key
            expected_refs = [line for line in before['references'].splitlines()
                             if indexed or not line.endswith(' refs/stash')]
            actual_refs = after['references'].splitlines()
            recovery = [line for line in actual_refs if line.split()[1].startswith('refs/git-khronos/recovery/')]
            assert [line for line in actual_refs if line not in recovery] == expected_refs
            assert {line.split()[0] for line in recovery} == (set() if indexed else {oid, before['head']})
            evidence[case]['explicitRetry'] = {'status': after['status'], 'stashRetained': indexed}
            report['scenarios'].append(f'native-stash-{action}-explicit-retry-restores-the-expected-scopes')
    return repo, repo_id
