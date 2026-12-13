"""Named terminal profiles across real application restarts, using owned PTYs."""
from contextlib import contextmanager
import json
import os
from pathlib import Path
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
    recorder.write_text(r"""import json, os, signal, subprocess, sys
with open(sys.argv[1], 'a') as output:
    print(json.dumps([sys.argv[2:], os.getcwd(), os.isatty(0), os.isatty(1)]), file=output)
if os.path.isdir('nested folder'):
    os.chdir('nested folder')
    print('oldest-owned-line')
    for i in range(120):
        print('owned row', i)
    print('\x1b[1;38;2;17;123;222mowned-color\x1b[0m')
    print('<gk-owned>history-marker</gk-owned>')
print('Owned terminal ready', flush=True)
# Bound even a background recorder whose test lost its WebDriver session.
signal.alarm(300)
count = 0
for line in sys.stdin:
    if line.strip() == 'exit': break
    if line.strip() == 'recall':
        # A real interactive shell with no inherited commands, startup files
        # or on-disk history. The shell's own in-memory history must survive.
        subprocess.run(['/bin/bash', '--noprofile', '--norc', '-i'], timeout=120,
                       env={'HOME': os.environ['HOME'], 'TERM': os.environ['TERM'],
                            'PATH': '/usr/bin:/bin', 'HISTFILE': '/dev/null',
                            'INPUTRC': '/dev/null', 'PS1': 'GK-RECALL>'}, check=True)
        print('GK-RECALL-DONE', flush=True)
        continue
    if line.strip() == 'recent':
        print('GK-REFRESH-READY', flush=True)
        continue
    if line.strip() == 'retry':
        print('GK-RETRY-READY', flush=True)
        continue
    if line.strip() in ('minimize', 'hide'):
        print('GK-PANEL-' + line.strip().upper(), flush=True)
        continue
    if line.strip() == 'enter':
        os.chdir('owned repin')
        print('entered folder', flush=True)
        continue
    if line.strip() == 'leave':
        os.chdir('..')
        print('left folder', flush=True)
        continue
    if line.strip() != 'probe': continue
    if count == 0:
        os.environ['GK_OWNED_MARKER'] = os.path.basename(os.getcwd())
    count += 1
    print('LIVE:{}:{}:{}'.format(os.environ['GK_OWNED_MARKER'], os.getpid(), count), flush=True)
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

    def verify_next_launch(repo, directory=None, profile=1):
        expected.append([[names[profile], str(repo)], str(directory or repo), True, True])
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
    pin_id = driver.script("""return JSON.parse(localStorage.getItem(
        'git-khronos.terminal.pins.v1:' + arguments[0])).tabs[0].id""", str(repos[0]))

    def saved_output():
        # Renderer repository IDs change between launches. Check native storage,
        # not just the absence of the history view. Never put output in the report.
        repo_id = driver.script("""return document.querySelector(
            '.repo-tab-main[aria-selected=true]').dataset.repositoryTabId""")
        return driver.invoke("read_terminal_history", repoId=repo_id, pinId=pin_id)

    @contextmanager
    def hold_history():
        # Refuse native operations on just this fixture's checkout.
        import fcntl
        history_root = Path(fixtures.env["XDG_DATA_HOME"]) / "org.gitkhronos.desktop/terminal-history-v1"
        checkout_dir, = history_root.iterdir()
        handle = os.open(checkout_dir, os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            yield
        finally:
            os.close(handle)

    history_button = 'gk-terminal-panel .terminal-history-button[aria-label="Terminal history"]'
    assert saved_output() is None
    driver.click_visible(history_button)
    driver.activate_visible_by_key(".terminal-history .history-enable-100", "Keep 100 lines")
    driver.wait("return !!document.querySelector('.terminal-history .history-saved')")
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    # Open on the recorder's rendered response, not the echoed input. Do
    # not wait for a periodic save or include any terminal text in reports.
    session = driver.script("return document.querySelector('.terminal-host.active').dataset.terminalId")
    driver.invoke("write_terminal", sessionId=session, data=list(b"recent\r"))
    driver.wait("""return document.querySelector('.terminal-host.active .xterm-rows')
        ?.textContent.includes('GK-REFRESH-READY')""")
    driver.click_visible(history_button)
    driver.wait("""return document.querySelector('.terminal-history .history-lines')
        ?.textContent.includes('GK-REFRESH-READY')""")
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    report["scenarios"].append("reopened-history-includes-newly-parsed-output")
    prior = saved_output()
    with hold_history():
        driver.invoke("write_terminal", sessionId=session, data=list(b"retry\r"))
        driver.wait("""return document.querySelector('.terminal-host.active .xterm-rows')
            ?.textContent.includes('GK-RETRY-READY')""")
        driver.click_visible(history_button)
        driver.wait("""return !!document.querySelector('.terminal-history [role=alert]')
            && !!document.querySelector('.terminal-history .history-clear:enabled')""")
    assert saved_output() == prior
    # No more PTY output: opening history itself must retry the refused save.
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    driver.click_visible(history_button)
    driver.wait("""return document.querySelector('.terminal-history .history-lines')
        ?.textContent.includes('GK-RETRY-READY') && !document.querySelector('.terminal-history [role=alert]')""")
    assert saved_output() != prior
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    report["scenarios"].append("history-reopen-retries-failed-save-without-new-output")
    # Check the native store while the panel is out of view. Reopening its
    # history would itself request a save and could hide a missed checkpoint.
    for action, button, hidden, restore in (
        ("minimize", "Minimize terminal", ".terminal-panel.minimized", '[aria-label="Restore terminal"]'),
        ("hide", "Hide terminal panel", ".terminal-panel.inactive", launch),
    ):
        marker = "GK-PANEL-" + action.upper()
        driver.invoke("write_terminal", sessionId=session, data=list((action + "\r").encode()))
        driver.wait(f"""return document.querySelector('.terminal-host.active .xterm-rows')
            ?.textContent.includes('{marker}')""")
        driver.click_visible(f'gk-terminal-panel [aria-label="{button}"]')
        driver.wait(f"return !!document.querySelector('{hidden}')")
        deadline = time.monotonic() + 5
        while marker not in json.dumps(saved_output()):
            if time.monotonic() >= deadline:
                raise AssertionError(f"Missing saved output after {action}")
            time.sleep(.05)
        driver.click_visible(restore)
        driver.wait("""return !!document.querySelector('.terminal-panel:not(.inactive):not(.minimized)')""")
        assert driver.script("return document.querySelector('.terminal-host.active').dataset.terminalId") == session
    report["scenarios"].append("minimize-and-hide-save-output-without-replacing-the-pty")
    driver.click_visible("gk-terminal-panel .new-terminal")
    driver.wait(f"return document.querySelectorAll('{tabs}').length === 2")
    verify_next_launch(repos[0])

    # Simulate the saved profile having been removed while the app was closed.
    driver.script("""const key = 'git-khronos.terminal.pins.v1:' + arguments[0];
        const layout = JSON.parse(localStorage.getItem(key));
        layout.tabs[0].profileId = 'removed';
        localStorage.setItem(key, JSON.stringify(layout));""", str(repos[0]))
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    driver.wait("""return document.querySelectorAll('gk-terminal-panel .terminal-tab').length === 1
        && !!document.querySelector('.terminal-tab.active .terminal-pin.pinned')
        && !!document.querySelector('.terminal-saved button')""")
    assert driver.script("""return !document.querySelector('gk-terminal-panel .xterm')
        && !document.activeElement?.closest('gk-terminal-panel')""")
    assert launches() == expected
    snapshot = saved_output()
    assert snapshot["truncated"] and len(snapshot["lines"]) == 100
    driver.wait("return document.querySelector('.terminal-saved')?.textContent.includes('Profile unavailable')")
    driver.activate_visible_by_key(".terminal-saved button", f"Use {names[0]} · {sys.executable}")
    driver.wait("return document.querySelector('.terminal-saved')?.textContent.includes('Start new shell')")
    assert saved_output() == snapshot and launches() == expected
    report["scenarios"].append("missing-profile-repaired-in-place-without-launch-or-history-loss")
    driver.click_visible(history_button)
    driver.wait("""const lines = document.querySelector('.terminal-history .history-lines');
        return !!lines && !!document.querySelector('.terminal-history .history-truncated')
          && lines.textContent.includes('<gk-owned>history-marker</gk-owned>')
          && !lines.querySelector('gk-owned') && !lines.textContent.includes('oldest-owned-line')
          && [...lines.querySelectorAll('.history-bold')].some(run =>
              run.textContent.includes('owned-color') && getComputedStyle(run).color === 'rgb(17, 123, 222)')""")
    assert launches() == expected
    # Block the first baseline read of a fresh shell, not a periodic save.
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    with hold_history():
        driver.click_visible(".terminal-saved button", "Start new shell")
        driver.wait("""return document.querySelector('.terminal-host.active .xterm-rows')
            ?.textContent.includes('Owned terminal ready')""")
        verify_next_launch(repos[0], nested, profile=0)
        driver.click_visible(history_button)
        driver.wait("""return !!document.querySelector('.terminal-history [role=alert]')
            && !!document.querySelector('.terminal-history .history-clear:enabled')""")
    assert saved_output() == snapshot
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    driver.click_visible(history_button)
    driver.wait("""return !!document.querySelector('.terminal-history .history-saved')
        && !document.querySelector('.terminal-history [role=alert]')""")
    recovered = saved_output()
    rows = ["".join(run["text"] for run in line) for line in recovered["lines"]]
    assert any("history-marker" in row for row in rows)
    assert rows.count("Owned terminal ready") == 2
    snapshot = recovered
    report["scenarios"].append("history-reopen-recovers-initial-read-without-losing-prior-output")
    # Hold the only history directory in this fixture to force a real native
    # clear refusal. Release it before restarting so retry can succeed.
    with hold_history():
        driver.activate_visible_by_key(".terminal-history .history-clear", "Clear and turn off")
        driver.wait("""return !!document.querySelector('.terminal-history [role=alert]')""")
    assert saved_output() == snapshot
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    driver.wait("return !!document.querySelector('.terminal-saved button')")
    driver.click_visible(history_button)
    driver.wait("""return document.querySelector('.terminal-history [role=alert]')?.textContent.includes('Saving is off')
        && !document.querySelector('.terminal-history-button.recording, .terminal-history .history-lines')""")
    assert launches() == expected
    driver.activate_visible_by_key(".terminal-history .history-clear", "Retry clear")
    driver.wait("""return !!document.querySelector('.terminal-history .history-enable-100:enabled')
        && !document.querySelector('.terminal-history .history-lines')""")
    assert saved_output() is None
    report["scenarios"].append("failed-clear-keeps-history-off-and-retryable-after-restart")
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    driver.click_visible(".terminal-saved button", "Start new shell")
    driver.wait("return !!document.querySelector('gk-terminal-panel .xterm-screen')")
    verify_next_launch(repos[0], nested, profile=0)
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    driver.wait("return !!document.querySelector('.terminal-saved button')")
    assert saved_output() is None
    assert launches() == expected
    report["scenarios"].append("opt-in-formatted-output-is-bounded-inert-and-stays-cleared-after-restart")
    nested.rmdir()
    driver.click_visible(".terminal-saved button", "Start new shell")
    driver.wait("return document.querySelector('.terminal-error')?.innerText.includes('saved folder')")
    assert launches() == expected
    driver.click_visible(".terminal-error button", "Dismiss")
    driver.click_visible(".terminal-saved button:last-child", "Start at repository root")
    driver.wait("return !!document.querySelector('gk-terminal-panel .xterm-screen')")
    verify_next_launch(repos[0], profile=0)
    report["scenarios"].append("saved-subdirectory-restore-and-explicit-root-recovery")
    assert driver.script(f"return document.querySelectorAll('{tabs}').length === 1")
    driver.click_visible(history_button)
    driver.activate_visible_by_key(".terminal-history .history-enable-100", "Keep 100 lines")
    driver.wait("return !!document.querySelector('.terminal-history .history-saved')")
    driver.activate_visible_by_key(".terminal-history .history-back", "Back to terminal")
    with hold_history():
        driver.click_visible("gk-terminal-panel .terminal-tab-close")
        driver.wait("""return document.querySelector('.terminal-error')?.textContent.includes('saved output')
            && !document.querySelector('gk-terminal-panel .xterm-screen')""")
    assert saved_output() is not None
    driver.activate_visible_by_key(".terminal-error button", "Retry closing terminal")
    driver.wait(f"return !document.querySelector('{tabs}')")
    assert saved_output() is None and launches() == expected
    report["scenarios"].append("retry-pin-cleanup-after-pty-close-without-another-launch")
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(repos[0])
    assert driver.script("""return !document.querySelector('gk-terminal-panel')
        && !localStorage.getItem('git-khronos.terminal.pins.v1:' + arguments[0])""", str(repos[0]))
    assert launches() == expected
    report["scenarios"].append("only-pinned-tabs-restore-and-start-a-new-pty-on-explicit-request")
    from native_terminal_live_scenarios import terminal_live_restart
    terminal_live_restart(driver, repos, report, launch, verify_workspace, verify_next_launch,
                          Path(fixtures.env["XDG_DATA_HOME"]) / "org.gitkhronos.desktop", hold_history)
    assert launches() == expected
    report["terminalProfileLaunches"] = launches()
    assert [checkout_footprint(fixtures, repo, ("fixture.txt",)) for repo in repos] == before
    return repos[0], driver.invoke("open_repository", path=str(repos[0]))["id"]
