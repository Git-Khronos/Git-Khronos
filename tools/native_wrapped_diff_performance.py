"""Packaged WebKitGTK: resize and page through a real, partially stageable wrapped diff."""
from hashlib import sha256


def wrapped_diff_performance(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository("wrapped-diff", commits=1)
    file = repo / "fixture.txt"
    original = b"unchanged first line\n"
    file.write_bytes(original)
    fixtures.git(repo, "add", "--", file.name)
    fixtures.git(repo, "commit", "-qm", "Track wrapped diff fixture")
    head = fixtures.git(repo, "rev-parse", "HEAD")
    index_before = fixtures.git(repo, "rev-parse", ":" + file.name)
    lines = [f"source {i:04}:" + " exact <&> source" * (22 if i % 5 == 2 else 3)
             for i in range(2, 1602)]
    modified = original + ("\n".join(lines) + "\n").encode()
    file.write_bytes(modified)
    patch = (fixtures.git(repo, "diff", "--", file.name) + "\n").encode()
    assert len(patch) < 256_000
    repo_id = open_ui(driver, repo)

    def resize(width):
        driver.request("POST", driver.path("window/rect"), {"width": width, "height": 900})

    resize(1440)
    driver.click_visible(".wip-nav")
    driver.click_visible('[title="View changes in fixture.txt"]')
    driver.click_visible('[data-diff-mode="inline"]')
    if not driver.script("return !!document.querySelector('.diff-workspace.word-wrap')"):
        driver.click_visible(".diff-wrap-toggle, .diff-footer-wrap-toggle")
    driver.wait("return !!document.querySelector('.word-wrap .focus-diff-view.inline.diff-windowed')")
    driver.click_visible('[aria-label="Select added line 2"]')
    driver.wait("""return document.querySelector('[aria-label="Deselect added line 2"]')
      ?.getAttribute('aria-pressed') === 'true';""")
    driver.script("""
      const source = arguments[0];
      const view = document.querySelector('.focus-diff-view');
      view.focus({preventScroll:true});
      const read = () => {
        const bounds = view.getBoundingClientRect();
        const at = fraction => {
          const node = document.elementFromPoint(bounds.left + bounds.width * .5,
            bounds.top + bounds.height * fraction);
          const row = node?.closest('.focus-diff-line.addition');
          const n = Number(row?.dataset.diffNewLine);
          return row && view.contains(row) && n >= 2 && n <= source.length + 1
            && row.querySelector('code')?.textContent === '+' + source[n-2] ? n : null;
        };
        const anchor = view.querySelector('[data-diff-new-line="2"].addition');
        return {viewport: [innerWidth, innerHeight, devicePixelRatio], width: view.clientWidth,
          height: view.clientHeight, top: view.scrollTop, middle: at(.5), lower: at(.85),
          firstHeight: anchor?.getBoundingClientRect().height ?? null,
          focused: document.hasFocus() && document.activeElement === view,
          selected: document.querySelector('.selected-line-actions span')?.textContent === '1 selected',
          mountedRows: view.querySelectorAll('[data-diff-row]').length};
      };
      const probe = window.__wrappedDiffProbe = {read, result: null};
      probe.arm = (phase, before) => {
        probe.result = null;
        const target = phase === 'resize' ? window : view;
        const type = phase === 'resize' ? 'resize' : 'keydown';
        const onInput = event => {
          if (!event.isTrusted || (type === 'keydown' && event.key !== 'PageDown')) return;
          target.removeEventListener(type, onInput, true);
          const start = performance.now();
          const observe = () => {
            const now = read();
            probe.last = now;
            if (now.focused && now.selected && now.middle && now.lower && now.mountedRows > 0
                && now.mountedRows < 100 && (phase === 'resize'
                  ? now.width < before.width && now.firstHeight > before.firstHeight
                  : now.top - before.top >= before.height * .75 && now.middle > before.middle
                    && now.lower > before.lower)) {
              probe.result = {ms: performance.now() - start, ...now};
            } else if (performance.now() - start < 15000) requestAnimationFrame(observe);
          };
          requestAnimationFrame(observe);
        };
        target.addEventListener(type, onInput, true);
      };
    """, lines)

    before = driver.wait("""const s = window.__wrappedDiffProbe.read();
      return s.middle && s.lower && s.focused && s.selected && s.firstHeight && s.mountedRows < 100 ? s : null;""")
    sample = report["wrappedDiffPerformance"] = {"patchBytes": len(patch), "beforeResize": before}
    try:
        for phase, metric, previous in (("resize", "resizeToVerifiedFrameMs", "beforeResize"),
                                         ("pageDown", "pageDownToVerifiedFrameMs", "resize")):
            driver.script("window.__wrappedDiffProbe.arm(arguments[0], arguments[1])", phase, sample[previous])
            if phase == "resize":
                resize(1000)
            else:
                driver.key("\ue00f")  # Trusted Page Down; let the focused viewer handle it.
            try:
                sample[phase] = driver.wait("return window.__wrappedDiffProbe.result", 16)
            except TimeoutError:
                sample["lastObservation"] = driver.script("return window.__wrappedDiffProbe.read()")
                raise
            sample[metric] = sample[phase].pop("ms")
        report["performanceContext"].update({
            "wrappedDiffFixture": sha256(patch).hexdigest(), "layout": "wrapped-inline",
            "windowRects": [[1440, 900], [1000, 900]],
            "observedViewports": [before["viewport"], sample["resize"]["viewport"]],
            "pageThreshold": 0.75,
        })
        assert fixtures.git(repo, "rev-parse", ":" + file.name) == index_before
        driver.click_visible('[aria-label="Selected line actions"] button:not(:disabled)', "Stage")
        driver.wait("""return !!document.querySelector('[aria-label="Unstage fixture.txt"]:not(:disabled)');""")
        expected = fixtures.git(repo, "hash-object", "--stdin", input=original + (lines[0] + "\n").encode())
        assert fixtures.git(repo, "rev-parse", ":" + file.name) == expected
        assert file.read_bytes() == modified and fixtures.git(repo, "rev-parse", "HEAD") == head
        report["scenarios"].append("wrapped-inline-resize-and-trusted-page-down-preserve-exact-partial-stage")
    finally:
        resize(1440)
    return repo, repo_id
