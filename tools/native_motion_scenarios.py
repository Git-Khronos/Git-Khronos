"""Exercise the GTK desktop preference, not WebDriver media emulation."""
from pathlib import Path
import time

from native_workspace_overview_scenarios import GATE, NAMES, overview_environment
from native_worktree_scenarios import checkout_footprint


def motion_environment(fixtures, reduced):
    settings = Path(fixtures.env["XDG_CONFIG_HOME"]) / "gtk-3.0"
    settings.mkdir(mode=0o700, exist_ok=True)
    enabled = "false" if reduced else "true"
    (settings / "settings.ini").write_text(f"[Settings]\ngtk-enable-animations={enabled}\n")
    return overview_environment(fixtures)


def qualify_motion(driver, fixtures, report, reduced):
    from native_acceptance import open_ui

    repo = fixtures.repository(NAMES[0], commits=3)
    before = checkout_footprint(fixtures, repo, ("fixture.txt",))
    repo_id = open_ui(driver, repo)
    driver.activate_visible_by_key(".workspace-toggle")
    driver.wait("return !!document.querySelector('.workspace-menu-actions button')")
    probe = driver.script("""
        const style = getComputedStyle(document.querySelector('.workspace-menu-actions button'));
        const durations = style.transitionDuration.split(',').map(d =>
            parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000));
        return {reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
                transitionMs: Math.max(...durations)};
    """)
    report["motion"] = probe
    assert probe["reduced"] is reduced, probe
    assert (probe["transitionMs"] <= 0.02 if reduced else probe["transitionMs"] > 1), probe
    driver.activate_visible_by_key(".workspace-menu-actions button", "Repository overview")
    card = "gk-workspace-center article input[type=checkbox]"
    driver.click_scrolled_text(card, wait_for_ready=True)
    driver.wait(f"return document.querySelector('{card}')?.checked")
    gate = fixtures.root / GATE
    try:
        (gate / "arm").touch()
        driver.activate_visible_by_key("gk-workspace-center button", "Refresh local state")
        deadline = time.monotonic() + 5
        while not (gate / "started-first").exists() and time.monotonic() < deadline:
            time.sleep(.025)
        assert (gate / "started-first").exists(), "The owned local read did not start"
        driver.wait("""return [...document.querySelectorAll('gk-workspace-center [role=status]')].some(
            node => node.getClientRects().length && node.innerText.includes('reading local repositories'))
            && [...document.querySelectorAll('gk-workspace-center button[aria-disabled=true]')].some(
            node => node === document.activeElement && node.innerText.trim() === 'Refreshing…')""", 4)
        assert driver.script(f"return document.querySelector('{card}').checked")
        probe["progressWhileReading"] = True
    finally:
        (gate / "release-first").touch()
        (gate / "arm").unlink(missing_ok=True)
    driver.wait("return document.querySelector('gk-workspace-center article')?.textContent.includes('Read locally at')")
    driver.wait(f"return document.querySelector('{card}').checked && !document.querySelector('{card}').disabled")
    driver.wait("""return document.activeElement.matches('gk-workspace-center button:not(:disabled)')
        && document.activeElement.textContent.trim() === 'Refresh local state'
        && document.activeElement.getAttribute('aria-disabled') !== 'true'""", 4)
    probe["refreshFocusPreserved"] = True
    driver.key("\ue00c")
    driver.wait("return !document.querySelector('gk-workspace-center article') && document.activeElement.matches('.workspace-toggle')", 3)
    probe["selectionPreserved"] = probe["focusReturned"] = True
    assert checkout_footprint(fixtures, repo, ("fixture.txt",)) == before
    report["scenarios"].append("gtk-motion-transition-refresh-progress-selection-and-return-focus")
    return repo, repo_id
