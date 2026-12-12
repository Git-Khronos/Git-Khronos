"""Exercise exact partial changes against real index and worktree bytes."""
import hashlib
import json
import subprocess
import time

from native_acceptance import open_ui
from native_worktree_scenarios import checkout_footprint


def wrapped_diff_rendering(driver, fixtures, report):
    """Read the real Git diff through the installed renderer, never injected patch data."""
    repository = fixtures.repository("wrapped-diff-rendering", commits=1)
    file = repository / "fixture.txt"
    context = "context line 120" + " long readable source content" * 8
    file.write_text(f"old opening\n{context}\nconst count = 1;\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", file.name)
    fixtures.git(repository, "commit", "-qm", "Before wrapped review")
    file.write_text(f"new opening\n{context}\nconst count = 2;\n", encoding="utf-8")
    repo_id = open_ui(driver, repository)
    before = checkout_footprint(fixtures, repository, (file.name,))
    driver.click_visible(".wip-nav")
    driver.click_visible('[title="View changes in fixture.txt"]')
    driver.wait("return !!document.querySelector('.diff-primary-view')")
    if not driver.script("return document.querySelector('.diff-workspace').classList.contains('word-wrap')"):
        driver.click_visible('.diff-wrap-toggle, .diff-footer-wrap-toggle')
    driver.wait("return !!document.querySelector('.diff-workspace.word-wrap')")
    from native_clipboard_fixture import assert_private_clipboard

    exact = driver.invoke("inspect_working_tree_file", repoId=repo_id, path=file.name, staged=False)
    assert exact["patch"] and not exact["truncated"]
    driver.click_visible('.diff-copy-patch[aria-label="Copy patch"]')
    driver.wait("""return [...document.querySelectorAll('.diff-workspace-footer [role="status"]')]
      .some(status => status.textContent.trim() === 'Patch copied.');""")
    assert_private_clipboard(driver, exact["patch"], '.diff-workspace-footer')
    report["scenarios"].append("native-diff-copies-the-exact-git-patch-without-layout-formatting")
    report["wrappedDiffRendering"] = {}
    for mode in ("split", "hunk", "inline"):
        driver.click_visible(f'[data-diff-mode="{mode}"]')
        observation = driver.wait("""const mode = """ + json.dumps(mode) + """;
          if (document.querySelector('[data-diff-mode="' + mode + '"]')?.getAttribute('aria-pressed') !== 'true') return null;
          const primary = document.querySelector('.diff-primary-view');
          const codes = [...(primary?.querySelectorAll(
            '[data-diff-old-line="2"] code, [data-diff-new-line="2"] code') ?? [])];
          if (codes.length !== (mode === 'split' ? 2 : 1)) return null;
          return { context: codes.map(code => ({
            text: code.textContent, spans: code.querySelectorAll('span').length,
            number: code.querySelector('.syntax-number')?.textContent ?? null
          })), replacementHighlights: [...primary.querySelectorAll('.word-change')]
            .map(span => span.textContent) };""")
        report["wrappedDiffRendering"][mode] = observation
        assert all(code["text"] == " " + context for code in observation["context"]), observation
        assert all(code["number"] == "120" for code in observation["context"]), observation
        assert [code["spans"] for code in observation["context"]] == [3] * (2 if mode == "split" else 1), observation
        assert {"1", "2"} <= set(observation["replacementHighlights"]), observation
        assert checkout_footprint(fixtures, repository, (file.name,)) == before
    report["scenarios"].append("native-wrapped-diff-coalesces-context-and-preserves-text-and-word-highlights")
    return repository, repo_id


def large_diff_file_picker(driver, fixtures, report):
    """A real 400-file checkout must stay bounded without hiding keyboard targets."""
    repository = fixtures.repository("large-diff-file-picker", commits=1)
    paths = ("fixture.txt", *(f"zz-{index:03}.txt" for index in range(1, 400)))
    for name in paths:
        (repository / name).write_text("before\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", *paths)
    fixtures.git(repository, "commit", "-qm", "Track changed file picker fixture")
    for name in paths:
        (repository / name).write_text(f"after {name}\n", encoding="utf-8")
    before = checkout_footprint(fixtures, repository, paths)
    repo_id = open_ui(driver, repository)
    driver.click_visible(".wip-nav")
    driver.click_visible('[title="View changes in fixture.txt"]')
    picker = '.diff-file-position'
    menu = '#diff-file-menu'
    driver.wait("return document.querySelector('.diff-file-position')?.getAttribute('aria-label')"
                " === 'Choose changed file, 1 of 400';", 10)
    driver.click_visible(picker)

    def expect_option(index, name):
        selector = f'{menu} [role="menuitemradio"][aria-posinset="{index}"]'
        count = driver.wait(f"""const option = document.querySelector({json.dumps(selector)});
          if (!option || document.activeElement !== option || option.title !== {json.dumps(name)}
            || option.getAttribute('aria-setsize') !== '400') return null;
          const viewport = option.closest('.diff-file-menu-viewport').getBoundingClientRect();
          const row = option.getBoundingClientRect();
          if (row.top < viewport.top - 1 || row.bottom > viewport.bottom + 1) return null;
          return document.querySelectorAll('#diff-file-menu [role="menuitemradio"]').length;
        """, 10)
        assert 1 <= count < 24, count
        return count

    mounted = [expect_option(1, paths[0])]
    driver.key('\ue010')  # End
    mounted.append(expect_option(400, paths[-1]))
    driver.key('\ue015')  # ArrowDown wraps to the first row.
    mounted.append(expect_option(1, paths[0]))
    driver.key('\ue013')  # ArrowUp wraps to the last row.
    mounted.append(expect_option(400, paths[-1]))
    driver.key('\ue007')  # Enter opens the real Git diff for the last file.
    driver.wait(f"""return !document.querySelector('#diff-file-menu')
      && document.querySelector('.diff-file-identity')?.title === {json.dumps(paths[-1])}
      && document.querySelector('.diff-primary-view')?.textContent.includes({json.dumps("after " + paths[-1])});""",
                10)
    driver.click_visible(picker)
    mounted.append(expect_option(400, paths[-1]))
    driver.key('\ue00c')  # Escape restores trigger focus.
    driver.wait("""return !document.querySelector('#diff-file-menu')
      && document.activeElement === document.querySelector('.diff-file-position');""")
    assert checkout_footprint(fixtures, repository, paths) == before
    report["diffFilePicker"] = {"totalFiles": len(paths), "mountedOptions": mounted}
    report["scenarios"].append("native-large-diff-file-picker-bounded-and-keyboard-reachable")
    return repository, repo_id


