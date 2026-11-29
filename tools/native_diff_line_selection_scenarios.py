"""Exercise exact partial changes against real index and worktree bytes."""
import json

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
        requestAnimationFrame(() => { sample.nextFrame = performance.now() - sample.click; });
      });
      observer.observe(document.documentElement, {subtree: true, childList: true});
      const onClick = event => {
        if (!event.isTrusted || !event.target.closest(target)) return;
        document.removeEventListener('click', onClick, true);
        sample.click = performance.now();
      };
      document.addEventListener('click', onClick, true);
    """, selector)


def measure_first_diff_page_down(driver):
    """Measure the first trusted scrolling input before scanning the diff DOM."""
    driver.script("""
      const root = document.querySelector('.diff-primary-view');
      const scroller = root?.querySelector('.split-diff-body') ?? root;
      if (!scroller) throw Error('Expected a diff scroll container');
      scroller.focus({preventScroll:true});
      if (document.activeElement !== scroller) throw Error('Diff scroller did not accept focus');
      const sample = window.__ownedFirstDiffPageDown = {
        keydown: null, initial: scroller.scrollTop, offset: null, scrollEvent: null, nextFrame: null,
      };
      const onKey = event => {
        if (!event.isTrusted || event.key !== 'PageDown') return;
        scroller.removeEventListener('keydown', onKey, true);
        sample.keydown = performance.now();
      };
      const onScroll = () => {
        if (sample.keydown === null || Math.abs(scroller.scrollTop - sample.initial) <= 1) return;
        scroller.removeEventListener('scroll', onScroll);
        sample.offset = scroller.scrollTop;
        sample.scrollEvent = performance.now() - sample.keydown;
        requestAnimationFrame(() => { sample.nextFrame = performance.now() - sample.keydown; });
      };
      scroller.addEventListener('keydown', onKey, true);
      scroller.addEventListener('scroll', onScroll);
    """)
    driver.key('\ue00f')
    result = driver.wait("""const sample = window.__ownedFirstDiffPageDown;
      return sample?.nextFrame != null ? sample : null;""")
    assert 0 <= result["scrollEvent"] <= result["nextFrame"], result
    return result


def measure_diff_scroll(driver, mode):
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
      root.scrollTop = initial > maximum / 2 ? 0 : maximum;
    """, ".split-diff-body" if mode == "split" else ".focus-diff-view")
    result = driver.wait("""const sample = window.__ownedDiffScroll;
      return sample?.nextFrame != null && Math.abs(sample.offset - sample.initial) > 1 ? sample : null;""")
    assert 0 <= result["delivery"] <= result["nextFrame"], result
    return result


def large_plain_diff_rendering(driver, fixtures, report, *, measure=False, first_input=False):
    """The exact Git patch is readable without allocating a syntax element for each line."""
    repository = fixtures.repository("large-plain-diff-rendering", commits=1)
    path = repository / "fixture.txt"
    count = 3_000 if measure else 800
    old = [f'const before_{i:04d} = "<before & context>";' for i in range(count)]
    new = [f'const after_{i:04d} = "<after & context>";' for i in range(count)]
    path.write_text("\n".join(old) + "\n", encoding="utf-8")
    fixtures.git(repository, "add", "--", path.name)
    fixtures.git(repository, "commit", "-qm", "Before large plain diff")
    path.write_text("\n".join(new) + "\n", encoding="utf-8")
    assert fixtures.git(repository, "diff", "--numstat", "--", path.name) == f"{count}\t{count}\t{path.name}"

    patch_bytes = len(fixtures.git(repository, "diff", "--", path.name).encode()) + 1
    assert patch_bytes < 256_000, patch_bytes
    repo_id = open_ui(driver, repository)
    before = checkout_footprint(fixtures, repository, (path.name,))
    driver.click_visible(".wip-nav")
    open_file = '[title="View changes in fixture.txt"]'
    if measure:
        measure_diff_open(driver, open_file)
    driver.click_visible(open_file)
    driver.wait("return !!document.querySelector('.diff-primary-view')")
    if measure:
        observed = driver.wait("""const sample = window.__ownedDiffOpen;
          return sample?.nextFrame != null ? {row: sample.row, nextFrame: sample.nextFrame} : null;""")
        assert 0 <= observed["row"] <= observed["nextFrame"], observed
        report["largeDiffPerformance"] = {"patchBytes": patch_bytes, "openMs": observed, "scrollMs": {}}
        if first_input:
            report["largeDiffPerformance"]["firstPageDownMs"] = measure_first_diff_page_down(driver)

    report["largePlainDiffRendering"] = {}
    for mode in ("hunk", "inline", "split"):
        driver.click_visible(f'[data-diff-mode="{mode}"]')
        observation = driver.wait(f"""const mode = {json.dumps(mode)};
          if (document.querySelector('[data-diff-mode="' + mode + '"]')?.getAttribute('aria-pressed') !== 'true') return null;
          const split = mode === 'split';
          const old = [...document.querySelectorAll(split ? '.split-side.deletion code' : '.focus-diff-line.deletion code')];
          const next = [...document.querySelectorAll(split ? '.split-side.addition code' : '.focus-diff-line.addition code')];
          if (old.length !== {count} || next.length !== {count}) return null;
          return {{
            old: old.map(code => code.textContent),
            next: next.map(code => code.textContent),
            tokenElements: [...old, ...next].reduce((total, code) => total + code.children.length, 0),
          }};
        """)
        if not measure:
            assert observation["tokenElements"] == 0, (mode, observation["tokenElements"])
        assert observation["old"] == ["-" + line for line in old], mode
        assert observation["next"] == ["+" + line for line in new], mode
        if measure:
            report["largeDiffPerformance"]["scrollMs"][mode] = measure_diff_scroll(driver, mode)
        report["largePlainDiffRendering"][mode] = {
            "changeLines": count * 2, "tokenElements": observation["tokenElements"],
        }
    assert checkout_footprint(fixtures, repository, (path.name,)) == before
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
    return discard_with_compact_blank_context(driver, fixtures, report)
