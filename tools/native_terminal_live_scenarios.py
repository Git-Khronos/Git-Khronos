"""Owned live PTYs and a separate, disposable comparison server. Never use a default tmux socket."""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path


def _without_tmux(driver, repos, report, verify_workspace, verify_next_launch):
    # Model pins saved on a previous boot with tmux installed. Use the two
    # actual configured recorder profiles, not an injected shell command.
    alpha, beta = repos
    driver.script("""
        const tools = JSON.parse(localStorage.getItem('git-khronos.tools.v1'));
        const profiles = tools.profiles.filter(p => p.role === 'terminal');
        const preferred = profiles.find(p => p.id === tools.defaultTerminalId);
        const other = profiles.find(p => p.id !== preferred.id);
        for (const [index, cwd] of arguments[0].entries()) {
            const tabs = [
                {id:'ordinary', title:'Saved ' + index, cwd, profileId:other.id},
                {id:'job', title:'Job ' + index, cwd, profileId:preferred.id, background:true}
            ];
            localStorage.setItem('git-khronos.terminal.pins.v1:' + cwd, JSON.stringify({
                tabs, activeId:index ? 'ordinary' : 'job', visible:true, minimized:!!index, height:240
            }));
        }
    """, list(map(str, repos)))
    report["profileRestarts"].append(driver.restart_application())
    verify_workspace(alpha)
    panel = ".terminal-panel:not(.inactive)"

    def layout(index):
        driver.wait(f"""const panel = document.querySelector('{panel}');
            const tabs = [...(panel?.querySelectorAll('.terminal-tab-main') ?? [])];
            return tabs.length === 2 && tabs[0].textContent.trim() === 'Saved {index}'
                && tabs[1].textContent.trim() === 'Job {index}'
                && tabs[{1-index}].getAttribute('aria-selected') === 'true'
                && panel.classList.contains('minimized') === {json.dumps(bool(index))};""")

    layout(0)
    driver.wait(f"return !!document.querySelector('{panel} .terminal-live-unavailable')")
    assert driver.script("""return !document.querySelector('gk-terminal-panel .xterm')
        && !document.activeElement?.closest('gk-terminal-panel')
        && !document.querySelector('.terminal-live-ended, .terminal-reattach')""")
    driver.click_visible(f'.repo-tab-main[aria-label^="{beta.name}"]')
    verify_workspace(beta)
    layout(1)
    driver.click_visible(panel + ' [aria-label="Restore terminal"]')
    driver.wait(f"return document.querySelector('{panel} .terminal-resizer')?.ariaValueNow === '240'")
    driver.click_visible(panel + " .terminal-saved button", "Start new shell")
    verify_next_launch(beta, profile=0)
    driver.click_visible(f'.repo-tab-main[aria-label^="{alpha.name}"]')
    verify_workspace(alpha)
    layout(0)
    driver.wait(f"return !!document.querySelector('{panel} .terminal-live-unavailable')")
    driver.click_visible(panel + " .terminal-forget")
    driver.wait(f"""return document.querySelector('{panel} .terminal-sessions')
        ?.textContent.includes('session may still be running')""")
    driver.click_visible(panel + " .terminal-sessions button", "Cancel")
    layout(0)
    driver.click_visible(panel + " .terminal-forget")
    driver.click_visible(panel + " .terminal-confirm-forget")
    driver.wait(f"""const tabs = document.querySelectorAll('{panel} .terminal-tab-main');
        return tabs.length === 1 && tabs[0].textContent.trim() === 'Saved 0'
            && !document.querySelector('{panel} .xterm')""")
    assert driver.script("""
        const ids = cwd => JSON.parse(localStorage.getItem('git-khronos.terminal.pins.v1:' + cwd))
            .tabs.map(tab => tab.id).join(',');
        return ids(arguments[0]) === 'ordinary' && ids(arguments[1]) === 'ordinary,job';
    """, str(alpha), str(beta))
    report["scenarios"].append("without-tmux-confirm-forget-only-unavailable-tab")
    driver.click_visible(panel + " .new-terminal")
    verify_next_launch(alpha)
    driver.wait(f"return document.querySelectorAll('{panel} .terminal-tab').length === 2")
    report["scenarios"].append("without-tmux-restore-two-layouts-and-start-only-explicit-ordinary-tabs")