def measure_diff_open(driver, selector):
    """Arm a one-shot click-to-row probe in the app's own navigation clock."""
    driver.script("""
      const target = arguments[0];
      const sample = window.__ownedDiffOpen = {click: null, row: null, nextFrame: null};
      const observer = new MutationObserver(() => {
        if (sample.click === null
          || !document.querySelector('.diff-primary-view [data-diff-old-line="1"] code')) return;
        observer.disconnect();
        sample.row = performance.now() - sample.click;
        requestAnimationFrame(() => {
          const now = performance.now();
          sample.nextFrame = now - sample.click;
          sample.worktreeToFrame = now - window.__ownedDiffWorktreeEntry;
        });
      });
      observer.observe(document.documentElement, {subtree: true, childList: true});
      const onClick = event => {
        if (!event.isTrusted || !event.target.closest(target)) return;
        document.removeEventListener('click', onClick, true);
        sample.click = performance.now();
      };
      document.addEventListener('click', onClick, true);
    """, selector)


def measure_first_diff_page_down(driver, *, explicit=False, plain=False):
    """Measure the first trusted scrolling input before scanning the diff DOM."""
    driver.script("""
      const [explicit, plain] = arguments;
      const root = document.querySelector('.diff-primary-view');
      let scroller = root?.querySelector('.split-diff-body') ?? root;
      if (!scroller) throw Error('Expected a diff scroll container');
      if (plain) {
        // Same process, shell, geometry and timing relative to opening, but
        // no Angular scroll listener or diff rows on the scrolled surface.
        const bounds = scroller.getBoundingClientRect();
        const simple = document.createElement('div');
        simple.id = 'owned-plain-scroll-control';
        simple.style.cssText = 'position:fixed;z-index:2147483647;overflow:auto;background:#171722;'
          + `top:${bounds.top}px;left:${bounds.left}px;width:${bounds.width}px;height:${bounds.height}px`;
        const contents = document.createElement('div');
        contents.style.height = scroller.scrollHeight + 'px';
        contents.style.background = 'repeating-linear-gradient(#171722 0 20px,#22223a 20px 40px)';
        simple.append(contents);
        simple.tabIndex = 0;
        document.body.append(simple);
        scroller = simple;
      }
      scroller.focus({preventScroll:true});
      if (document.activeElement !== scroller) throw Error('Diff scroller did not accept focus');
      const initial = scroller.scrollTop;
      const pageThreshold = Math.min(scroller.scrollHeight - scroller.clientHeight, initial + scroller.clientHeight * .75);
      const sample = window.__ownedFirstDiffPageDown = {
        keydown: null, initial, offset: null, scrollEvent: null, nextFrame: null,
        pageThreshold, pageFrame: null, pageOffset: null,
        inputDelivery: null, sourceInViewport: null,
        keyFrame: null, keyTimer: null, explicitOffset: null, offsetWrite: null,
        plain, visibility: document.visibilityState, focusedDocument: document.hasFocus(),
      };
      const onKey = event => {
        if (!event.isTrusted || event.key !== 'PageDown') return;
        scroller.removeEventListener('keydown', onKey, true);
        sample.keydown = performance.now();
        if (event.timeStamp > 0 && event.timeStamp <= sample.keydown) {
          sample.inputDelivery = sample.keydown - event.timeStamp;
        }
        // Independent of scroll delivery: a delayed scroll event alone does
        // not tell us whether a timer, frame callback, or offset could run.
        requestAnimationFrame(() => { sample.keyFrame = performance.now() - sample.keydown; });
        setTimeout(() => { sample.keyTimer = performance.now() - sample.keydown; }, 0);
        if (explicit) {
          event.preventDefault();
          scroller.scrollTo({top: sample.initial + scroller.clientHeight * .875, behavior: 'instant'});
          sample.explicitOffset = scroller.scrollTop;
          sample.offsetWrite = performance.now() - sample.keydown;
        }
      };
      const onScroll = () => {
        if (sample.keydown === null || Math.abs(scroller.scrollTop - sample.initial) <= 1) return;
        scroller.removeEventListener('scroll', onScroll);
        sample.offset = scroller.scrollTop;
        sample.scrollEvent = performance.now() - sample.keydown;
        const observe = () => {
          const elapsed = performance.now() - sample.keydown;
          sample.nextFrame ??= elapsed;
          const bounds = scroller.getBoundingClientRect();
          const target = document.elementFromPoint(bounds.left + bounds.width * .6, bounds.top + bounds.height / 2);
          const source = plain ? target : target?.closest('[data-diff-old-line], [data-diff-new-line]');
          if (source && scroller.contains(source)) {
            sample.sourceInViewport ??= elapsed;
            if (scroller.scrollTop >= pageThreshold - 1) {
              sample.pageOffset = scroller.scrollTop;
              sample.pageFrame = elapsed;
            }
          }
          if (sample.pageFrame === null && elapsed < 5_000) requestAnimationFrame(observe);
        };
        requestAnimationFrame(observe);
      };
      scroller.addEventListener('keydown', onKey, true);
      scroller.addEventListener('scroll', onScroll);
    """, explicit, plain)
    started = time.monotonic()
    driver.key('\ue00f')
    webdriver_round_trip = (time.monotonic() - started) * 1000
    result = driver.wait("""const sample = window.__ownedFirstDiffPageDown;
      return sample?.pageFrame != null ? sample : null;""", timeout=8)
    result["webdriverRoundTrip"] = webdriver_round_trip
    assert 0 <= result["scrollEvent"] <= result["nextFrame"] <= result["pageFrame"], result
    if explicit:
        assert result["explicitOffset"] > result["initial"] + 1, result
    if plain:
        driver.script("document.querySelector('#owned-plain-scroll-control')?.remove()")
    return result


