"""Packaged historical content and working-file selection without a real desktop manager."""
import json
from pathlib import Path
import select
import subprocess
from urllib.parse import unquote

from native_worktree_scenarios import checkout_footprint


def qualify_file_history_reveal(driver, fixtures, report, output):
    from native_acceptance import ROOT, open_ui

    repository = fixtures.repository('file-history-reveal', commits=1)
    old = 'old [file], β.txt'
    current = 'current [file], β.txt'
    text = 'stable rename text\n' * 24 + 'exact historical contents\n'
    (repository / old).write_text(text, encoding='utf-8')
    git = lambda *args: fixtures.git(repository, *args)
    git('add', '--', old)
    git('commit', '-qm', 'Owned exact historical version')
    old_oid = git('rev-parse', 'HEAD')
    git('mv', '--', old, current)
    git('commit', '-qm', 'Rename owned file')
    with (repository / current).open('a', encoding='utf-8') as stream:
        stream.write('Working-only contents\n')
    (repository / old).write_text('Unrelated reused filename\n', encoding='utf-8')
    (repository / 'not-a-regular-file.txt').symlink_to(repository / current)
    before = checkout_footprint(fixtures, repository, (current, old))
    ledger = output / 'file-manager-receipt.jsonl'
    pane = 'gk-file-history'

    def records():
        return [json.loads(line) for line in ledger.read_text().splitlines()] if ledger.exists() else []

    with (output / 'file-manager-fixture.log').open('w', encoding='utf-8') as log:
        process = subprocess.Popen(
            ['/usr/bin/python3', str(ROOT / 'tools/native_file_manager_fixture.py'), str(ledger)],
            env=fixtures.env, stdout=subprocess.PIPE, stderr=log,
        )
        try:
            assert select.select([process.stdout], [], [], 5)[0]
            assert process.stdout.readline().strip() == b'READY'
            repo_id = open_ui(driver, repository)
            driver.activate_visible_by_key('.wip-nav')
            working_button = f'[aria-label="View changes in {current}"]'
            driver.activate_visible_by_key(working_button)
            driver.activate_visible_by_key('.diff-insight-toggle button', 'History')
            reveal = pane + ' .history-search-actions button'
            driver.activate_visible_by_key(reveal, 'Reveal working file in file manager')
            driver.wait(f"""return [...document.querySelectorAll({reveal!r})]
              .some(button => button.textContent.includes('Reveal working file') && !button.disabled)""")
            received = records()
            assert len(received) == 1 and received[0]['method'] == 'ShowItems'
            assert [unquote(uri) for uri in received[0]['uris']] == ['file://' + str(repository / current)]

            row = f'{pane} .history-entry[data-history-oid="{old_oid}"]'
            driver.activate_visible_by_key(row + ' .history-version')
            modal = 'gk-file-content-dialog [role=dialog]'
            expected = git('show', f'{old_oid}:{old}')
            driver.wait(f"""const dialog = document.querySelector({modal!r});
              return dialog?.querySelector('h2')?.textContent === {json.dumps(old)}
                && dialog.textContent.includes({json.dumps(old_oid[:12])})
                && dialog.querySelector('.readonly-text pre')?.textContent.trimEnd() === {json.dumps(expected)};""")
            assert not driver.script(f"""return [...document.querySelectorAll({modal!r} + ' button')]
              .some(button => /Edit working copy|external program/.test(button.textContent));""")
            driver.activate_visible_by_key(modal + ' [aria-label="Close file content"]')
            driver.wait(f"""return document.activeElement?.matches({(row + ' .history-version')!r})""")

            for invalid in ('not-a-regular-file.txt', 'absent.txt'):
                try:
                    driver.invoke('reveal_working_file', repoId=repo_id, path=invalid)
                except RuntimeError as err:
                    assert json.loads(str(err))['kind'] == 'fileContentRefused'
                else:
                    raise AssertionError(f'Native reveal accepted an ineligible path: {invalid}')
            assert records() == received, 'historical preview or refused path reached the file manager'
            assert checkout_footprint(fixtures, repository, (current, old)) == before
            report['fileHistoryReveal'] = {'currentFile': current, 'historicalFile': old,
                                           'historicalCommit': old_oid, 'fileManagerRequests': received}
            report['scenarios'].append('native-immutable-history-bytes-and-exact-current-file-reveal-are-distinct')
            return repository, repo_id
        finally:
            process.terminate()
            process.wait(timeout=5)
