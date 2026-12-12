"""Measure the first trusted action in one fresh, large committed diff visit."""

import json
import time


LINES = 3000
OPEN = '.commit-file[aria-label="Open diff for first.ts"]'
NEXT = '[aria-label="Next changed file"]'

ARM = """
const [layout, action, open, next] = arguments;
const rootSelector = layout === 'split' ? '.split-diff.diff-primary-view'
  : '.focus-diff-view.' + layout;
const result = window.__ownedCommitFirstInput = {
  open: null, firstDom: null, firstFrame: null, input: null, result: null, resultFrame: null,
  hostVisibility: document.visibilityState,
};
const stamp = event => {
  const now = performance.now();
  return {at: now, eventDeliveryMs: event.timeStamp > 0 && event.timeStamp <= now
    ? now - event.timeStamp : null};
};
const codeFor = (root, path, number) => {
  const code = root?.querySelector('[data-diff-old-line="' + number + '"] code');
  const expected = 'const before_' + number + ' = "' + path + '";';
  return code && (code.textContent === expected || code.textContent === '-' + expected) ? code : null;
};
const visible = code => {
  if (!code) return false;
  const rect = code.getBoundingClientRect();
  const x = Math.max(0, rect.left) + 4, y = (rect.top + rect.bottom) / 2;
  const hit = document.elementFromPoint(x, y);
  return hit === code || code.contains(hit);
};
const pathIs = path => document.querySelector('.diff-file-identity')?.title === path;
const observeDom = () => {
  const root = document.querySelector(rootSelector);
  if (result.open && result.firstDom === null && pathIs('first.ts') && codeFor(root, 'first.ts', 1)) {
    result.firstDom = performance.now();
    requestAnimationFrame(() => { result.firstFrame = performance.now(); });
    if (action === 'keyboard') observer.disconnect();
  }
  if (action === 'pointer' && result.input && result.result === null
    && pathIs('second.ts') && codeFor(root, 'second.ts', 1)) {
    result.result = performance.now();
    observer.disconnect();
    const confirmDestination = () => {
      if (pathIs('second.ts') && visible(codeFor(document.querySelector(rootSelector), 'second.ts', 1))) {
        result.resultFrame = performance.now();
      } else if (performance.now() - result.input.at < 10000) {
        requestAnimationFrame(confirmDestination);
      }
    };
    requestAnimationFrame(confirmDestination);
  }
};
const observer = new MutationObserver(observeDom);
observer.observe(document.body, {subtree: true, childList: true, characterData: true,
  attributes: true, attributeFilter: ['title', 'class']});
document.addEventListener('click', event => {
  if (!event.isTrusted || event.button !== 0) return;
  if (event.target.closest(open) && !result.open) result.open = stamp(event);
  if (action === 'pointer' && result.firstDom !== null && event.target.closest(next) && !result.input) {
    result.input = stamp(event);
    requestAnimationFrame(() => { result.independentInputFrame = performance.now(); });
  }
}, true);
window.__armOwnedCommitPage = () => {
  const root = document.querySelector(rootSelector);
  const scroller = layout === 'split' ? root?.querySelector('.split-diff-body') : root;
  if (!scroller) throw Error('Expected the diff scroll container');
  // Establish focus without dispatching a key or moving the viewport.
  scroller.focus({preventScroll: true});
  if (document.activeElement !== scroller) throw Error('Expected diff focus');
  const initial = scroller.scrollTop;
  const threshold = initial + .75 * scroller.clientHeight;
  if (scroller.scrollHeight - scroller.clientHeight < threshold) throw Error('Diff is not scrollable');
  scroller.addEventListener('keydown', function onKey(event) {
    if (!event.isTrusted || event.key !== 'PageDown') return;
    scroller.removeEventListener('keydown', onKey, true);
    result.input = stamp(event);
    requestAnimationFrame(() => { result.independentInputFrame = performance.now(); });
  }, true);
  scroller.addEventListener('scroll', function onScroll() {
    if (!result.input || scroller.scrollTop <= initial + 1) return;
    scroller.removeEventListener('scroll', onScroll);
    result.result = performance.now();
    const confirmPage = () => {
      if (pathIs('first.ts') && scroller.scrollTop >= threshold - 1) {
        const rect = scroller.getBoundingClientRect();
        // Search visible row hit targets, not the entire (potentially large) diff DOM.
        for (const fraction of [.45, .55, .65]) {
          const y = rect.top + rect.height * fraction;
          const hit = document.elementFromPoint(rect.left + Math.min(rect.width * .35, 185), y);
          const row = hit?.closest('[data-diff-old-line]');
          const number = Number(row?.dataset.diffOldLine);
          if (number > 1 && row && scroller.contains(row) && visible(codeFor(root, 'first.ts', number))) {
            result.visibleOldLine = number;
            result.pageOffsetPx = scroller.scrollTop - initial;
            result.resultFrame = performance.now();
            return;
          }
        }
      }
      if (performance.now() - result.input.at < 10000) requestAnimationFrame(confirmPage);
    };
    requestAnimationFrame(confirmPage);
  });
};
"""


