"""Renderer-clock baseline for trusted search input and paged native history."""
import json
import statistics
from pathlib import Path
import time

from native_combined_history_search_scenarios import DIALOG
from native_interaction_performance import observe_action
from native_worktree_scenarios import checkout_footprint


COMMITS = 100_000
STRIDE = 241
SAMPLES = 8
PATH = 'search[case].txt'
MESSAGE = 'Search baseline evidence'
MESSAGE_FIELD = f'{DIALOG} input[name="message"]'
SEARCH = f'{DIALOG} button[aria-label="Search repository"]'
MORE = f'{DIALOG} button.load-more'
RESULTS = f'{DIALOG} .result-row'
PROGRESS = f'{DIALOG} .search-progress'
STATUS = f'{DIALOG} .search-status'


def fixture(fixtures):
    repo = fixtures.root / 'owned-large-history-search'
    repo.mkdir()
    git = lambda *args, **kwargs: fixtures.git(repo, *args, **kwargs)
    git('init', '-q', '-b', 'main')
    rows = []
    for index in range(1, COMMITS + 1):
        is_match = index % STRIDE == 0
        message = f'{MESSAGE if is_match else "History background"} {index:06d}'
        content = f'{index:06d}\n'
        rows.append(f'commit refs/heads/main\nmark :{index}\n'
                    f'committer Owned History Fixture <search@example.test> {1767225600 + index} +0000\n'
                    f'data {len(message)}\n{message}\n')
        if index > 1:
            rows.append(f'from :{index - 1}\n')
        rows.append(f'M 100644 inline fixture.txt\ndata {len(content)}\n{content}\n')
        if is_match:
            rows.append(f'M 100644 inline {PATH}\ndata {len(content)}\n{content}\n')
    git('fast-import', '--quiet', input=''.join(rows).encode())
    git('reset', '--hard', '-q', 'HEAD')
    head = git('rev-parse', 'HEAD')
    assert git('rev-list', '--count', head) == str(COMMITS)
    ids = git('--literal-pathspecs', 'rev-list', '--topo-order', head, '--', PATH).splitlines()
    assert len(ids) == COMMITS // STRIDE == 414
    return repo, head, ids


def open_search(driver, head):
    row = f'.commit-row[data-commit-oid="{head}"]'
    driver.wait(f'return !!document.querySelector({json.dumps(row)})', 45)
    driver.activate_visible_by_key('button[aria-label="Search all repository history"]')
    driver.activate_visible_by_key(f'{DIALOG} .advanced-filters > summary')
    assert driver.script("""
      const dialog = document.querySelector(arguments[0]), values = arguments[1];
      for (const [name, value] of Object.entries(values)) {
        const field = dialog.querySelector('input[name="' + name + '"]');
        if (!field || field.disabled) return false;
        field.value = value;
        field.dispatchEvent(new Event('input', {bubbles: true}));
        if (field.value !== value) return false;
      }
      return true;
    """, DIALOG, {'message': MESSAGE[:-1], 'scope': 'HEAD', 'path': PATH})


def record_typing(driver, text=MESSAGE):
    driver.script("""
      const [selector, expected] = arguments, field = document.querySelector(selector);
      field.focus();
      field.setSelectionRange(field.value.length, field.value.length);
      window.__ownedSearchTyping = null;
      let down = null;
      function key(event) {
        if (!event.isTrusted || event.target !== field || event.key !== expected.at(-1)) return;
        field.removeEventListener('keydown', key, true);
        const now = performance.now();
        down = {at: now, eventDeliveryMs: event.timeStamp > 0 && event.timeStamp <= now ? now - event.timeStamp : null};
      }
      function input(event) {
        if (!event.isTrusted || !down || field.value !== expected) return;
        field.removeEventListener('input', input, true);
        const inputDomMs = performance.now() - down.at;
        requestAnimationFrame(() => {
          if (field.value === expected && document.activeElement === field)
            window.__ownedSearchTyping = { eventDeliveryMs: down.eventDeliveryMs, inputDomMs,
              inputFrameCallbackMs: performance.now() - down.at };
        });
      }
      field.addEventListener('keydown', key, true);
      field.addEventListener('input', input, true);
    """, MESSAGE_FIELD, text)
    driver.key(text[-1])
    return driver.wait('return window.__ownedSearchTyping', 8)