def measure_diff_scroll(driver, mode, *, step=False):
    driver.script("""
      const root = document.querySelector(arguments[0]);
      const start = performance.now();
      const initial = root.scrollTop;
      const maximum = root.scrollHeight - root.clientHeight;
      const sample = window.__ownedDiffScroll = {delivery: null, nextFrame: null, initial, offset: null};
      root.addEventListener('scroll', () => {
        sample.delivery = performance.now() - start;
        sample.offset = root.scrollTop;
        requestAnimationFrame(() => { sample.nextFrame = performance.now() - start; });
      }, {once: true});
      const page = Math.round(root.clientHeight * .75);
      root.scrollTop = arguments[1]
        ? (initial + page <= maximum ? initial + page : Math.max(0, initial - page))
        : (initial > maximum / 2 ? 0 : maximum);
    """, ".split-diff-body" if mode == "split" else ".focus-diff-view", step)
    result = driver.wait("""const sample = window.__ownedDiffScroll;
      return sample?.nextFrame != null && Math.abs(sample.offset - sample.initial) > 1 ? sample : null;""")
    assert 0 <= result["delivery"] <= result["nextFrame"], result
    return result


def large_plain_diff_fixture(fixtures, count):
    """Build the same real Git patch for the packaged and standalone measurements."""
    repository = fixtures.repository("large-plain-diff-rendering", commits=1)
    path = repository / "fixture.txt"
    old = [f'const before_{i:04d} = "<before & context>";' for i in range(count)]
    new = [f'const after_{i:04d} = "<after & context>";' for i in range(count)]
    path.write_text("\n".join(old) + "\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", path.name)
    fixtures.git(repository, "commit", "-qm", "Before large plain diff")
    path.write_text("\n".join(new) + "\n", encoding="utf-8")
    assert fixtures.git(repository, "diff", "--numstat", "--", path.name) == f"{count}\t{count}\t{path.name}"

    return repository, path, old, new

def activate_diff_control_with_keyboard(driver, selector, text):
    # Interactive WSLg WebDriver pointer coordinates can miss controls at host
    # scaling. Exercise keyboard activation instead, without synthetic click
    # events, selector retries after dispatch, or clipboard modifications.
    driver.wait(f"""const matches = [...document.querySelectorAll({json.dumps(selector)})]
      .filter(element => element.matches('button, [role="button"]')
        && !element.matches(':disabled, [aria-disabled="true"]')
        && !element.closest('[inert]') && element.getClientRects().length > 0
        && getComputedStyle(element).visibility === 'visible'
        && ({json.dumps(text)} === null || element.textContent.trim() === {json.dumps(text)}));
      if (matches.length !== 1) return false;
      matches[0].focus({{preventScroll: true}});
      return document.activeElement === matches[0];""")
    driver.key('\ue007')


