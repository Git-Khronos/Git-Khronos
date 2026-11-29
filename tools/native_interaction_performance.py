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


def measure_interactions(driver, fixtures, repository, other):
    # Exercise an existing pair of tabs, without racing the cold-start probe.
    driver.script("""localStorage.clear();
      localStorage.setItem('git-khronos.open-repositories.v1', JSON.stringify([...arguments]));
      localStorage.setItem('git-khronos.active-repository.v1', arguments[0]);""", str(repository), str(other))
    driver.reload()
    tabs = ".repo-tab-main[data-repository-tab-id]"
    driver.wait(f"return document.querySelectorAll({json.dumps(tabs)}).length === 2 && !!document.querySelector('.commit-row')")
    inactive = tabs + '[aria-selected="false"]'
    results = {"switchTab": observe_action(
        driver, event="click", target=inactive, feedback=[".status-repository-path", str(other)],
        act=lambda: driver.click_visible(inactive),
    )}
    driver.click_visible(inactive)
    driver.wait("return document.querySelector('.status-repository-path')?.textContent.trim() === " + json.dumps(str(repository)))
    selected = driver.wait("""const first = document.querySelector('.commit-row[data-commit-oid]');
      if (!first) return null;
      first.focus({preventScroll: true});
      return first.dataset.commitOid;""")
    results["graphArrow"] = observe_action(
        driver, event="keydown", key="ArrowDown", target=".commit-row",
        feedback=[f'.commit-row.selected:not([data-commit-oid="{selected}"])', None],
        act=lambda: driver.key("\ue015"),
    )

    driver.click_visible(".wip-nav")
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

    operation = "button.activity-status"
    for verb, confirmation in (("Stage", "File staged"), ("Unstage", "File unstaged")):
        button = f'[aria-label="{verb} fixture.txt"]'
        results[verb.lower()] = observe_action(
            driver, event="click", target=button,
            feedback=[operation + ".running", None],
            result=[operation + f'[aria-label="Open Activity Logs: {confirmation}"]', None],
            act=lambda: driver.click_visible(button),
        )
        cached = fixtures.git(repository, "diff", "--cached", "--", "fixture.txt")
        assert bool(cached) == (verb == "Stage"), (verb, cached)
    return results