def record_tab_navigation(driver):
    driver.script("""
      const from = document.querySelector(arguments[0]), to = document.querySelector(arguments[1]);
      window.__ownedSearchTab = null;
      let start = null;
      from.addEventListener('keydown', event => {
        if (event.isTrusted && event.key === 'Tab') start = performance.now();
      }, {capture: true, once: true});
      to.addEventListener('focusin', event => {
        if (!event.isTrusted || start === null) return;
        const focusDomMs = performance.now() - start;
        requestAnimationFrame(() => {
          if (document.activeElement === to)
            window.__ownedSearchTab = {focusDomMs, focusFrameCallbackMs: performance.now() - start};
        });
      }, {once: true});
    """, MESSAGE_FIELD, SEARCH)
    driver.key('\ue004')
    return driver.wait('return window.__ownedSearchTab', 8)


def record_page(driver, ids, *, first):
    # A previous page cannot satisfy this probe: each expected last row is new.
    destination = f'{RESULTS}[title="{ids[-1]}"]'
    return observe_action(driver, event='click', target=SEARCH if first else MORE,
                          feedback=[PROGRESS, None], result=[destination, None],
                          act=lambda: driver.activate_visible_by_key(SEARCH if first else MORE))


def read_results(driver, want, *, complete):
    marker = 'search complete' if complete else 'more history remains'
    args = json.dumps([DIALOG, RESULTS, STATUS, marker, len(want)])
    payload = driver.wait(f"""const [dialog, rows, status, marker, count] = {args};
      const ids = [...document.querySelectorAll(rows)].map(node => node.title);
      return document.querySelector(dialog + ' .results')?.getAttribute('aria-busy') === 'false'
        && document.querySelector(status)?.textContent.includes(marker)
        && ids.length === count ? {{ids}} : null;""", 10)
    assert payload['ids'] == want, (len(want), payload['ids'][:3])


def summarize(series):
    return {'min': round(min(series), 3), 'median': round(statistics.median(series), 3),
            'max': round(max(series), 3)}


def large_history_search(driver, fixtures, report):
    from native_acceptance import open_ui

    repo, head, ids = fixture(fixtures)
    before = checkout_footprint(fixtures, repo, ('fixture.txt', PATH))
    repo_id = open_ui(driver, repo)
    evidence = report['largeHistorySearch'] = {
        'commitCount': COMMITS, 'head': head, 'scope': 'HEAD', 'path': PATH, 'message': MESSAGE,
        'expectedOids': ids, 'pageMatchCounts': [200, 200, 14], 'samples': [],
        'measurement': 'Trusted WebDriver key input; WebKit clock; DOM observed in animation-frame callbacks, not paint.',
        'cachePolicy': 'Same owned app and fixture; fresh renderer navigation for each repeat after the first.',
    }
    for repeat in range(SAMPLES):
        if repeat:
            driver.reload()
        open_search(driver, head)
        typing = record_typing(driver)
        pages = []
        start = time.monotonic()
        for index, end in enumerate((200, 400, len(ids))):
            want = ids[:end]
            pages.append(record_page(driver, want, first=index == 0))
            read_results(driver, want, complete=end == len(ids))
        complete_wall = (time.monotonic() - start) * 1000
        evidence['samples'].append({'repeat': repeat + 1, 'typing': typing, 'pages': pages,
                                    'processingSumMs': sum(page['confirmedResultDomMs'] for page in pages),
                                    'driverInclusiveCompletionMs': complete_wall})
    samples = evidence['samples']
    evidence['summaryMs'] = {
        'typingObservedInNextFrame': summarize([x['typing']['inputFrameCallbackMs'] for x in samples]),
        'submitFeedback': summarize([x['pages'][0]['feedbackMs'] for x in samples]),
        'firstPage': summarize([x['pages'][0]['confirmedResultDomMs'] for x in samples]),
        'continuePage2': summarize([x['pages'][1]['confirmedResultDomMs'] for x in samples]),
        'continuePage3': summarize([x['pages'][2]['confirmedResultDomMs'] for x in samples]),
        'processingSum': summarize([x['processingSumMs'] for x in samples]),
        'driverInclusiveCompletion': summarize([x['driverInclusiveCompletionMs'] for x in samples]),
    }
    assert checkout_footprint(fixtures, repo, ('fixture.txt', PATH)) == before
    report['scenarios'].append('native-large-history-search-trusted-typing-and-all-nonempty-pages')
    return repo, repo_id