def large_plain_diff_rendering(driver, fixtures, report, *, measure=False, first_input=False, explicit_page_down=False,
                               plain_scroll_control=False, keyboard_activation=False, verify_clipboard=True,
                               settled_entry=False):
    """The exact Git patch is readable without allocating a syntax element for each line."""
    def activate(selector, label=None):
        if keyboard_activation:
            activate_diff_control_with_keyboard(driver, selector, label)
        else:
            driver.click_visible(selector, label)

    count = 3_000 if measure else 800
    repository, path, old, new = large_plain_diff_fixture(fixtures, count)
    patch_bytes = len(fixtures.git(repository, "diff", "--", path.name).encode()) + 1
    assert patch_bytes < 256_000, patch_bytes
    repo_id = open_ui(driver, repository)
    before = checkout_footprint(fixtures, repository, (path.name,))
    if measure:
        driver.script("window.__ownedDiffWorktreeEntry = performance.now()")
    activate(".wip-nav")
    if settled_entry:
        driver.script("""window.__ownedDiffWorktreeSettled = false;
          requestAnimationFrame(() => requestAnimationFrame(() => {
            window.__ownedDiffWorktreeSettled = true;
          }));""")
        driver.wait("return window.__ownedDiffWorktreeSettled")
    open_file = '[title="View changes in fixture.txt"]'
    if measure:
        measure_diff_open(driver, open_file)
    activate(open_file)
    driver.wait("return !!document.querySelector('.diff-primary-view')")
    if measure:
        observed = driver.wait("""const sample = window.__ownedDiffOpen;
          return sample?.nextFrame != null ? {row: sample.row, nextFrame: sample.nextFrame,
            worktreeToFrame: sample.worktreeToFrame} : null;""")
        assert 0 <= observed["row"] <= observed["nextFrame"] <= observed["worktreeToFrame"], observed
        report["largeDiffPerformance"] = {"patchBytes": patch_bytes, "openMs": observed, "scrollMs": {}, "steadyScrollMs": []}
        if first_input:
            report["largeDiffPerformance"]["firstPageDownMs"] = measure_first_diff_page_down(
                driver, explicit=explicit_page_down, plain=plain_scroll_control,
            )

    windowed_package = driver.script("return !!document.querySelector('.diff-document-toggle')")
    report["largePlainDiffRendering"] = {}
    for mode in ("hunk", "inline", "split"):
        activate(f'[data-diff-mode="{mode}"]')
        if windowed_package:
            mounted = driver.wait("""const viewport = document.querySelector('.diff-windowed');
              const rows = viewport?.querySelectorAll('[data-diff-row]').length;
              if (!rows || viewport.clientHeight === 0) return null;
              return {rows, height: viewport.clientHeight};""")
            assert mounted["rows"] <= (mounted["height"] + 480) // 22 + 4, mounted
        if measure:
            report["largeDiffPerformance"]["scrollMs"][mode] = measure_diff_scroll(driver, mode)
            if mode == "hunk":
                report["largeDiffPerformance"]["steadyScrollMs"] = [
                    measure_diff_scroll(driver, mode, step=True) for _ in range(6)
                ]
        observation = driver.wait(f"""const mode = {json.dumps(mode)};
          if (document.querySelector('[data-diff-mode="' + mode + '"]')?.getAttribute('aria-pressed') !== 'true') return null;
          const split = mode === 'split';
          const old = [...document.querySelectorAll(split ? '.split-side.deletion code' : '.focus-diff-line.deletion code')];
          const next = [...document.querySelectorAll(split ? '.split-side.addition code' : '.focus-diff-line.addition code')];
          if ({json.dumps(windowed_package)} ? !(old.length || next.length) : (old.length !== {count} || next.length !== {count})) return null;
          return {{
            old: old.map(code => [Number(code.closest('[data-diff-old-line]').dataset.diffOldLine), code.textContent]),
            next: next.map(code => [Number(code.closest('[data-diff-new-line]').dataset.diffNewLine), code.textContent]),
            tokenElements: [...old, ...next].reduce((total, code) => total + code.children.length, 0),
          }};
        """)
        if not measure or windowed_package:
            assert observation["tokenElements"] == 0, (mode, observation["tokenElements"])
        for index, text in observation["old"]:
            assert 1 <= index <= count and text == "-" + old[index - 1], (mode, index, text)
        for index, text in observation["next"]:
            assert 1 <= index <= count and text == "+" + new[index - 1], (mode, index, text)
        report["largePlainDiffRendering"][mode] = {
            "changeLines": count * 2, "tokenElements": observation["tokenElements"],
            "sampledLines": len(observation["old"]) + len(observation["next"]),
        }
    if windowed_package:
        exact = driver.invoke("inspect_working_tree_file", repoId=repo_id, path=path.name, staged=False)
        assert exact["patch"] and not exact["truncated"]
        if verify_clipboard:
            from native_clipboard_fixture import assert_private_clipboard
            activate('.diff-copy-patch[aria-label="Copy patch"]')
            driver.wait("""return [...document.querySelectorAll('.diff-workspace-footer [role="status"]')]
              .some(status => status.textContent.trim() === 'Patch copied.');""")
            assert_private_clipboard(driver, exact["patch"], '.diff-workspace-footer')
        activate('.diff-document-toggle[aria-pressed="false"]')
        assert driver.wait("return document.querySelector('.diff-full-document')?.textContent") == exact["patch"]
        activate('.diff-document-toggle[aria-pressed="true"]')

    assert checkout_footprint(fixtures, repository, (path.name,)) == before
    if measure:
        report["largeDiffPerformance"]["fontPolicy"] = driver.script("""
          const root = getComputedStyle(document.documentElement);
          return {ui: root.getPropertyValue('--font-ui').trim(),
            mono: root.getPropertyValue('--font-mono').trim()};
        """)
    if windowed_package and not measure:
        activate('[data-diff-mode="inline"]')
        activate('[aria-label="Jump to change 1"]')
        activate('[aria-label="Select removed line 1"]')
        driver.script("const list = document.querySelector('.focus-diff-view'); list.scrollTop = list.scrollHeight")
        try:
            driver.wait("""return !!document.querySelector('[aria-label="Select added line 800"]')
              && !document.querySelector('[aria-label="Deselect removed line 1"]');""")
            activate('[aria-label="Select added line 800"]')
        except TimeoutError:
            report["endScrollProbe"] = driver.script("""const list = document.querySelector('.focus-diff-view');
              const rows = list.querySelectorAll('[data-diff-row]');
              const last = rows[rows.length - 1];
              return {top: list.scrollTop, extent: list.scrollHeight, height: list.clientHeight,
                first: rows[0]?.dataset.diffRow, last: last?.dataset.diffRow,
                lastRowBottom: last?.getBoundingClientRect().bottom, viewportBottom: list.getBoundingClientRect().bottom,
                activeControl: document.activeElement?.getAttribute('aria-label')};
            """)
            raise
        driver.wait("return document.querySelector('.selected-line-actions span')?.textContent === '4 selected';")
        activate('[aria-label="Selected line actions"] button:not(:disabled)', 'Stage')
        driver.wait("""return !!document.querySelector('[aria-label="Unstage fixture.txt"]:not(:disabled)');""")
        staged = fixtures.git(repository, "show", f":{path.name}")
        assert staged.splitlines() == [new[0], *old[1:-1], new[-1]]
        assert path.read_text(encoding="utf-8").splitlines() == new
        assert fixtures.git(repository, "rev-parse", "HEAD") == before["head"]
        report["scenarios"].append("native-windowed-diff-stages-recycled-row-selections-only")
    report["scenarios"].append("native-large-diff-performance-preserves-exact-patch" if measure
                               else "native-large-plain-diff-keeps-exact-text-without-token-elements")
    return repository, repo_id


