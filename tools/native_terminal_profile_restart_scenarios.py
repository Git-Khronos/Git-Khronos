"""Named terminal profiles across real application restarts, using owned PTYs."""
import json
import sys
import time

from native_worktree_scenarios import checkout_footprint


def terminal_profile_restart(driver, fixtures, report):
    repos = [fixtures.repository("profile-" + name, commits=2) for name in ("alpha", "beta")]
    before = [checkout_footprint(fixtures, repo, ("fixture.txt",)) for repo in repos]
    program = fixtures.root / "owned terminal program"
    program.symlink_to(sys.executable)
    recorder = fixtures.root / "record.py"
    records = fixtures.root / "launches.jsonl"
    recorder.write_text("""import json, os, sys
with open(sys.argv[1], 'a') as output:
    print(json.dumps([sys.argv[2:], os.getcwd(), os.isatty(0), os.isatty(1)]), file=output)
if os.path.isdir('nested folder'): os.chdir('nested folder')
print('Owned terminal ready', flush=True)
for line in sys.stdin:
    if line.strip() == 'exit': break
""")
    panel = "gk-configured-tools-panel"
    launch = '[title="Open repository terminal (Alt+T or Ctrl+`)"]'
    tabs = "gk-terminal-panel .terminal-tab"
    names = ["Owned alternative", "Owned preferred"]

    def launches():
        return [json.loads(row) for row in records.read_text().splitlines()] if records.exists() else []

    def preferences():
        driver.click_visible('[aria-label="Preferences"]')
        driver.activate_visible_by_key("#preferences-tab-terminal")
        driver.wait(f"return !!document.querySelector('{panel}')")

    def fill(selector, value):
        driver.wait("return !!document.querySelector(" + json.dumps(selector + ":enabled") + ")")
        driver.script("""const field = document.querySelector(arguments[0]);
          field.value = arguments[1]; field.dispatchEvent(new Event('input', {bubbles:true}));""", selector, value)

    def verify_workspace(repo):
        driver.wait("""return document.querySelectorAll('.repo-tab-main[role=tab]').length === 2
          && !!document.querySelector('.commit-row')
          && document.querySelector('.status-repository-path')?.textContent.trim() === """ + json.dumps(str(repo)), 45)

    driver.wait("return !!document.querySelector('gk-root')")
    driver.script("""
        localStorage.setItem('git-khronos.open-repositories.v1', JSON.stringify(arguments[0]));
        localStorage.setItem('git-khronos.active-repository.v1', arguments[0][1]);
        localStorage.setItem('git-khronos.remote.auto-fetch-minutes', '0');
    """, list(map(str, repos)))
    driver.reload()
    verify_workspace(repos[1])
    preferences()
    for i, name in enumerate(names):
        driver.activate_visible_by_key(panel + " button", "New program profile")
        fill('[name=toolName]', name)
        fill('[name=toolExecutable]', str(program) if i else sys.executable)
        for n, arg in enumerate(("-I", str(recorder), str(records), name, "{repository}"), 1):
            driver.activate_visible_by_key(panel + " button", "Add argument")
            fill(f'[aria-label="Program argument {n}"]', arg)
        if i:
            driver.click_scrolled_text(panel + " .default-choice", "Use for new terminal tabs", wait_for_ready=True)
        driver.activate_visible_by_key(panel + " button", "Save program profile")
        driver.wait(f"return document.querySelectorAll('{panel} .profiles button').length === {i+1}")
    driver.click_visible('[aria-label="Close preferences"]')
    report["profileRestarts"] = [driver.restart_application()]
    verify_workspace(repos[1])
    preferences()
    driver.wait("""const labels = [...document.querySelectorAll('gk-configured-tools-panel .profiles button')].map(b=>b.textContent);
        return labels.length === 2 && labels.some(l=>l.includes('Owned preferred') && l.includes('default terminal'))
          && labels.some(l=>l.includes('Owned alternative') && !l.includes('default terminal'));""")
    driver.click_visible('[aria-label="Close preferences"]')
    assert not launches()
    expected = []

    def verify_next_launch(repo, directory=None):
        expected.append([[names[1], str(repo)], str(directory or repo), True, True])
        deadline = time.monotonic() + 8
        while len(launches()) < len(expected) and time.monotonic() < deadline:
            time.sleep(.025)
        assert launches() == expected, launches()

    for repo in reversed(repos):
        if repo == repos[0]:
            driver.click_visible('.repo-tab-main[role=tab][aria-label^="profile-alpha"]')
            verify_workspace(repo)
        driver.click_visible(launch)
        driver.wait("""return [...document.querySelectorAll('gk-terminal-panel [role=tab]')].some(
            tab=>tab.textContent.includes('Owned preferred'))""")
        verify_next_launch(repo)
        driver.click_visible("gk-terminal-panel .terminal-tab-close")
        driver.wait(f"return !document.querySelector('{tabs}')")
    report["scenarios"].append("restarted-default-profile-uses-selected-checkout-for-both-ptys")
    program.unlink()
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    assert launches() == expected
    driver.click_visible(launch)
    driver.wait("return document.querySelector('gk-terminal-panel .terminal-error')?.innerText.includes('Terminal unavailable')")
    assert driver.script(f"return !document.querySelector('{tabs}')")
    assert launches() == expected
    report["missingTerminalMessage"] = driver.script(
        "return document.querySelector('gk-terminal-panel .terminal-error span').innerText")
    assert names[1] in report["missingTerminalMessage"] and "ENOENT" in report["missingTerminalMessage"]
    # Restoring only the executable must let the original profile retry in place.
    nested = repos[0] / "nested folder"
    nested.mkdir()
    program.symlink_to(sys.executable)
    driver.activate_visible_by_key("gk-terminal-panel .terminal-error button", "Try again")
    driver.wait("""return [...document.querySelectorAll('gk-terminal-panel [role=tab]')].some(
        tab=>tab.textContent.includes('Owned preferred')) && !document.querySelector('gk-terminal-panel .terminal-error')""")
    verify_next_launch(repos[0])
    report["scenarios"].append("missing-default-after-restart-does-not-open-a-fallback-terminal")
    driver.click_visible("gk-terminal-panel .terminal-pin")
    driver.wait("return !!document.querySelector('.terminal-pin.pinned')")
    driver.wait("return JSON.parse(localStorage.getItem('git-khronos.terminal.pins.v1:' + "
                + json.dumps(str(repos[0])) + "))?.tabs[0]?.cwd === " + json.dumps(str(nested)))
    driver.click_visible("gk-terminal-panel .new-terminal")
    driver.wait(f"return document.querySelectorAll('{tabs}').length === 2")
    verify_next_launch(repos[0])

    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    driver.wait("""return document.querySelectorAll('gk-terminal-panel .terminal-tab').length === 1
        && !!document.querySelector('.terminal-tab.active .terminal-pin.pinned')
        && !!document.querySelector('.terminal-saved button')""")
    assert driver.script("""return !document.querySelector('gk-terminal-panel .xterm')
        && !document.activeElement?.closest('gk-terminal-panel')""")
    assert launches() == expected
    driver.click_visible(".terminal-saved button", "Start new shell")
    driver.wait("return !!document.querySelector('gk-terminal-panel .xterm-screen')")
    verify_next_launch(repos[0], nested)
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    driver.wait("return !!document.querySelector('.terminal-saved button')")
    nested.rmdir()
    driver.click_visible(".terminal-saved button", "Start new shell")
    driver.wait("return document.querySelector('.terminal-error')?.innerText.includes('saved folder')")
    assert launches() == expected
    driver.click_visible(".terminal-error button", "Dismiss")
    driver.click_visible(".terminal-saved button:last-child", "Start at repository root")
    driver.wait("return !!document.querySelector('gk-terminal-panel .xterm-screen')")
    verify_next_launch(repos[0])
    report["scenarios"].append("saved-subdirectory-restore-and-explicit-root-recovery")
    assert driver.script(f"return document.querySelectorAll('{tabs}').length === 1")
    report["terminalProfileLaunches"] = launches()
    driver.click_visible("gk-terminal-panel .terminal-tab-close")
    driver.wait(f"return !document.querySelector('{tabs}')")
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    assert driver.script("""return !document.querySelector('gk-terminal-panel')
        && !localStorage.getItem('git-khronos.terminal.pins.v1:' + arguments[0])""", str(repos[0]))
    assert launches() == expected
    assert [checkout_footprint(fixtures, repo, ("fixture.txt",)) for repo in repos] == before
    report["scenarios"].append("only-pinned-tabs-restore-and-start-a-new-pty-on-explicit-request")
    return repos[0], driver.invoke("open_repository", path=str(repos[0]))["id"]