def large_history_search_cancellation(driver, fixtures, report):
    """Separate controlled sample; ordinary timings never use this Git gate."""
    from native_acceptance import open_ui

    repo, head, ids = fixture(fixtures)
    before = checkout_footprint(fixtures, repo, ('fixture.txt', PATH))
    repo_id = open_ui(driver, repo)
    open_search(driver, head)
    record_typing(driver)
    driver.activate_visible_by_key(SEARCH)
    read_results(driver, ids[:200], complete=False)

    gate = fixtures.history_gate
    (gate / 'target').write_text(str(repo))
    (gate / 'mode').write_text('--max-count=201')
    hold = gate / 'hold'
    cancel = f'{PROGRESS} button'
    discarded = 'The current page was discarded after cancellation was requested.'
    try:
        hold.touch()
        driver.activate_visible_by_key(MORE, 'Continue searching older history')
        deadline = time.monotonic() + 10
        while not (gate / 'started').is_file() and time.monotonic() < deadline:
            time.sleep(.025)
        pid = int((gate / 'started').read_text())
        owned_process = Path(f'/proc/{pid}')
        assert owned_process.exists()
        # Real text editing while the second native page is still blocked.
        while_busy = record_typing(driver, MESSAGE + 'x')
        navigation = record_tab_navigation(driver)
        assert owned_process.exists() and hold.exists()
        before_cancel = time.monotonic()
        cancel_sample = observe_action(
            driver, event='click', target=cancel, feedback=[cancel, 'Stopping…'],
            result=[f'{DIALOG} .error-feedback', discarded],
            act=lambda: driver.activate_visible_by_key(cancel, 'Cancel history search'),
        )
        driver.wait(f"""return document.querySelector({json.dumps(DIALOG + ' .results')})
          ?.getAttribute('aria-busy') === 'false'
          && document.querySelector({json.dumps(MORE)})?.textContent.trim() === 'Retry history page'""", 8)
        deadline = time.monotonic() + 5
        while owned_process.exists() and time.monotonic() < deadline:
            time.sleep(.025)
        assert not owned_process.exists() and hold.exists(), 'Held Git was not reaped by cancellation'
        reaped_observed = (time.monotonic() - before_cancel) * 1000
        prefix = driver.script(f'return [...document.querySelectorAll({json.dumps(RESULTS)})].map(node => node.title)')
        assert prefix == ids[:200]
        report['largeHistorySearchCancellation'] = {
            'cohort': 'Controlled app-only Git hold on page 2; not mixed with unmodified search timings.',
            'heldProcessId': pid, 'retainedResults': len(prefix), 'expectedTotal': len(ids),
            'typingWhilePagePending': while_busy, 'tabWhilePagePending': navigation, 'cancel': cancel_sample,
            'driverInclusiveUpperBoundToObservedExitMs': reaped_observed,
        }
    finally:
        hold.unlink(missing_ok=True)
    assert checkout_footprint(fixtures, repo, ('fixture.txt', PATH)) == before
    report['scenarios'].append('native-large-history-search-cancels-held-continuation-and-retains-valid-first-page')
    return repo, repo_id