def stage_after_patch_like_source_text(driver, fixtures, report):
    repository = fixtures.repository("ui-patch-like-source-text", 2)
    file = repository / "fixture.txt"
    file.write_bytes(b"-- old heading\nkeep one\nkeep two\nold tail\n")
    fixtures.git(repository, "add", "--", file.name)
    fixtures.git(repository, "commit", "-qm", "Before patch-like heading")
    head = fixtures.git(repository, "rev-parse", "HEAD")
    current = b"++ new heading\nkeep one\nkeep two\nnew tail"
    file.write_bytes(current)
    repo_id = open_ui(driver, repository)
    driver.click_visible(".wip-nav")
    driver.click_visible('[title="View changes in fixture.txt"]')
    driver.click_visible('[data-diff-mode="inline"]')
    driver.wait("""const diff = document.querySelector('[aria-label="Diff viewer"]');
      return diff?.querySelector('.diff-additions')?.textContent.trim() === '+2'
        && diff.querySelector('.diff-deletions')?.textContent.trim() === '−2';""")
    assert driver.script("""return [...document.querySelectorAll('.focus-diff-line')].some(row =>
      row.textContent.includes('No newline at end of file') && !row.hasAttribute('data-diff-old-line')
        && !row.hasAttribute('data-diff-new-line'));""")
    driver.click_visible('[aria-label="Select added line 4"]:not(:disabled)')
    driver.click_visible('[aria-label="Selected line actions"] button:not(:disabled)', 'Stage')
    driver.wait("""return !!document.querySelector('[aria-label="Unstage fixture.txt"]:not(:disabled)');""")
    staged = fixtures.git(repository, "diff", "--cached", "--", file.name)
    assert "-old tail\n+new tail\n\\ No newline at end of file" in staged, staged
    assert "--- old heading" not in staged and "+++ new heading" not in staged, staged
    assert fixtures.git(repository, "rev-parse", "HEAD") == head
    assert file.read_bytes() == current
    report["scenarios"].append("native-ui-stages-later-lines-without-selecting-patch-like-source-content")
    return repository, repo_id


def unterminated_final_line_actions(driver, fixtures, report):
    repository = fixtures.repository("partial-unterminated-final-line", 2)
    file = repository / "fixture.txt"
    original, changed = b"old final line", b"new final line"
    file.write_bytes(original)
    fixtures.git(repository, "add", "--", file.name)
    fixtures.git(repository, "commit", "-qm", "Before unterminated line change")
    head = fixtures.git(repository, "rev-parse", "HEAD")
    file.write_bytes(changed)
    repo_id = open_ui(driver, repository)

    def index_is(expected):
        return fixtures.git(repository, "rev-parse", f":{file.name}") == fixtures.git(
            repository, "hash-object", "--stdin", input=expected,
        )

    def apply(action, index, staged=False):
        preview = driver.invoke("inspect_working_tree_file", repoId=repo_id, path=file.name, staged=staged)
        assert not preview["truncated"]
        return driver.invoke("apply_working_tree_lines", repoId=repo_id, path=file.name,
                             staged=staged, hunkIndex=0, lineIndices=[index],
                             action=action, expectedPatch=preview["patch"])

    driver.click_visible(".wip-nav")
    driver.click_visible('[title="View changes in fixture.txt"]')
    driver.click_visible('[data-diff-mode="split"]')
    driver.wait("""return [...document.querySelectorAll('.split-row')].some(row =>
      row.querySelector('[data-side="Before"]').textContent.includes('old final line') &&
      row.querySelector('[data-side="After"]').textContent.includes('new final line'));""")
    driver.click_visible('[data-diff-mode="inline"]')
    driver.click_visible('[aria-label="Select added line 1"]:not(:disabled)')
    driver.wait("""return !!document.querySelector('[aria-label="Deselect removed line 1"][aria-pressed="true"]');""")
    driver.click_visible('[aria-label="Selected line actions"] button:not(:disabled)', 'Stage')
    driver.wait("""return !!document.querySelector('[aria-label="Unstage fixture.txt"]:not(:disabled)');""")
    assert index_is(changed) and file.read_bytes() == changed
    report["scenarios"].append("native-ui-stages-unterminated-final-line-as-one-replacement")

    apply("unstage", 0, staged=True)
    assert index_is(original) and file.read_bytes() == changed
    report["scenarios"].append("native-unstage-restores-the-unterminated-index-without-changing-the-worktree")

    initial = driver.invoke("load_discard_recoveries", repoId=repo_id)
    assert not initial
    apply("discard", 1)
    assert index_is(original) and file.read_bytes() == original
    recovery = driver.invoke("load_discard_recoveries", repoId=repo_id)
    assert len(recovery) == 1, recovery
    driver.invoke("apply_saved_discard", repoId=repo_id, id=recovery[0]["id"], reverse=False)
    assert index_is(original) and file.read_bytes() == changed
    report["scenarios"].append("native-final-line-discard-and-recovery-preserve-exact-bytes-and-the-index")

    expanded = b"first revised line\nsecond revised line"
    file.write_bytes(expanded)
    try:
        apply("stage", 2)
    except RuntimeError as error:
        assert "partialFinalNewline" in str(error), str(error)
    else:
        raise AssertionError("Staging joined lines after the retained unterminated context")
    assert index_is(original) and file.read_bytes() == expanded
    assert fixtures.git(repository, "rev-parse", "HEAD") == head
    report["scenarios"].append("native-partial-stage-refuses-to-concatenate-final-lines")
    return repository, repo_id


