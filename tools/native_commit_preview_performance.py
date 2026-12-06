"""Measure a real commit-file selection, not a second synthetic IPC invocation."""


def commit_preview_performance(driver, fixtures, report, *, additions=False):
    from native_acceptance import open_ui

    repo = fixtures.repository(commits=1)
    paths = ("first.ts", "second.ts")
    def source(path, version, call, i):
        return f'const {version}_{i} = {call}(a, b, c, d, e, f, g, h, i, j, k, "{path}");'

    revisions = (("before", "oldCall", "Before replacements"), ("after", "newCall", "Add two source files"))
    for version, call, message in (revisions[1:] if additions else revisions):
        for path in paths:
            lines = (f'const name_{i} = "{path}";' for i in range(600)) if additions else (
                source(path, version, call, i) for i in range(400))
            (repo / path).write_text("".join(line + "\n" for line in lines))
        fixtures.git(repo, "add", *paths)
        fixtures.git(repo, "commit", "-qm", message)
    oid = fixtures.git(repo, "rev-parse", "HEAD")
    repo_id = open_ui(driver, repo)
    driver.click_visible(f'.commit-row[data-commit-oid="{oid}"]')
    context = report["performanceContext"]
    context["viewport"] = driver.script("return [innerWidth, innerHeight, devicePixelRatio, navigator.userAgent]")
    context["commitPreviewFixture"] = "600-additions" if additions else "400-replacements"
    context["probeVersion"] = 2
    samples = report["commitPreviewPerformance"] = {"commit": oid}
    for path, action, selector in (
        (paths[0], "firstFile", '.commit-file[aria-label="Open diff for first.ts"]'),
        (paths[1], "nextFile", '[aria-label="Next changed file"]'),
    ):
        expected = f'+const name_0 = "{path}";' if additions else "-" + source(path, "before", "oldCall", 0)
        driver.script("""
          const [selector, path, oid, expected, additions] = arguments;
          const callbacks = window.__TAURI_INTERNALS__.callbacks;
          if (!(callbacks instanceof Map) || Object.hasOwn(callbacks, 'set'))
            throw new Error('Expected an unmodified Tauri renderer callback map');
          window.__previewSample = null;
          let start, reply, text;
          const click = event => {
            if (!event.isTrusted || !event.target.closest(selector)) return;
            start = performance.now();
            document.removeEventListener('click', click, true);
          };
          // Observe the decoded reply immediately before normal callback delivery.
          // Forward every registered callback and its payload unchanged.
          callbacks.set = function(id, deliver) {
            return Map.prototype.set.call(this, id, function(data) {
              if (start !== undefined && data?.oid === oid && data.path === path && typeof data.patch === 'string')
                reply = performance.now();
              return deliver.apply(this, arguments);
            });
          };
          const observer = new MutationObserver(() => {
            if (start === undefined) return;
            const code = document.querySelector(additions ? '.focus-diff-line.addition code' : '.focus-diff-line.deletion code');
            if (code?.textContent !== expected) return;
            const dom = performance.now();
            text ??= dom;
            if (!code.querySelector(additions ? '.syntax-keyword' : '.word-change')) return;
            window.__previewSample = {path, clickToReplyMs: reply === undefined ? null : reply-start,
                                      clickToTextMs: text-start, clickToHighlightMs: dom-start};
            observer.disconnect();
          });
          observer.observe(document.body, {childList:true, subtree:true, characterData:true});
          document.addEventListener('click', click, true);
          window.__stopPreviewSample = () => {
            observer.disconnect(); document.removeEventListener('click', click, true); delete callbacks.set;
          };
        """, selector, path, oid, expected, additions)
        try:
            driver.click_visible(selector)
            reading = driver.wait("return window.__previewSample")
            assert reading["clickToReplyMs"] is not None, "Matching native reply was not observed"
            assert 0 <= reading["clickToReplyMs"] <= reading["clickToTextMs"] <= reading["clickToHighlightMs"], reading
            samples[action] = reading
        finally:
            driver.script("window.__stopPreviewSample()")
    assert fixtures.git(repo, "rev-parse", "HEAD") == oid and not fixtures.git(repo, "status", "--porcelain")
    report["scenarios"].append("commit-preview-first-and-next-file-correct-highlight-after-real-reply")
    return repo, repo_id
