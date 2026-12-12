"""Packaged history filters and pinned continuation against a stock Git oracle."""
from datetime import datetime
import json

from native_worktree_scenarios import checkout_footprint


PATH = 'audit[ref].txt'
QUERY = {'message': 'aUdIt', 'author': 'AUDIT@example.test', 'since': '2026-02-01',
         'until': '2026-02-02', 'scope': 'main..topic', 'path': PATH}
DIALOG = 'dialog[open][aria-labelledby="history-search-heading"]'


def seed(fixtures):
    repo = fixtures.root / 'owned-combined-history'
    repo.mkdir()
    git = lambda *args, **kwargs: fixtures.git(repo, *args, **kwargs)
    git('init', '-q', '-b', 'main')
    rows = []
    ledger = {}

    def instant(value):
        return int(datetime.fromisoformat(value + '+00:00').timestamp())

    def commit(mark, ref, parent, author, authored, message, filename, content):
        name, email = author
        timestamp = instant('2026-03-01T12:00:00') + mark
        rows.append(
            f'commit refs/heads/{ref}\nmark :{mark}\nauthor {name} <{email}> {instant(authored)} +0000\n'
            f'committer Batch Builder <builder@example.test> {timestamp} +0000\ndata {len(message.encode())}\n'
            + message + '\n' + (f'from :{parent}\n' if parent else '')
            + f'M 100644 inline {filename}\ndata {len(content.encode())}\n' + content + '\n'
        )
        ledger[message.splitlines()[0]] = (email, authored[:10])

    good_author = ('Lena Auditor', 'audit@example.test')
    commit(1, 'main', None, good_author, '2026-02-01T00:00:00', 'Audit boundary', PATH, 'boundary\n')
    for index in range(2, 450):
        # Each control fails exactly one predicate, interleaved on all pages.
        # The committer dates are all in March, outside the author-date range.
        slot = index % 13
        author = ('Another Person', 'other@example.test') if slot == 1 else good_author
        date = {
            2: '2026-01-31T23:59:59', 3: '2026-02-03T00:00:00', 4: '2026-02-01T00:00:00',
        }.get(slot, '2026-02-02T23:59:59')
        message = (f'Other record {index}' if slot == 5 else f'Body record {index}\n\nAudit body marker'
                   if slot == 6 else f'Audit record {index}')
        # A nonliteral pathspec for audit[ref].txt would match this control.
        filename = 'auditr.txt' if slot == 7 else PATH
        commit(index, 'topic', index - 1, author, date, message, filename, f'payload {index}\n')
    commit(450, 'outside', 1, good_author, '2026-02-01T10:00:00', 'Audit outside range', PATH, 'outside\n')
    git('fast-import', '--quiet', input=''.join(rows).encode())
    git('reset', '--hard', '-q', 'HEAD')
    return repo, ledger


def oracle(fixtures, repo, ledger, tip, query):
    """Use Git for path and reachability, then apply the fixture's independent ledger."""
    candidates = fixtures.git(repo, '--literal-pathspecs', 'rev-list', '--topo-order',
                              f'main..{tip}', '--', query['path']).splitlines()
    matched = []
    for oid in candidates:
        actual = fixtures.git(repo, 'show', '-s', '--format=%B', oid)
        email, day = ledger[actual.splitlines()[0]]
        if (query['message'].casefold() in actual.casefold()
                and query['author'].casefold() in email.casefold()
                and query['since'] <= day <= query['until']):
            matched.append(oid)
    return candidates, matched