def terminal_live_restart(driver, repos, report, launch, verify_workspace, verify_next_launch, data, hold_history):
    tmux = Path("/usr/bin/tmux")
    if sys.platform == "linux" and not tmux.exists() and not Path("/usr/local/bin/tmux").exists():
        _without_tmux(driver, repos, report, verify_workspace, verify_next_launch)
    if sys.platform != "linux" or not tmux.is_file() or not os.access(tmux, os.X_OK):
        report["liveTerminal"] = {"skipped": "Needs Linux with /usr/bin/tmux"}
        return

    alpha, beta = repos
    panel = ".terminal-panel:not(.inactive) "
    live = panel + ".terminal-tab.active.live .terminal-pin.pinned"
    host = panel + ".terminal-host.active"
    sessions = panel + ".terminal-sessions-button"
    tab_count = f"document.querySelectorAll('{panel}.terminal-tab').length"
    pins = {}
    pids = {}
    transitions = []
    report["liveTerminal"] = {"restarts": transitions, "recorderPids": pids}

    def key(repo):
        # A process restart invalidates native repository IDs, not the pinned tab ID.
        repo_id = driver.script("""return document.querySelector(
            '.repo-tab-main[aria-label^="' + arguments[0] + '"]').dataset.repositoryTabId""", repo.name)
        return {"repoId": repo_id, "pinId": pins[repo]}

    def state(repo, expected):
        deadline = time.monotonic() + 10
        while True:
            actual = driver.invoke("live_terminal_state", **key(repo))
            if actual == expected:
                return
            if time.monotonic() >= deadline:
                raise AssertionError(f"{repo.name}: expected {expected}, got {actual}")
            time.sleep(.05)

    def output(repo, count):
        # Inspect only the synthetic marker, not arbitrary terminal output.
        pid = driver.wait(f"""const rows = document.querySelectorAll('{host} .xterm-rows > div');
            const found = [...rows].map(row => row.textContent.match(/LIVE:{repo.name}:(\\d+):{count}\\b/))
                .find(Boolean);
            return found && Number(found[1]);""")
        assert pid > 0 and pids.setdefault(repo.name, pid) == pid

    def send(data):
        session_id = driver.script(f"return document.querySelector('{host}').dataset.terminalId")
        driver.invoke("write_terminal", sessionId=session_id, data=list(data))

    def prompts(*commands):
        expected = ["GK-RECALL>" + command for command in commands]
        driver.wait(f"""const rows = document.querySelectorAll('{host} .xterm-rows > div');
            const lines = [...rows].map(row => row.textContent.replaceAll('\\u00a0', ' ').trimEnd())
                .filter(line => line.startsWith('GK-RECALL>'));
            return JSON.stringify(lines) === JSON.stringify({json.dumps(expected)})""")

    def probe(repo, count):
        # One explicit input, no retry. A fresh process cannot emit the next counter value.
        send(b"probe\r")
        output(repo, count)

    def attached(repo, tabs):
        driver.wait(f"""return {tab_count} === {tabs} && !!document.querySelector('{live}')
            && !!document.querySelector('{host} .xterm-screen')""")
        state(repo, "attached")

    def create(repo):
        verify_next_launch(repo)
        driver.click_visible(sessions)
        driver.activate_visible_by_key(panel + ".terminal-new-live", "Start new background tab")
        pins[repo] = driver.wait("""return JSON.parse(localStorage.getItem(
            'git-khronos.terminal.pins.v1:' + """ + json.dumps(str(repo)) + "))?.tabs[0]?.id")
        attached(repo, 2)
        verify_next_launch(repo)
        driver.wait(f"""return document.querySelector('{host} .xterm-rows')?.textContent
            .replaceAll('\\u00a0', ' ').includes('Owned terminal ready')""")
        probe(repo, 1)

    layouts = {}

    def add_companion(repo):
        # Keep the original unpinned tab open as a negative control.
        folder = repo / "owned repin"
        folder.mkdir(exist_ok=True)
        driver.click_visible(panel + ".terminal-profiles-button")
        driver.wait(f"return !!document.querySelector('{panel}.terminal-profile-launcher select')")
        driver.script("""const select = document.querySelector(arguments[0]);
            select.value = [...select.options].find(o => o.textContent === 'Owned alternative').value;
            select.dispatchEvent(new Event('change', {bubbles:true}));""",
                      panel + ".terminal-profile-launcher select")
        driver.activate_visible_by_key(panel + ".terminal-profile-launcher button", "Open terminal")
        verify_next_launch(repo, profile=0)
        driver.wait(f"return {tab_count} === 3 && !!document.querySelector('{host} .xterm-screen')")
        driver.click_visible(panel + ".terminal-tab.active .terminal-pin")
        driver.wait(f"return !!document.querySelector('{panel}.terminal-tab.active .pinned')")
        driver.click_visible(history)
        driver.activate_visible_by_key(panel + ".history-enable-100", "Keep 100 lines")
        driver.wait(f"return !!document.querySelector('{panel}.history-clear:enabled')")
        driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
        send(b"enter\r")
        layout = f"JSON.parse(localStorage.getItem({json.dumps('git-khronos.terminal.pins.v1:' + str(repo))}))"
        driver.wait(f"return {layout}?.tabs[1]?.cwd === {json.dumps(str(folder))}", 10)
        driver.click_visible(panel + ".terminal-tab.live .terminal-tab-main")
        attached(repo, 3)
        driver.click_visible(sessions)
        driver.wait(f"return !!document.querySelector('{panel}.terminal-name input')")
        driver.script("""const input = document.querySelector(arguments[0]);
            input.value = arguments[1]; input.dispatchEvent(new Event('input', {bubbles:true}));""",
                      panel + ".terminal-name input", "Job " + repo.name)
        driver.activate_visible_by_key(panel + ".terminal-name button", "Save name")
        driver.wait(f"return {layout}?.tabs[0]?.customName === {json.dumps('Job ' + repo.name)}")
        driver.script("document.querySelector(arguments[0]).focus()", panel + ".terminal-resizer")
        driver.key("\ue013" if repo == alpha else "\ue015")
        layouts[repo] = driver.wait(f"""const pins = {layout};
            return pins?.activeId === pins?.tabs[0]?.id && pins.height ===
                Number(document.querySelector('{panel}.terminal-resizer').ariaValueNow) && pins;""")
        job, companion = layouts[repo]["tabs"]
        assert job["id"] == pins[repo] and job["profileId"] != companion["profileId"]
        assert companion["historyLimit"] == 100 and companion["cwd"] == str(folder)

    def verify_companion(repo):
        layout = layouts[repo]
        assert driver.script("""return JSON.parse(localStorage.getItem(
            'git-khronos.terminal.pins.v1:' + arguments[0]))""", str(repo)) == layout
        assert driver.script(f"""const tabs = document.querySelectorAll('{panel}.terminal-tab');
            return tabs.length === 2 && tabs[0].matches('.active.live')
                && tabs[0].querySelector('.terminal-tab-main span').textContent === {json.dumps('Job ' + repo.name)}
                && tabs[1].textContent.includes('Owned alternative')
                && Number(document.querySelector('{panel}.terminal-resizer').ariaValueNow) === {layout["height"]};""")
        driver.click_visible(panel + ".terminal-tab:not(.live) .terminal-tab-main")
        driver.wait(f"return !!document.querySelector('{host} .terminal-saved')")
        driver.click_visible(history)
        driver.wait(f"""return document.querySelector('{panel}.history-lines')
            ?.textContent.replaceAll('\\u00a0', ' ').includes('entered folder')""")
        driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
        driver.click_visible(panel + ".terminal-tab.active .terminal-tab-close")
        attached(repo, 1)

    def switch(repo):
        driver.click_visible(f'.repo-tab-main[aria-label^="{repo.name}"]')
        verify_workspace(repo)

    def restart(repo):
        transitions.append(driver.restart_application())
        verify_workspace(repo)

    def refused_repin(client, saved):
        # Address only this fresh fixture's private server. Verify the recorder
        # PID as well as the pin identity before changing the session name.
        identity = json.dumps([str(data), str(alpha), pins[alpha]], ensure_ascii=False, separators=(",", ":"))
        name = hashlib.sha256(identity.encode()).hexdigest()
        socket = Path(f"/tmp/gk-live-v1-{os.getuid()}") / name
        assert socket.is_socket() and socket.stat().st_uid == os.getuid()

        def control(*args):
            return subprocess.run(
                [str(tmux), "-S", str(socket), "-f", "/dev/null", *args],
                cwd=alpha, env={"PATH": "/usr/bin:/bin", "HOME": str(alpha), "SHELL": "/bin/sh"},
                capture_output=True, timeout=5, check=True, text=True,
            ).stdout.strip()

        def verify(lifetime):
            pane = control("list-panes", "-a", "-F", "#{session_name}:#{pane_pid}:#{destroy-unattached}")
            assert pane == f"{name}:{pids[alpha.name]}:{lifetime}", "Unexpected fixture pane or lifetime"

        verify("off")
        driver.click_visible(live)
        driver.wait(f"return !{saved}")
        verify("on")
        temporary = name + "-unavailable"
        control("rename-session", "-t", "=" + name, temporary)
        try:
            driver.click_visible(panel + ".terminal-tab.active.live .terminal-pin")
            driver.wait(f"return !!document.querySelector('{panel}.lifetime-warning button:enabled')")
            assert driver.script(f"return {saved}.tabs[0].id") == pins[alpha]
            driver.click_visible(sessions)
            driver.wait(f"return !!document.querySelector('{panel}.terminal-sessions')")
            assert not driver.script(f"return !!document.querySelector('{panel}.terminal-detach')")
            driver.activate_visible_by_key(panel + ".terminal-sessions button", "Back to terminal")
        finally:
            control("rename-session", "-t", "=" + temporary, name)
        verify("on")
        driver.activate_visible_by_key(panel + ".lifetime-warning button", "Retry background mode")
        driver.wait(f"return !document.querySelector('{panel}.lifetime-warning')")
        verify("off")
        assert driver.script(f"return document.querySelector('{host}').dataset.terminalId") == client
        report["scenarios"].append("refused-live-repin-guards-detach-and-retries-on-the-same-client")

    with tempfile.TemporaryDirectory(prefix="gk-tmux-check-") as directory:
        # All comparison-server commands have an explicit, fresh socket and no user config.
        def unrelated(*args):
            return subprocess.run(
                [str(tmux), "-S", str(Path(directory) / "other"), "-f", "/dev/null", *args],
                cwd=directory, env={"PATH": "/usr/bin:/bin", "HOME": directory, "SHELL": "/bin/sh"},
                capture_output=True, timeout=5, check=True,
            ).stdout

        def identity():
            return unrelated("list-panes", "-a", "-F", "#{pid}:#{pane_pid}")

        unrelated("new-session", "-d", "-s", "independent", "--", "/bin/sleep", "300")
        try:
            baseline = identity()
            assert baseline.strip()
            driver.click_visible(launch)
            create(alpha)
            folder = alpha / "owned repin"
            folder.mkdir()
            session = driver.script(f"return document.querySelector('{host}').dataset.terminalId")
            saved = f"JSON.parse(localStorage.getItem({json.dumps('git-khronos.terminal.pins.v1:' + str(alpha))}))"
            driver.invoke("write_terminal", sessionId=session, data=list(b"enter\r"))
            driver.wait(f"return {saved}?.tabs[0]?.cwd === {json.dumps(str(folder))}", 10)
            driver.click_visible(live)
            driver.wait(f"return !{saved}")
            driver.invoke("write_terminal", sessionId=session, data=list(b"leave\r"))
            driver.wait(f"""return document.querySelector('{host} .xterm-rows')?.textContent
                .replaceAll('\\u00a0', ' ').includes('left folder')""")
            assert driver.invoke("terminal_working_directory", sessionId=session, repoId=key(alpha)["repoId"]) == str(alpha)
            driver.click_visible(panel + ".terminal-tab.active.live .terminal-pin")
            driver.wait(f"return {saved}?.tabs[0]?.cwd === {json.dumps(str(alpha))}", 10)
            assert driver.script(f"return {saved}.tabs[0].id") == pins[alpha]
            assert driver.script(f"return document.querySelector('{host}').dataset.terminalId") == session
            report["scenarios"].append("live-repin-observes-directory-without-further-input")
            refused_repin(session, saved)
            history = panel + '.terminal-history-button[aria-label="Terminal history"]'
            assert driver.invoke("read_terminal_history", **key(alpha)) is None
            driver.click_visible(history)
            driver.activate_visible_by_key(panel + ".history-enable-100", "Keep 100 lines")
            driver.wait(f"return !!document.querySelector('{panel}.history-clear:enabled')")
            driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
            # Sample two edits of one echoed row without scrolling the pane.
            for fragment, marker in [(b"GK-ROW-A", "GK-ROW-A"), (b"B", "GK-ROW-AB")]:
                send(fragment)
                driver.wait(f"""return document.querySelector('{host} .xterm-rows')?.textContent.includes('{marker}')""")
                driver.click_visible(history)
                driver.wait(f"""return document.querySelector('{panel}.history-lines')?.textContent.includes('{marker}')""")
                assert driver.script(f"""return document.querySelector('{panel}.history-lines').textContent
                    .split('left folder').length - 1""") == 1, "Live redraw duplicated a stable output row"
                driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
            send(b"\r")
            report["scenarios"].append("live-redraw-keeps-unchanged-output-once")
            driver.click_visible(sessions)
            driver.activate_visible_by_key(panel + ".terminal-detach")
            state(alpha, "running")
            driver.wait(f"return !!document.querySelector('{panel}.terminal-reattach:enabled')")
            driver.click_visible(history)
            driver.wait(f"""return document.querySelector('{panel}.history-lines')
                ?.textContent.includes('left folder')""")
            driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
            # Refuse the initial history read, then recover without reopening
            # history on the attached client. Detach must save its final view.
            with hold_history():
                driver.activate_visible_by_key(panel + ".terminal-reattach", "Reconnect")
                attached(alpha, 2)
                driver.click_visible(history)
                driver.wait(f"return !!document.querySelector('{panel}.terminal-history [role=alert]')")
                driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
            send(b"GK-DETACH-RETRY")
            driver.wait(f"""return document.querySelector('{host} .xterm-rows')
                ?.textContent.includes('GK-DETACH-RETRY')""")
            send(b"\r")
            driver.click_visible(sessions)
            driver.activate_visible_by_key(panel + ".terminal-detach")
            state(alpha, "running")
            driver.wait(f"return !!document.querySelector('{panel}.terminal-reattach:enabled')")
            driver.click_visible(history)
            driver.wait(f"""return document.querySelector('{panel}.history-lines')
                ?.textContent.includes('GK-DETACH-RETRY') &&
                document.querySelector('{panel}.history-lines').textContent.includes('left folder')""")
            report["scenarios"].append("live-detach-recovers-unavailable-history-without-reopening")
            driver.activate_visible_by_key(panel + ".history-clear", "Clear and turn off")
            driver.wait(f"return !!document.querySelector('{panel}.history-enable-100:enabled')")
            assert driver.invoke("read_terminal_history", **key(alpha)) is None
            driver.activate_visible_by_key(panel + ".history-back", "Back to terminal")
            report["scenarios"].append("detached-live-pin-retains-and-clears-opted-in-display")
            driver.activate_visible_by_key(panel + ".terminal-reattach", "Reconnect")
            attached(alpha, 2)
            output(alpha, 1)
            probe(alpha, 2)
            add_companion(alpha)
            switch(beta)
            create(beta)
            add_companion(beta)
            assert pids[alpha.name] != pids[beta.name]
            assert driver.invoke("live_terminal_state", repoId=key(beta)["repoId"],
                                 pinId=pins[alpha]) == "missing"

            command = ": GK-OWNED-RECALL"
            send(b"recall\r")
            prompts("")
            send((command + "\r").encode())
            prompts(command, "")
            restart(beta)
            attached(beta, 2)
            assert driver.script("""return document.querySelectorAll('gk-terminal-panel').length === 1
                && !document.activeElement?.closest('gk-terminal-panel')""")
            state(alpha, "running")
            verify_companion(beta)
            output(beta, 1)
            prompts(command, "")
            driver.script(f"document.querySelector('{host} .xterm-helper-textarea').focus()")
            driver.key("\ue013")  # Up: recall without executing.
            prompts(command, command)
            driver.key("\ue015")  # Down: back to the empty prompt.
            prompts(command, "")
            send(b"\x04")
            driver.wait(f"""return document.querySelector('{host} .xterm-rows')
                ?.textContent.includes('GK-RECALL-DONE')""")
            report["scenarios"].append("live-bash-history-recall-after-restart-without-replay")
            probe(beta, 2)
            report["scenarios"].append("background-pinned-tabs-reattach-once-and-keep-process-state")
            driver.click_visible(sessions)
            driver.activate_visible_by_key(panel + ".terminal-end-live")
            driver.activate_visible_by_key(panel + ".terminal-confirm-end", "End session")
            driver.wait(f"return {tab_count} === 0")
            state(beta, "missing")
            del pins[beta]

            switch(alpha)
            attached(alpha, 2)
            verify_companion(alpha)
            report["scenarios"].append("two-checkouts-restore-live-and-dormant-profiles-with-history")
            output(alpha, 2)
            probe(alpha, 3)
            # Hide keeps this client attached until quit. On the next visit
            # a manual panel in beta must not reveal or reconnect alpha.
            driver.click_visible(panel + '[aria-label="Hide terminal panel"]')
            driver.wait(f"return {saved}?.visible === false")
            state(alpha, "attached")
            switch(beta)
            restart(beta)
            driver.click_visible(launch)
            verify_next_launch(beta)
            switch(alpha)
            driver.wait("return !!document.querySelector(" + json.dumps(launch) + ")")
            assert driver.script(f"""return {saved}?.visible === false
                && document.querySelectorAll('gk-terminal-panel').length === 1
                && !document.querySelector('.terminal-panel:not(.inactive)')""")
            state(alpha, "running")
            driver.click_visible(launch)
            attached(alpha, 1)
            output(alpha, 3)
            probe(alpha, 4)
            report["scenarios"].append("manual-panel-navigation-respects-hidden-background-checkout")
            # Simulate backend loss while retaining the pin. A restart must not
            # substitute a fresh process for the missing one.
            driver.invoke("end_live_terminal", **key(alpha))
            state(alpha, "missing")
            del pins[alpha]
            restart(alpha)
            driver.wait(f"""return {tab_count} === 1 &&
                !!document.querySelector('{panel}.terminal-saved .terminal-live-ended') &&
                [...document.querySelectorAll('{panel}.terminal-saved button')].some(b =>
                    !b.disabled && b.textContent.trim() === 'Start new shell')""")
            assert driver.script("""return !document.querySelector('gk-terminal-panel .xterm')
                && !localStorage.getItem('git-khronos.terminal.pins.v1:' + arguments[0])""", str(beta))
            assert identity() == baseline
            report["scenarios"].append("ending-and-losing-live-sessions-cannot-replay-or-affect-another-server")
        finally:
            try:
                for repo in pins:
                    try:
                        driver.invoke("end_live_terminal", **key(repo))
                    except (RuntimeError, OSError):
                        # The recorder also self-terminates if WebDriver was lost.
                        report.setdefault("liveTerminalCleanupFailures", []).append(repo.name)
            finally:
                unrelated("kill-server")