def discard_with_compact_blank_context(driver, fixtures, report):
    repository = fixtures.repository("discard-compact-blank-context", 2)
    file = repository / "fixture.txt"
    original = b"keep before\n\nold first\n\nkeep between\nold second\n\nkeep after\n"
    changed = original.replace(b"old", b"new")
    file.write_bytes(original)
    fixtures.git(repository, "add", "--", file.name)
    fixtures.git(repository, "commit", "-qm", "Before edits around blank context")
    fixtures.git(repository, "config", "diff.suppressBlankEmpty", "true")
    file.write_bytes(changed)
    repo_id = open_ui(driver, repository)
    head = fixtures.git(repository, "rev-parse", "HEAD")
    preview = driver.invoke("inspect_working_tree_file", repoId=repo_id, path=file.name, staged=False)
    assert not preview["truncated"] and " keep before\n\n-old first\n+new first\n\n" in preview["patch"]
    index = fixtures.git(repository, "ls-files", "--stage", "-z")
    config = (repository / ".git/config").read_bytes()
    driver.invoke("apply_working_tree_lines", repoId=repo_id, path=file.name, staged=False,
                  hunkIndex=0, lineIndices=[0, 1], action="discard", expectedPatch=preview["patch"])
    assert file.read_bytes() == original.replace(b"old second", b"new second")
    captures = driver.invoke("load_discard_recoveries", repoId=repo_id)
    assert len(captures) == 1, captures
    driver.invoke("apply_saved_discard", repoId=repo_id, id=captures[0]["id"], reverse=False)
    assert file.read_bytes() == changed
    assert fixtures.git(repository, "ls-files", "--stage", "-z") == index
    assert fixtures.git(repository, "rev-parse", "HEAD") == head
    assert (repository / ".git/config").read_bytes() == config
    report["scenarios"].append("native-compact-blank-diff-context-preserves-partial-discard-and-recovery")
    return repository, repo_id


def diff_line_selection(driver, fixtures, report):
    stage_after_patch_like_source_text(driver, fixtures, report)
    unterminated_final_line_actions(driver, fixtures, report)
    partial_line_endings_match_git(driver, fixtures, report)
    partial_selection_across_diff_layouts(driver, fixtures, report)
    return discard_with_compact_blank_context(driver, fixtures, report)


def partial_line_endings_match_git(driver, fixtures, report):
    """Compare two edits within one hunk against an independent Git index."""
    name, sibling = "fixture.txt", "sibling.txt"
    records = []
    for ending, linebreak in (("lf", b"\n"), ("crlf", b"\r\n")):
        for final_newline in (True, False):
            label = f"{ending}-{'terminated' if final_newline else 'unterminated'}"
            terminator = linebreak if final_newline else b""

            def content(header, neighbor, tail):
                return linebreak.join((header, b"keep", neighbor, b"another unchanged", tail)) + terminator

            original = content(b"old header", b"old neighbor", b"old tail")
            working = content(b"new header", b"new neighbor", b"new tail")
            after_stage = content(b"new header", b"old neighbor", b"new tail")
            after_unstage = content(b"new header", b"old neighbor", b"old tail")

            def initialize(suffix):
                repo = fixtures.repository(f"partial-line-{label}-{suffix}", commits=2)
                fixtures.git(repo, "config", "core.autocrlf", "false")
                (repo / ".gitattributes").write_bytes(b"fixture.txt -text\n")
                (repo / name).write_bytes(original)
                (repo / sibling).write_bytes(b"original sibling\n")
                fixtures.git(repo, "add", "--", name, sibling, ".gitattributes")
                fixtures.git(repo, "commit", "-qm", "Prepare line-ending fixture")
                (repo / sibling).write_bytes(b"sibling already staged\n")
                fixtures.git(repo, "add", "--", sibling)
                (repo / sibling).write_bytes(b"sibling also modified\n")
                (repo / name).write_bytes(working)
                return repo

            product = initialize("app")
            oracle = initialize("git")

            def git_bytes(repo, *args):
                # The text helper strips trailing bytes and normalizes CRLF.
                return subprocess.run(
                    ["git", "-C", str(repo), "--no-optional-locks", *args],
                    env=fixtures.env, check=True, capture_output=True, timeout=10,
                ).stdout

            identity = git_bytes(oracle, "show-ref")
            assert git_bytes(product, "show-ref") == identity
            assert git_bytes(product, "ls-files", "--stage", "-z") == git_bytes(oracle, "ls-files", "--stage", "-z")
            patch = git_bytes(oracle, "diff", "--", name)
            assert patch.count(b"\n@@ ") == 1, patch
            record = {"lineEnding": ending, "finalNewline": final_newline}

            def compare(step, expected):
                # Stock Git stages a known image, without depending on the
                # app's patch parsing, edit grouping, or selection projection.
                (oracle / name).write_bytes(expected)
                fixtures.git(oracle, "add", "--", name)
                (oracle / name).write_bytes(working)
                expected_blob = git_bytes(oracle, "cat-file", "blob", f":{name}")
                actual_blob = git_bytes(product, "cat-file", "blob", f":{name}")
                assert actual_blob == expected_blob == expected, (label, step, actual_blob.hex(), expected_blob.hex())
                assert git_bytes(product, "ls-files", "--stage", "-z") == git_bytes(oracle, "ls-files", "--stage", "-z")
                for repo in (product, oracle):
                    assert git_bytes(repo, "show-ref") == identity
                    assert (repo / name).read_bytes() == working
                    assert (repo / sibling).read_bytes() == b"sibling also modified\n"
                record[step] = {"indexBlobSha256": hashlib.sha256(actual_blob).hexdigest(),
                                "workingFileSha256": hashlib.sha256(working).hexdigest()}
                report["scenarios"].append(f"native-selected-line-{step}-{label}-matches-git-byte-for-byte")

            repo_id = open_ui(driver, product)
            driver.click_visible(".wip-nav")
            driver.click_visible(f'[aria-label="View changes in {name}"]')
            driver.click_visible('[data-diff-mode="inline"]')
            driver.click_visible('[aria-label="Select added line 1"]:not(:disabled)')
            driver.click_visible('[aria-label="Select added line 5"]:not(:disabled)')
            actions = '[aria-label="Selected line actions"] button:not(:disabled)'
            driver.click_visible(actions, "Stage")
            driver.wait(f"""return !!document.querySelector('[aria-label="Unstage {name}"]:not(:disabled)');""")
            compare("stage", after_stage)

            driver.click_visible('[aria-label="Close diff"]')
            driver.click_visible(f'[aria-label="View staged changes in {name}"]')
            driver.click_visible('[aria-label="Select added line 5"]:not(:disabled)')
            driver.click_visible(actions, "Unstage")
            driver.wait("""return document.querySelector('.activity-status')?.textContent.includes('Selected lines unstaged');""")
            compare("unstage", after_unstage)
            records.append(record)
    report["lineEndingParity"] = records
    return product, repo_id


