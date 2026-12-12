"""Reproduce the sparse changed-line cursor and verify its packaged behavior."""
import json
from pathlib import Path
import time

from native_combined_history_search_scenarios import DIALOG
from native_worktree_scenarios import checkout_footprint


PATH = 'a[1].txt'
SUBMIT = f'{DIALOG} button[aria-label="Search repository"]'
MORE = f'{DIALOG} button.load-more'
RESULTS = f'{DIALOG} .results'
ROWS = f'{DIALOG} .result-row'
STATUS = f'{DIALOG} .search-status'


def seed(fixtures):
    repo = fixtures.root / 'owned-sparse-changed-line-paging'
    repo.mkdir()
    git = lambda *args, **kwargs: fixtures.git(repo, *args, **kwargs)
    git('init', '-q', '-b', 'main')
    rows = []
    for index in range(401):
        mark = index + 1
        message = f'History {index}'
        content = f'{"needle" if index < 200 else "decoy"} {index}\n'
        rows.append(f'commit refs/heads/main\nmark :{mark}\n'
                    f'committer Native Fixture <native@example.test> {1767225600 + index} +0000\n'
                    f'data {len(message)}\n{message}\n')
        if index:
            rows.append(f'from :{index}\n')
        rows.append(f'M 100644 inline {PATH}\ndata {len(content)}\n{content}\n')
    git('fast-import', '--quiet', input=''.join(rows).encode())
    git('reset', '--hard', '-q', 'HEAD')
    head = git('rev-parse', 'HEAD')
    hits = git('--literal-pathspecs', 'log', '--topo-order', '--format=%H', '--no-patch',
               '-Gneedle', head, '--', PATH).splitlines()
    assert len(hits) == len(set(hits)) == 201
    git('branch', 'search-tip', head)
    return repo, head, hits


def sparse_changed_line_paging(driver, fixtures, report):
    from native_acceptance import open_ui

    repo, head, hits = seed(fixtures)
    git = lambda *args: fixtures.git(repo, *args)
    repo_id = open_ui(driver, repo)
    before = checkout_footprint(fixtures, repo, (PATH,))
    evidence = report['sparseChangedLinePaging'] = {'stockGitOids': hits, 'variants': []}

    def open_form(path):
        driver.activate_visible_by_key('button[aria-label="Search all repository history"]')
        driver.activate_visible_by_key(f'{DIALOG} .advanced-filters > summary')
        assert driver.script("""
          const dialog = document.querySelector(arguments[0]), values = arguments[1];
          for (const [name, value] of Object.entries(values)) {
            const field = dialog.querySelector('input[name="' + name + '"]');
            if (!field || field.disabled) return false;
            field.value = value;
            field.dispatchEvent(new Event('input', {bubbles: true}));
          }
          return true;
        """, DIALOG, {'diffText': 'needle', 'scope': 'search-tip', 'path': path})

    def observed(expected_count=None, complete=False):
        args = json.dumps([RESULTS, ROWS, STATUS, expected_count,
                           'search complete' if complete else 'more history remains'])
        return driver.wait(f"""const [results, rows, status, count, text] = {args};
          const ids = [...document.querySelectorAll(rows)].map(node => node.title);
          return document.querySelector(results)?.getAttribute('aria-busy') === 'false'
            && document.querySelector(status)?.textContent.includes(text)
            && (count === null || ids.length === count) ? {{ids}} : null;""", 12)['ids']

    for path in ('', PATH):
        variant = {'path': path, 'pages': []}
        evidence['variants'].append(variant)
        if path:
            driver.reload()
        open_form(path)
        driver.activate_visible_by_key(SUBMIT)
        variant['pages'].append(observed())
        assert not variant['pages'][0], 'the first 200 candidates should not contain a matching change'
        assert not driver.script(f'return !!document.querySelector({json.dumps(DIALOG + " .empty-state")})')
        git('update-ref', 'refs/heads/search-tip', hits[-1], head)
        try:
            driver.activate_visible_by_key(MORE, 'Continue searching older history')
            second = observed(200)
            variant['pages'].append(second)
            assert second == hits[:200]
            if path:
                gate = fixtures.history_gate
                (gate / 'target').write_text(str(repo))
                (gate / 'mode').write_text('--no-walk=unsorted')
                hold = gate / 'hold'
                try:
                    hold.touch()
                    driver.activate_visible_by_key(MORE, 'Continue searching older history')
                    deadline = time.monotonic() + 8
                    while not (gate / 'started').is_file() and time.monotonic() < deadline:
                        time.sleep(.025)
                    pid = int((gate / 'started').read_text())
                    process = Path(f'/proc/{pid}')
                    assert process.exists(), 'the second Git pass must be active before Cancel'
                    driver.activate_visible_by_key(f'{DIALOG} .search-progress button', 'Cancel history search')
                    driver.wait(f"""return document.querySelector({json.dumps(RESULTS)})
                      ?.getAttribute('aria-busy') === 'false'
                      && document.querySelector({json.dumps(MORE)})?.textContent.trim() === 'Retry history page'""", 8)
                    deadline = time.monotonic() + 5
                    while process.exists() and time.monotonic() < deadline:
                        time.sleep(.025)
                    assert not process.exists() and hold.exists()
                    retained = driver.script(f'return [...document.querySelectorAll({json.dumps(ROWS)})].map(node => node.title)')
                    assert retained == hits[:200]
                    variant['cancelledDiffPass'] = True
                finally:
                    hold.unlink(missing_ok=True)
                driver.activate_visible_by_key(MORE, 'Retry history page')
            else:
                driver.activate_visible_by_key(MORE, 'Continue searching older history')
            all_ids = observed(201, complete=True)
            assert all_ids == hits
            variant['pages'].append(all_ids[200:])
        finally:
            git('update-ref', 'refs/heads/search-tip', head, hits[-1])
        report['scenarios'].append('native-sparse-changed-line-cursor-agrees-with-stock-git'
                                   + ('-after-literal-path-cancellation' if path else '-without-path-filter'))
    assert checkout_footprint(fixtures, repo, (PATH,)) == before
    return repo, repo_id