def combined_history_search(driver, fixtures, report):
    from native_acceptance import open_ui

    repo, ledger = seed(fixtures)
    git = lambda *args: fixtures.git(repo, *args)
    old_tip, new_tip = (git('rev-parse', name) for name in ('topic', 'outside'))
    candidates, expected = oracle(fixtures, repo, ledger, old_tip, QUERY)
    _, replacement = oracle(fixtures, repo, ledger, new_tip, QUERY)
    empty_query = {**QUERY, 'message': 'definitely absent from these commits'}
    assert (len(candidates), len(expected), replacement) == (413, 274, [new_tip])
    assert not oracle(fixtures, repo, ledger, new_tip, empty_query)[1]
    chunks = [set(candidates[start:start + 200]) for start in range(0, len(candidates), 200)]
    expected_pages = [[oid for oid in expected if oid in chunk] for chunk in chunks]
    assert len(expected_pages) == 3 and all(expected_pages)
    before = checkout_footprint(fixtures, repo, (PATH,))
    repo_id = open_ui(driver, repo)
    evidence = report['combinedHistorySearch'] = {
        'query': QUERY, 'pinnedTip': old_tip, 'replacementTip': new_tip, 'candidates': len(candidates),
        'expectedPages': expected_pages, 'observedPages': [],
    }

    def fill(fields):
        # HTML date controls have platform-specific key sequences. Populate
        # their standard input values, then submit using trusted keyboard input.
        assert driver.script("""
          const dialog = document.querySelector(arguments[0]), fields = arguments[1];
          for (const [name, value] of Object.entries(fields)) {
            const field = dialog.querySelector('input[name="' + name + '"]');
            if (!field || field.disabled) return false;
            field.value = value;
            field.dispatchEvent(new Event('input', {bubbles: true}));
            field.dispatchEvent(new Event('change', {bubbles: true}));
            if (field.value !== value) return false;
          }
          return true;
        """, DIALOG, fields)

    def submit():
        driver.activate_visible_by_key(f'{DIALOG} button[aria-label="Search repository"]')

    def require_results(want, complete):
        expected_status = 'search complete' if complete else 'more history remains'
        return driver.wait(f"""const dialog = document.querySelector({json.dumps(DIALOG)});
          const ids = [...dialog.querySelectorAll('.result-row')].map(row => row.title);
          if (dialog.querySelector('.results')?.getAttribute('aria-busy') !== 'false'
            || !dialog.querySelector('.search-status')?.textContent.includes({json.dumps(expected_status)})
            || ids.length !== {len(want)}) return null;
          return {{ids}};""")['ids']

    driver.activate_visible_by_key('button[aria-label="Search all repository history"]')
    driver.activate_visible_by_key(f'{DIALOG} .advanced-filters > summary')
    fill(QUERY)
    submit()
    flattened = []
    for index, page in enumerate(expected_pages):
        flattened.extend(page)
        if index:
            driver.activate_visible_by_key(f'{DIALOG} button.load-more', 'Continue searching older history')
        got = require_results(flattened, complete=index + 1 == len(expected_pages))
        assert got == flattened, (index, got, flattened)
        evidence['observedPages'].append(got[-len(page):])
        if index == 0:
            # Deliberate external ref update. Continuations must still use the
            # original tip; only the next explicit Search can see this change.
            git('update-ref', 'refs/heads/topic', new_tip, old_tip)
    report['scenarios'].append('native-combined-history-search-matches-stock-git-across-three-pinned-pages')

    submit()
    got = require_results(replacement, complete=True)
    assert got == replacement
    evidence['replacementResults'] = got

    # Discard a different search's still-available continuation, rather than
    # only testing replacement after a complete result.
    git('update-ref', 'refs/heads/topic', old_tip, new_tip)
    submit()
    assert require_results(expected_pages[0], complete=False) == expected_pages[0]
    fill({'message': empty_query['message'], 'scope': 'main..outside'})
    submit()
    assert require_results([], complete=True) == []
    driver.wait(f"""return document.querySelector({json.dumps(DIALOG + ' .empty-state')})
      ?.textContent.includes('No matching commits in the selected history.')
      && !document.querySelector({json.dumps(DIALOG + ' button.load-more')})""")
    evidence['replacedIncompletePageMatches'] = len(expected_pages[0])
    evidence['emptyResults'] = []
    assert checkout_footprint(fixtures, repo, (PATH,)) == before
    report['scenarios'].append('native-replacement-history-search-uses-current-ref-and-reports-zero-matches')
    return repo, repo_id