def partial_selection_across_diff_layouts(driver, fixtures, report):
    repo = fixtures.repository("diff-layout-selection", commits=2)
    name = "fixture.txt"
    file = repo / name
    long_line = b"a reusable token " * 33
    original = [b"header", b"\told " + long_line, b"keep between",
                b"old unselected", b"another context line", b"\tspace-only change", b"end"]
    changed = [*original]
    changed[1] = b"\tnew " + long_line
    changed[3] = b"new unselected"
    changed[5] = b"  space-only change"

    def as_bytes(lines):
        return b"\n".join(lines) + b"\n"

    file.write_bytes(as_bytes(original))
    fixtures.git(repo, "add", "--", name)
    fixtures.git(repo, "commit", "-qm", "Prepare diff layout selection")
    file.write_bytes(as_bytes(changed))
    repo_id = open_ui(driver, repo)
    before = checkout_footprint(fixtures, repo, (name,))
    driver.click_visible(".wip-nav")
    driver.click_visible(f'[aria-label="View changes in {name}"]')
    driver.click_visible('[data-diff-mode="inline"]')
    if driver.script("return !!document.querySelector('.diff-workspace.word-wrap')"):
        driver.click_visible(".diff-wrap-toggle, .diff-footer-wrap-toggle")
        driver.wait("return !document.querySelector('.diff-workspace.word-wrap');")

    native_diff = driver.invoke("inspect_working_tree_file", repoId=repo_id, path=name, staged=False)
    assert not native_diff["truncated"] and native_diff["patch"].count("\n@@ ") == 1
    for line in (2, 6):
        driver.click_scrolled_text(f'[aria-label="Select added line {line}"]', wait_for_ready=True)
    selection = '[aria-label="Selected line actions"]'
    driver.wait(f"""return document.querySelector({(selection + ' span')!r})?.textContent === '4 selected';""")
    driver.click_visible(".diff-wrap-toggle, .diff-footer-wrap-toggle")
    driver.wait("""const code = document.querySelector('.word-wrap [data-diff-new-line="2"].addition code');
      return !!code && getComputedStyle(code).whiteSpace === 'pre-wrap';""")

    driver.click_visible('[aria-label="Preferences"]')
    driver.click_visible("#preferences-tab-editor")
    tab_width = '[aria-label="Diff viewer tab width"]'
    driver.click_scrolled_text(tab_width, wait_for_ready=True)
    driver.key("\ue010")  # End selects 8 spaces.
    driver.key("\ue007")
    driver.wait(f"""return document.querySelector({tab_width!r})?.selectedOptions[0]?.textContent === '8 spaces';""")
    driver.click_visible('[aria-label="Close preferences"]')
    driver.click_visible('[data-diff-mode="hunk"]')
    driver.wait("""return [...document.querySelectorAll('.focus-diff-line.line-selected.addition')]
      .map(row => row.getAttribute('data-diff-new-line')).join(',') === '2,6'""")

    driver.click_visible('[data-diff-mode="split"]')
    split = driver.wait("""const code = document.querySelector('.split-diff-body [data-diff-new-line="2"].addition code');
      if (!code || getComputedStyle(code).tabSize !== '8' || getComputedStyle(code).whiteSpace !== 'pre-wrap') return false;
      const selected = (side, attribute) => [...document.querySelectorAll('.split-diff-body [data-side="' + side + '"].line-selected')]
        .map(row => row.getAttribute(attribute));
      const selectedShadow = getComputedStyle(code.closest('.split-side')).boxShadow;
      const unselected = document.querySelector('.split-diff-body [data-diff-new-line="4"].addition');
      return { before: selected('Before', 'data-diff-old-line'), after: selected('After', 'data-diff-new-line'),
        visibleSelection: !!unselected && selectedShadow !== 'none'
          && selectedShadow !== getComputedStyle(unselected).boxShadow };""")
    assert split == {"before": ["2", "6"], "after": ["2", "6"], "visibleSelection": True}, split
    assert checkout_footprint(fixtures, repo, (name,)) == before
    assert driver.invoke("inspect_working_tree_file", repoId=repo_id, path=name, staged=False) == native_diff

    driver.click_visible(selection + " button:not(:disabled)", "Stage")
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Selected lines staged');")
    expected = [*original]
    expected[1], expected[5] = changed[1], changed[5]
    staged = subprocess.run(
        ["git", "-C", str(repo), "cat-file", "blob", f":{name}"], env=fixtures.env,
        check=True, capture_output=True, timeout=10,
    ).stdout
    assert staged == as_bytes(expected), staged
    after = checkout_footprint(fixtures, repo, (name,))
    for field in ("head", "branch", "references", "configSha256", "files"):
        assert after[field] == before[field], field
    report["lineSelectionAcrossLayouts"] = {"splitHighlights": split, "stagedBlobSha256": hashlib.sha256(staged).hexdigest(),
                                            "width": 8, "wrapped": True}
    report["scenarios"].append("native-wrap-tab-width-and-split-stage-only-the-reviewed-lines")
    return repo, repo_id


