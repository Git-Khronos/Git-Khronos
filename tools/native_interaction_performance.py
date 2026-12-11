"""Measure trusted inputs against visible renderer state on owned Git fixtures."""
import json


def observe_action(driver, *, event, target, feedback, act, result=None, key=None):
    """Offsets use one WebView clock and describe DOM observations, never paint."""
    driver.script("""
      const [eventName, target, feedback, result, key] = arguments;
      const sample = window.__ownedInteraction = {
        deliveryMs: null, feedbackMs: null, feedbackFromEventMs: null,
        progressDomMs: null, confirmedResultDomMs: null,
      };
      function matches(condition) {
        if (!condition) return false;
        const [selector, text] = condition;
        const element = document.querySelector(selector);
        return !!element?.getClientRects().length && (text === null || element.textContent.trim() === text);
      }
      function input(event) {
        if (!event.isTrusted || !(event.target instanceof Element)
          || !event.target.closest(target) || (key && event.key !== key)) return;
        document.removeEventListener(eventName, input, true);
        const dispatched = performance.now();
        const timestamp = event.timeStamp;
        // WebView implementations that don't expose a comparable event clock
        // still report handler-to-DOM intervals, not a fabricated input delay.
        if (timestamp > 0 && timestamp <= dispatched) sample.deliveryMs = dispatched - timestamp;
        function observe() {
          const elapsed = performance.now() - dispatched;
          const showingFeedback = matches(feedback);
          const showingResult = result && matches(result);
          if (result && showingFeedback && sample.progressDomMs === null) sample.progressDomMs = elapsed;
          // A quick operation can finish between frames. Its confirmed result
          // is valid first feedback even when the progress state never paints.
          if (sample.feedbackMs === null && (showingFeedback || showingResult)) {
            sample.feedbackMs = elapsed;
            if (sample.deliveryMs !== null) sample.feedbackFromEventMs = elapsed + sample.deliveryMs;
          }
          if (showingResult) sample.confirmedResultDomMs = elapsed;
          if (elapsed < 5_000 && (result ? sample.confirmedResultDomMs === null : sample.feedbackMs === null)) {
            requestAnimationFrame(observe);
          }
        }
        requestAnimationFrame(observe);
      }
      document.addEventListener(eventName, input, true);
    """, event, target, feedback, result, key)
    act()
    phase = "confirmedResultDomMs" if result else "feedbackMs"
    return driver.wait(f"const sample = window.__ownedInteraction; return sample?.{phase} != null ? sample : null;",
                       timeout=8)


def observe_repository_switch(driver, selector, path, head):
    # A new footer alone does not mean history is usable. The destination's
    # own HEAD row rules out counting a still-visible row from the old view.
    return observe_action(
        driver, event="click", target=selector,
        feedback=[".status-repository-path", str(path)],
        result=[f'.commit-row[data-commit-oid="{head}"]', None],
        act=lambda: driver.click_performance_target(selector),
    )


def observe_working_file(driver):
    # An immediate selection and the right file's usable diff are separate.
    # Scope both to the same literal fixture so a previous diff cannot win.
    button = '.file-name-button[aria-label="View changes in fixture.txt"]'
    target = f"#unstaged-files-list {button}"
    assert not driver.script("""
      return !!document.querySelector('.diff-workspace')
        || !!document.querySelector(arguments[0])?.closest('.file-row.selected');
    """, target)
    sample = observe_action(
        driver, event="click", target=target,
        feedback=[f"#unstaged-files-list .file-row.selected {button}", None],
        result=['.diff-workspace:has(.diff-file-identity[title="fixture.txt"]) .focus-diff-line.addition code',
                "+replacement line"],
        act=lambda: driver.click_performance_target(target),
    )
    driver.click_performance_target(".diff-back")
    driver.wait("return !document.querySelector('.diff-workspace')")
    return sample


