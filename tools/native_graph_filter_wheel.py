"""Measure trusted wheel scrolling across real graph pagination on private Xvfb."""

import json
import math
import statistics
import time

from native_pointer import _X11Pointer, require_owned_xvfb

AUTHOR = 'selected@example.test'
OTHER_AUTHOR = 'other@example.test'
HIDDEN = 'bench-excluded'
ROW_HEIGHT = 40
FIRST_PAGE = 40
NOTCHES = 20
STEP = .022

GEOMETRY = """
const list = document.querySelector('.commit-list');
const rect = list.getBoundingClientRect();
const clientX = Math.round(rect.left + Math.min(rect.width * .55, 600));
const clientY = Math.round(rect.top + rect.height * .44);
const row = document.elementFromPoint(clientX, clientY)?.closest('.commit-row[data-commit-oid]');
return row && list.contains(row) ? {clientX, clientY, screenX, screenY, scale: devicePixelRatio} : null;
"""

ARM = """
const list = document.querySelector('.commit-list');
const history = list.querySelector('.graph-history-space');
const mounted = history.querySelector('.virtual-commit-rows');
const callbacks = window.__TAURI_INTERNALS__.callbacks;
if (!(callbacks instanceof Map) || Object.hasOwn(callbacks, 'set')) throw Error('Expected the original Tauri callback map');
const height = () => parseFloat(history.style.height);
const state = {
  initialHeight: height(), initialOffset: list.scrollTop, viewportHeight: list.clientHeight,
  viewport: [innerWidth, innerHeight, devicePixelRatio],
  visibility: document.visibilityState,
  wheels: [], frames: [], pages: [], extents: [],
};
let frameId;
const onFrame = () => {
  state.frames.push([performance.now(), mounted.childElementCount]);
  frameId = requestAnimationFrame(onFrame);
};
const onWheel = event => {
  state.wheels.push({
    at: performance.now(), trusted: event.isTrusted, dy: event.deltaY, mode: event.deltaMode,
    row: !!event.target.closest('.commit-row[data-commit-oid]'),
    inList: list.contains(event.target),
  });
};
const observer = new MutationObserver(() => state.extents.push({at: performance.now(), height: height()}));
observer.observe(history, {attributes: true, attributeFilter: ['style']});
callbacks.set = function(id, deliver) {
  const registeredAt = performance.now();
  return Map.prototype.set.call(this, id, function(data) {
    if (typeof data?.historyTruncated === 'boolean' && Array.isArray(data.commits) && !data.id && !data.path) {
      // Retain the immutable payload to identify the page after the measured window.
      state.pages.push({registeredAt, replyAt: performance.now(), commits: data.commits});
    }
    return deliver.apply(this, arguments);
  });
};
frameId = requestAnimationFrame(onFrame);
list.addEventListener('wheel', onWheel, {passive: true, capture: true});
window.__ownedGraphFilterWheel = {state, finish() {
  delete callbacks.set;
  cancelAnimationFrame(frameId);
  observer.disconnect();
  list.removeEventListener('wheel', onWheel, true);
  return {...state, pages: state.pages.map(({registeredAt, replyAt, commits}) => ({
    registeredAt, replyAt, oids: commits.map(commit => commit.oid)
  })), finalOffset: list.scrollTop, finalHeight: height()};
}};
"""

READ_ROWS = """
const list = document.querySelector('.commit-list');
const viewport = list.getBoundingClientRect();
return [...list.querySelectorAll('.graph-history-space .commit-row[data-commit-oid]')].map(row => {
  const subject = row.querySelector('.subject');
  const box = subject?.getBoundingClientRect();
  const x = box && Math.max(viewport.left, box.left) + 4, y = box && (box.top + box.bottom) / 2;
  const hit = box && document.elementFromPoint(x, y);
  return {oid: row.dataset.commitOid, subject: subject?.textContent.trim(),
    author: row.querySelector('.row-author')?.title,
    hit: !!hit && subject.contains(hit),
    readable: !!box && box.width > 0 && subject.scrollWidth <= subject.clientWidth + 1};
});
"""


