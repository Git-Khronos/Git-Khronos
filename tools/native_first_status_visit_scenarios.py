"""Packaged first-status visit matrix, keeping real Tauri success and errors intact."""

import itertools
import json
from pathlib import Path
import time

from native_worktree_scenarios import checkout_footprint


CASES = list(itertools.product(('workspace', 'reopen'), ('same', 'branch', 'head'), ('success', 'error')))
NAMES = ['first-status-visit-' + '-'.join(case) for case in CASES]

HOLD_CALLBACK = """
const [outcome] = arguments;
const callbacks = window.__TAURI_INTERNALS__.callbacks;
if (!(callbacks instanceof Map)) throw Error('Expected the native Tauri callback map');
const owned = window.__ownedFirstStatusVisit = {captured: null, blocked: []};
const match = value => outcome === 'success'
  ? value?.entries?.some(entry => entry.path === 'retired.txt') && value.filesUnscanned !== true
  : value?.kind === 'gitFailure' && value.message === 'Owned first-status visit error';
for (const [id, original] of callbacks) {
  function gate(...args) {
    if (!owned.captured && match(args[0])) {
      owned.captured = args[0];
      owned.release = () => original.apply(this, args);
      return;
    }
    return original.apply(this, args);
  }
  callbacks.set(id, gate);
}
if (!callbacks.size) throw Error('No native reply is pending');
const selector = '#staged-files-list .file-row, #unstaged-files-list .file-row';
const failure = 'Could not load working directory changes.';
const observe = () => {
  const panel = document.querySelector('[aria-label="Working directory status"] [role=alert]');
  if (panel?.textContent.trim() === failure) owned.blocked.push(failure);
  for (const row of document.querySelectorAll(selector)) {
    if (row.querySelector('[aria-label="View changes in retired.txt"]')) owned.blocked.push('retired.txt');
  }
};
const observer = new MutationObserver(observe);
observer.observe(document.body, {subtree: true, childList: true, characterData: true});
"""


def wait_file(path, timeout=10):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline and not path.is_file():
        time.sleep(.025)
    assert path.is_file(), f'Owned Git did not enter {path}'


def first_status_visit_matrix(driver, fixtures, report):
    gate_root = fixtures.root / 'first-status-gate'
    observed = report['firstStatusVisitMatrix'] = []
    for (visit, checkout, outcome), name in zip(CASES, NAMES):
        repo = fixtures.repository(name, commits=2)
        (repo / 'retired.txt').write_text('only the retired visit may have scanned this\n')
        original = fixtures.git(repo, 'rev-parse', 'HEAD')
        branch = fixtures.git(repo, 'branch', '--show-current')
        gate = gate_root / name
        gate.mkdir()
        if outcome == 'error':
            (gate / 'fail').touch()
        other = fixtures.repository(name + '-other', commits=2)
        primary = {'id': 'default', 'name': 'Primary', 'repositoryPaths': [str(repo)],
                   'activeRepositoryPath': str(repo)}
        away = {'id': 'away', 'name': 'Away', 'repositoryPaths': [str(other)],
                'activeRepositoryPath': str(other)}
        driver.script("""
          localStorage.clear();
          localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(arguments[0]));
          localStorage.setItem('git-khronos.active-workspace.v1', 'default');
        """, [primary, away])
        driver.reload()
        path_is = lambda path: ('return document.querySelector(".status-repository-path")?.textContent.trim() === '
                               + json.dumps(str(path)))
        driver.wait(path_is(repo), 30)
        try:
            wait_file(gate / 'entered')
            assert driver.script("""return performance.getEntriesByName('gk:startup:status-ipc-dispatch').length""") == 1
            driver.script(HOLD_CALLBACK, outcome)
        finally:
            (gate / 'release').touch()
        reply = driver.wait('return window.__ownedFirstStatusVisit.captured', 15)
        assert not driver.script("return !!document.querySelector('[aria-label=\"View changes in retired.txt\"]')")
        assert driver.script(path_is(repo))
        if outcome == 'error':
            assert reply['kind'] == 'gitFailure' and reply['message'] == 'Owned first-status visit error', reply
        else:
            assert reply['branch'] == branch and [entry['path'] for entry in reply['entries']] == ['retired.txt'], reply

        if visit == 'workspace':
            driver.click_visible('.workspace-toggle')
            driver.click_visible('.workspace-list [role=menuitemradio][aria-label^="Away,"]')
            driver.wait(path_is(other), 30)
        else:
            driver.click_visible('[aria-label=' + json.dumps('Close ' + name) + ']')
            driver.wait('return !document.querySelector(' + json.dumps('[aria-label=' + json.dumps('Close ' + name) + ']') + ')')

        # New visit sees a distinct native file result even without a ref move.
        (repo / 'retired.txt').unlink()
        (repo / 'current.txt').write_text('only the current visit should publish this\n')
        if checkout == 'branch':
            fixtures.git(repo, 'switch', '-qc', 'new-branch')
        if checkout == 'head':
            fixtures.git(repo, '-c', 'user.name=Native Fixture', '-c', 'user.email=native@example.test',
                         'commit', '--allow-empty', '-qm', 'Current checkout')
        expected_branch = fixtures.git(repo, 'branch', '--show-current')
        expected_head = fixtures.git(repo, 'rev-parse', 'HEAD')
        assert (expected_head != original) == (checkout == 'head')
        assert (expected_branch != branch) == (checkout == 'branch')
        footprint = checkout_footprint(fixtures, repo, ('current.txt',))

        if visit == 'workspace':
            driver.click_visible('.workspace-toggle')
            driver.click_visible('.workspace-list [role=menuitemradio][aria-label^="Primary,"]')
        else:
            driver.wait("return document.querySelector('.welcome-reopen-action strong')?.textContent.trim() === "
                        + json.dumps('Reopen ' + name))
            driver.click_visible('.welcome-reopen-action')
        driver.wait(path_is(repo), 30)
        driver.script("window.__ownedFirstStatusVisit.release()")
        driver.wait("""return !!document.querySelector('[aria-label="View changes in current.txt"]')""", 25)
        assert driver.script('return window.__ownedFirstStatusVisit.blocked') == []
        assert not driver.script("""return !!document.querySelector('[aria-label="View changes in retired.txt"]')""")
        assert checkout_footprint(fixtures, repo, ('current.txt',)) == footprint
        assert fixtures.git(repo, 'branch', '--show-current') == expected_branch
        driver.wait('return !!document.querySelector(' + json.dumps('.commit-row[data-commit-oid="' + expected_head + '"]') + ')')
        observed.append({'visit': visit, 'checkout': checkout, 'retiredReply': outcome,
                         'originalHead': original, 'currentHead': expected_head, 'currentBranch': expected_branch,
                         'published': 'current.txt'})
        report['scenarios'].append('first-status-visit-' + '-'.join((visit, checkout, outcome)))
    return repo, driver.invoke('open_repository', path=str(repo))['id']