def measure_workspace_switches(driver, repository, other, head):
    layouts = [
        {"id": "performance-alternate", "name": "Performance alternate", "repositoryPaths": [str(other)],
         "activeRepositoryPath": str(other)},
        {"id": "performance-history", "name": "Performance history", "repositoryPaths": [str(repository)],
         "activeRepositoryPath": str(repository)},
    ]
    driver.script("""localStorage.clear();
      localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(arguments[0]));
      localStorage.setItem('git-khronos.active-workspace.v1', arguments[0][0].id);""", layouts)
    driver.reload()
    driver.wait("return document.querySelector('.status-repository-path')?.textContent.trim() === " + json.dumps(str(other)))

    def open_menu(layout):
        driver.click_performance_target(".workspace-toggle")
        return '.workspace-list [role=menuitemradio][aria-label^=' + json.dumps(layout["name"] + ",") + ']'

    uncached = observe_repository_switch(driver, open_menu(layouts[1]), repository, head)
    driver.click_performance_target(open_menu(layouts[0]))
    driver.wait("return document.querySelector('.status-repository-path')?.textContent.trim() === " + json.dumps(str(other)))
    cached = observe_repository_switch(driver, open_menu(layouts[1]), repository, head)
    return {"switchWorkspaceUncached": uncached, "switchWorkspaceCached": cached}


def measure_interactions(driver, fixtures, repository, other):
    # Exercise an existing pair of tabs, without racing the cold-start probe.
    driver.script("""localStorage.clear();
      localStorage.setItem('git-khronos.open-repositories.v1', JSON.stringify([...arguments]));
      localStorage.setItem('git-khronos.active-repository.v1', arguments[0]);""", str(repository), str(other))
    driver.reload()
    tabs = ".repo-tab-main[data-repository-tab-id]"
    inactive = tabs + '[aria-selected="false"]'
    head = fixtures.git(repository, "rev-parse", "HEAD").strip()
    alternate_head = fixtures.git(other, "rev-parse", "HEAD").strip()
    initial_head = f'.commit-row[data-commit-oid="{head}"]'
    driver.wait(f"""return document.querySelectorAll({json.dumps(tabs)}).length === 2
      && document.querySelector('.status-repository-path')?.textContent.trim() === {json.dumps(str(repository))}
      && !!document.querySelector({json.dumps(initial_head)});""")
    results = {
        "switchTab": observe_repository_switch(driver, inactive, other, alternate_head),
        "switchToHistoryTab": observe_repository_switch(driver, inactive, repository, head),
    }
    selected = driver.wait("""const first = document.querySelector('.commit-row[data-commit-oid]');
      if (!first) return null;
      first.focus({preventScroll: true});
      return first.dataset.commitOid;""")
    results["graphArrow"] = observe_action(
        driver, event="keydown", key="ArrowDown", target=".commit-row",
        feedback=[f'.commit-row.selected:not([data-commit-oid="{selected}"])', None],
        act=lambda: driver.key("\ue015"),
    )

    driver.click_performance_target(".wip-nav")
    filter_input = 'input[aria-label="Filter changed files"]'
    driver.wait(f"""const field = document.querySelector({json.dumps(filter_input)});
      if (!field?.getClientRects().length) return false;
      field.focus();
      return document.activeElement === field;""")
    results["typeFileFilter"] = observe_action(
        driver, event="keydown", key="f", target=filter_input, feedback=[".file-filter-count", None],
        act=lambda: driver.key("f"),
    )
    # Scope the list before staging so the same file is reachable regardless
    # of the fixture's path order or the renderer's virtual window.
    for key in "ixture.txt":
        driver.key(key)

    results["openWorkingFile"] = observe_working_file(driver)

    operation = "button.activity-status"
    for verb, confirmation in (("Stage", "File staged"), ("Unstage", "File unstaged")):
        button = f'[aria-label="{verb} fixture.txt"]'
        results[verb.lower()] = observe_action(
            driver, event="click", target=button,
            feedback=[operation + ".running", None],
            result=[operation + f'[aria-label="Open Activity Logs: {confirmation}"]', None],
            act=lambda: driver.click_performance_target(button),
        )
        cached = fixtures.git(repository, "diff", "--cached", "--", "fixture.txt")
        assert bool(cached) == (verb == "Stage"), (verb, cached)

    results.update(measure_workspace_switches(driver, repository, other, head))
    return results