def fixture(fixtures, total):
    repo = fixtures.root / 'wheel-filter-fixture'
    repo.mkdir()
    fixtures.git(repo, 'init', '-q', '-b', 'main')
    main_end = total - 6
    items = []

    def make(ref, number, parent, author):
        title = f'Bench {number:06d}'
        payload = 'wheel fixture\n'
        items.append(f'commit refs/heads/{ref}\nmark :{number}\n'
                     f'author {author} 1767225600 +0000\n'
                     f'committer Native Fixture <native@example.test> {1767225600 + number} +0000\n'
                     f'data {len(title)}\n{title}\n'
                     + (f'from :{parent}\n' if parent else '')
                     + f'M 100644 inline fixture.txt\ndata {len(payload)}\n{payload}\n')

    for i in range(1, main_end + 1):
        author = (f'Bench Selected <{AUTHOR}>' if i % 4 != 0 or i == main_end
                  else f'Bench Other <{OTHER_AUTHOR}>')
        make('main', i, i - 1, author)
    for i in range(main_end + 1, total + 1):
        make(HIDDEN, i, main_end - 20 if i == main_end + 1 else i - 1, f'Bench Selected <{AUTHOR}>')
    fixtures.git(repo, 'fast-import', '--quiet', input=''.join(items).encode())
    fixtures.git(repo, 'reset', '--hard', '-q', 'HEAD')
    assert fixtures.git(repo, 'rev-list', '--all', '--count') == str(total)
    return repo


def mounted_rows(driver):
    return driver.script(READ_ROWS)


def assert_initial_labels(driver, head):
    reading = driver.script("""
      const row = document.querySelector('.commit-row[data-commit-oid="' + arguments[0] + '"]');
      const ref = row?.querySelector('[aria-label^="Graph reference main, local branch"]');
      if (!ref) return null;
      const rect = ref.getBoundingClientRect();
      const hit = document.elementFromPoint((rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
      return {text: ref.textContent.trim(), visible: ref.contains(hit), width: rect.width,
        scrollWidth: ref.scrollWidth, clientWidth: ref.clientWidth};
    """, head)
    assert reading and reading['visible'] and 'main' in reading['text'] and reading['width'] > 0, reading
    assert reading['scrollWidth'] <= reading['clientWidth'] + 1, reading
    return reading


def filter_state(driver):
    return driver.script("""
      return {author: !!document.querySelector('.author-column-heading.filtered .author-filter-indicator'),
        refs: document.querySelector('.reference-filter-bar small')?.textContent.trim() || null,
        revealed: !!document.querySelector('[aria-label="Show bench-excluded in graph"]')};
    """)


def send_wheel(driver, *, button, count, arm=False):
    from native_acceptance import private_pointer_point

    point = driver.wait(GEOMETRY)
    xy = private_pointer_point(point)
    display, server = require_owned_xvfb(driver.owned_display, 'wheel burst')
    pid = driver.owned_session_application_pid()
    pointer = _X11Pointer(display)
    try:
        pointer.move(*xy)
        target = pointer.require_owned_window(*xy, pid)
        assert private_pointer_point(driver.wait(GEOMETRY)) == xy, 'The viewport moved before wheel input'
        if arm:
            driver.script(ARM)
            driver.wait('return window.__ownedGraphFilterWheel.state.frames.length >= 2')
        send_ns = []
        deadline = time.monotonic()
        for _ in range(count):
            if (wait := deadline - time.monotonic()) > 0:
                time.sleep(wait)
            if server.poll() is not None or pointer.require_owned_window(*xy, pid) != target:
                raise RuntimeError('The owned display or input target changed')
            send_ns.append(time.monotonic_ns())
            try:
                pointer.button(True, button)
            finally:
                pointer.button(False, button)
            deadline += STEP
    finally:
        pointer.close()
    return send_ns, point