def commit_first_input(driver, fixtures, report, *, layout, action):
    from native_acceptance import open_ui

    paths = ("first.ts", "second.ts")
    repo = fixtures.repository("large-committed-diffs", commits=1)
    for version in ("before", "after"):
        for path in paths:
            (repo / path).write_text("".join(
                f'const {version}_{line} = "{path}";\n' for line in range(1, LINES + 1)
            ), encoding="utf-8")
        fixtures.git(repo, "add", "--", *paths)
        fixtures.git(repo, "commit", "-qm", version)
    oid = fixtures.git(repo, "rev-parse", "HEAD")
    patch_sizes = [len(fixtures.git(repo, "diff", "HEAD^", "HEAD", "--", path).encode()) + 1 for path in paths]
    assert all(0 < size < 256_000 for size in patch_sizes), patch_sizes
    repo_id = open_ui(driver, repo)
    driver.script("localStorage.setItem('git-khronos.diff.view-mode', arguments[0])", layout)
    driver.reload()
    driver.click_visible(f'.commit-row[data-commit-oid="{oid}"]')
    driver.wait("return !!document.querySelector(" + json.dumps(OPEN) + ")")
    driver.script(ARM, layout, action, OPEN, NEXT)
    driver.click_performance_target(OPEN)
    driver.wait("return window.__ownedCommitFirstInput.firstDom !== null;", 15)
    if action == "keyboard":
        driver.script("window.__armOwnedCommitPage()")
    started = time.monotonic()
    if action == "keyboard":
        driver.key('\ue00f')  # Page Down
    else:
        driver.click_performance_target(NEXT)
    input_round_trip_ms = (time.monotonic() - started) * 1000
    probe = "return window.__ownedCommitFirstInput"
    try:
        sample = driver.wait(probe + ".resultFrame !== null && window.__ownedCommitFirstInput.firstFrame !== null"
                             " ? window.__ownedCommitFirstInput : null;", 15)
    except Exception as error:
        raise AssertionError(f"{layout}/{action} did not reach the exact visible result: {driver.script(probe)}") from error
    open_at, input_at = sample["open"]["at"], sample["input"]["at"]
    assert sample["hostVisibility"] == "visible", sample
    assert open_at <= sample["firstDom"] <= sample["firstFrame"], sample
    assert sample["firstDom"] <= input_at <= sample["result"] <= sample["resultFrame"], sample
    context = report["performanceContext"]
    context["viewport"] = driver.script("return [innerWidth, innerHeight, devicePixelRatio, navigator.userAgent]")
    report["commitFirstInput"] = {
        "commit": oid, "layout": layout, "action": action, "sourceLinesPerRevision": LINES,
        "patchBytes": patch_sizes, "sample": sample,
        "openToDomMs": sample["firstDom"] - open_at,
        "openToFirstFrameCallbackMs": sample["firstFrame"] - open_at,
        "domToInputMs": input_at - sample["firstDom"],
        "inputToResultMs": sample["result"] - input_at,
        "inputToResultFrameCallbackMs": sample["resultFrame"] - input_at,
        "inputDriverRoundTripMs": input_round_trip_ms,
    }
    assert fixtures.git(repo, "rev-parse", "HEAD") == oid and not fixtures.git(repo, "status", "--porcelain")
    report["scenarios"].append(f"commit-first-input-{layout}-{action}-with-visible-exact-source")
    return repo, repo_id