def nested_hunk_discard(driver, fixtures, report):
    repository = fixtures.repository("nested-hunk-discard", 2)
    relative = "src/deep/résumé notes.txt"
    edited = repository / relative
    sibling = edited.with_name("sibling.txt")
    edited.parent.mkdir(parents=True)
    baseline = "".join(f"line {number:02}\n" for number in range(1, 25)).encode()
    edited.write_bytes(baseline)
    sibling.write_bytes(b"baseline sibling\n")
    fixtures.git(repository, "add", "--", relative, str(sibling.relative_to(repository)))
    fixtures.git(repository, "commit", "-qm", "Before nested hunk discard")
    staged = baseline.replace(b"line 08", b"staged eight")
    edited.write_bytes(staged)
    fixtures.git(repository, "add", "--", relative)
    remaining = staged.replace(b"line 18", b"keep eighteen")
    working = remaining.replace(b"line 02", b"discard two")
    edited.write_bytes(working)
    sibling.write_bytes(b"keep sibling\n")
    index = (repository / ".git/index").read_bytes()
    head = fixtures.git(repository, "rev-parse", "HEAD")

    def assert_state(expected):
        assert edited.read_bytes() == expected
        assert sibling.read_bytes() == b"keep sibling\n"
        assert (repository / ".git/index").read_bytes() == index
        assert fixtures.git(repository, "rev-parse", "HEAD") == head

    repo_id = open_ui(driver, repository)
    driver.click_visible(".wip-nav")
    driver.click_visible(f'[aria-label="View changes in {relative}"]')
    driver.click_visible('[data-diff-mode="hunk"]')
    action = '[data-diff-hunk="0"] .focus-hunk-actions button.discard'
    driver.click_scrolled_text(action, "Discard Hunk", wait_for_ready=True)
    driver.wait("return document.querySelector('#file-confirmation-operation')?.textContent === 'Discard hunk';")
    assert_state(working)
    driver.click_scrolled_text(".confirmation-dialog .confirm-action", "Discard hunk", wait_for_ready=True)
    driver.wait("""return !!document.querySelector('.toolbar .tool-button[title^="Undo Discard Hunk"]:not(:disabled)');""")
    assert_state(remaining)
    report["scenarios"].append("native-ui-discards-only-the-selected-nested-hunk-and-keeps-index-bytes")

    report["nestedHunkDiscardRestart"] = driver.restart_application()
    repo_id = open_ui(driver, repository)
    captures = driver.invoke("load_discard_recoveries", repoId=repo_id)
    assert len(captures) == 1, captures
    capture = captures[0]
    assert capture["paths"] == [relative] and not capture["restored"], capture
    assert not capture["pathsError"] and capture["contentSha256"], capture
    driver.click_visible('[aria-label="Main menu"]')
    driver.click_scrolled_text(".app-menu-popover [role=menuitem] strong", "Recovery History",
                               wait_for_ready=True)
    driver.click_scrolled_text('.recovery-dialog .operation-captures[aria-label="Discarded changes"] button',
                               "Open discarded-change recovery…", wait_for_ready=True)
    driver.wait("return document.querySelector('.saved-discards-dialog [aria-label=\"Files in this capture\"]')"
                f"?.textContent.includes({json.dumps(relative)});")
    driver.click_text(".saved-discards-dialog button", "Recover…")
    driver.click_scrolled_text('[role="alertdialog"] .confirm-action', "Recover changes", wait_for_ready=True)
    driver.wait("""return !document.querySelector('[role=alertdialog]')
      && document.activeElement?.textContent.trim() === 'Open discarded-change recovery…';""")
    assert_state(working)
    report["scenarios"].append("native-nested-hunk-capture-recovers-exact-bytes-after-restart")

    preview = driver.invoke("inspect_working_tree_file", repoId=repo_id, path=relative, staged=False)
    assert not preview["truncated"] and preview["patch"].count("@@ -") == 2
    drift = working.replace(b"discard two", b"new edit two")
    edited.write_bytes(drift)
    try:
        driver.invoke("apply_working_tree_hunk", repoId=repo_id, path=relative, staged=False,
                      hunkIndex=0, action="discard", expectedPatch=preview["patch"])
    except RuntimeError as error:
        assert "staleDiffSelection" in str(error), str(error)
    else:
        raise AssertionError("The package accepted the stale nested hunk")
    assert_state(drift)
    saved = driver.invoke("load_discard_recoveries", repoId=repo_id)
    assert [item["id"] for item in saved] == [capture["id"]], saved
    report["scenarios"].append("native-nested-hunk-refuses-stale-patch-without-writing-or-creating-a-capture")
    return repository, repo_id