def trusted_burst(driver):
    send_ns, point = send_wheel(driver, button=5, count=NOTCHES, arm=True)
    driver.wait("""
      const s = window.__ownedGraphFilterWheel.state;
      const last = s.wheels.at(-1), extent = s.extents.at(-1);
      return last && extent?.height > s.initialHeight && s.frames.at(-1)?.[0] > Math.max(last.at, extent.at) + 100;
    """, 12)
    reading = driver.script('return window.__ownedGraphFilterWheel.finish()')
    reading['xTestSendNs'] = send_ns
    reading['inputPoint'] = point
    return reading


def gaps_in_window(frames, start, end):
    return [b[0] - a[0] for a, b in zip(frames, frames[1:]) if b[0] >= start and a[0] <= end]


def graph_filter_wheel(driver, fixtures, report, *, size, mode):
    from native_acceptance import restore_ui

    repo = fixture(fixtures, size)
    # Native first page uses the default date order with all visible ref tips.
    rows = fixtures.git(repo, 'log', '--all', '-1200', '--format=%H%x09%ae%x09%s').splitlines()
    initial = {line.split('\t', 1)[0] for line in rows[:FIRST_PAGE]}
    git_rows = {oid: (email, title) for oid, email, title in (line.split('\t', 2) for line in rows)}
    side_only = set(fixtures.git(repo, 'rev-list', HIDDEN, '--not', 'main').splitlines())
    side_tip = fixtures.git(repo, 'rev-parse', HIDDEN)
    head = fixtures.git(repo, 'rev-parse', 'HEAD')
    assert len(initial & side_only) == 6 and git_rows[side_tip][0] == AUTHOR
    before = fixtures.git(repo, 'show-ref')

    def visible(oid):
        return mode == 'plain' or (oid not in side_only and git_rows[oid][0] == AUTHOR)

    restore_ui(driver, repo)
    driver.wait("return !!document.querySelector('#unstaged-files-list')")
    driver.wait('return !!document.querySelector(' + json.dumps(f'.commit-row[data-commit-oid="{side_tip}"]') + ')')
    if mode == 'both':
        driver.click_performance_target('.author-filter-toggle')
        driver.click_scrolled_text('.author-filter-menu button strong', 'Bench Selected', wait_for_ready=True)
        driver.wait("return !!document.querySelector('.author-filter-indicator')")
        assert side_tip in {row['oid'] for row in mounted_rows(driver)}
        driver.activate_visible_by_key(f'[aria-label="Hide {HIDDEN} from graph"]')
        driver.wait("return document.querySelector('.reference-filter-bar small')?.textContent.trim() === 'bench-excluded'")
    expected_filters = {'author': mode == 'both', 'refs': HIDDEN if mode == 'both' else None, 'revealed': mode == 'both'}
    filters_before = filter_state(driver)
    assert filters_before == expected_filters, filters_before
    initial_label = assert_initial_labels(driver, head)
    initial_rows = mounted_rows(driver)
    assert initial_rows and all(row['oid'] in initial and visible(row['oid']) for row in initial_rows), initial_rows
    expected_height = ROW_HEIGHT * sum(visible(oid) for oid in initial)
    assert driver.script("return parseFloat(document.querySelector('.graph-history-space').style.height)") == expected_height

    sample = trusted_burst(driver)
    report['graphFilterWheel'] = {'size': size, 'mode': mode, 'sample': sample}
    assert sample['visibility'] == 'visible' and sample['initialOffset'] == 0, sample
    assert sample['initialHeight'] == expected_height and sample['initialHeight'] > sample['viewportHeight']
    assert len(sample['wheels']) == NOTCHES and all(
        wheel['trusted'] and wheel['inList'] and wheel['dy'] > 0 for wheel in sample['wheels']
    ), sample['wheels']
    first, last = sample['wheels'][0]['at'], sample['wheels'][-1]['at']
    pages = sample['pages']
    assert pages and all(first <= page['registeredAt'] <= page['replyAt'] and page['oids'] for page in pages), pages
    page_set = set().union(*(set(page['oids']) for page in pages))
    assert page_set <= git_rows.keys() and page_set.isdisjoint(initial), pages
    assert sample['finalHeight'] == expected_height + ROW_HEIGHT * sum(visible(oid) for oid in page_set)
    assert sample['finalOffset'] > 0
    frames = sample['frames']
    capacity_rows = math.ceil(sample['viewportHeight'] / ROW_HEIGHT)
    cap = capacity_rows + 2 * max(12, capacity_rows)
    assert 0 < max(frame[1] for frame in frames) <= cap, sample
    grown = next(extent['at'] for extent in sample['extents'] if extent['height'] > expected_height)
    first_grown_frame = next(at for at, _ in frames if at >= grown)
    assert pages[0]['replyAt'] <= grown and pages[0]['registeredAt'] <= last, sample

    checked = mounted_rows(driver)
    assert all(row['oid'] in initial | page_set and visible(row['oid']) for row in checked), checked
    hit_rows = [row for row in checked if row['hit']]
    assert hit_rows and all(row['readable'] and row['subject'] == git_rows[row['oid']][1]
                            and row['author'].endswith(f"<{git_rows[row['oid']][0]}>") for row in hit_rows), hit_rows
    painted_new = next((row for row in hit_rows if row['oid'] in page_set), None)
    assert painted_new, checked
    oid = painted_new['oid']
    assert painted_new['subject'] == git_rows[oid][1], painted_new
    driver.click_performance_target(f'.commit-row[data-commit-oid="{oid}"] .subject')
    driver.wait('return !!document.querySelector(' + json.dumps(f'.commit-row[data-commit-oid="{oid}"][aria-pressed="true"]') + ')')
    driver.wait('return !!document.querySelector(' + json.dumps(
        f'#repository-commit-panel .commit-inspector-revision[title="Commit {oid}"]') + ')')
    assert filter_state(driver) == expected_filters
    # Back to HEAD intentionally clears filters. Scroll back with ordinary
    # wheel input outside the timed interval to check the label in place.
    send_wheel(driver, button=4, count=NOTCHES + 4)
    driver.wait("return document.querySelector('.commit-list').scrollTop <= 1")
    driver.wait('return !!document.querySelector(' + json.dumps(f'.commit-row[data-commit-oid="{head}"]') + ')')
    final_label = assert_initial_labels(driver, head)
    assert filter_state(driver) == expected_filters
    assert fixtures.git(repo, 'show-ref') == before and not fixtures.git(repo, 'status', '--porcelain')
    wheel_gaps = gaps_in_window(frames, first, last)
    report['graphFilterWheel'].update({
        'initialRefLabel': initial_label, 'returnRefLabel': final_label, 'firstPageGrowthAt': grown,
        'selectedAfterWheel': painted_new, 'mountCap': cap,
        'peakMounted': max(frame[1] for frame in frames),
        'wheelFrameGapCount': len(wheel_gaps),
        'medianWheelFrameGapMs': statistics.median(wheel_gaps),
        'peakWheelFrameGapMs': max(wheel_gaps),
        'peakPagingFrameGapMs': max(gaps_in_window(frames, pages[0]['registeredAt'], first_grown_frame)),
        'firstWheelToGrownFrameMs': first_grown_frame - first,
        'firstPageReadyDuringWheelDelivery': pages[0]['replyAt'] <= last,
    })
    report['scenarios'].append('native-graph-wheel-pages-and-selects-readable-commit-with-expected-filters')
    return repo, driver.invoke('open_repository', path=str(repo))['id']
