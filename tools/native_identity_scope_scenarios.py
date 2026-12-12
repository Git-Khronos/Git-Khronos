"""Exercise explicitly reviewed Git identity changes using only owned config files."""
import json
from pathlib import Path


def identity_scope(driver, fixtures, report):
    from native_acceptance import open_ui

    active = fixtures.repository("scoped-identity-active", commits=2)
    sibling = fixtures.repository("scoped-identity-unselected", commits=2)
    config = active / ".git/config"
    global_config = Path(fixtures.env["GIT_CONFIG_GLOBAL"])
    assert global_config.parent == fixtures.root
    sibling_config = sibling / ".git/config"
    sentinel = "owned-credential-setting-marker"
    fixtures.git(active, "config", "--global", "credential.username", sentinel)
    fixtures.git(active, "config", "--local", "user.name", "Local Original")
    originals = config.read_bytes(), global_config.read_bytes(), sibling_config.read_bytes()
    active_head = fixtures.git(active, "rev-parse", "HEAD")
    sibling_head = fixtures.git(sibling, "rev-parse", "HEAD")
    open_ui(driver, active)
    if driver.owned_display:
        def activate(selector, text=None):
            return driver.click_scrolled_text(selector, text, wait_for_ready=True)
    else:
        activate = driver.activate_visible_by_key
    activate(".workspace-toggle")
    activate(".workspace-menu-actions [role=menuitem]", "Identity profiles")
    root = 'gk-workspace-center details:has(input[name=identity-write-scope])'
    summary = root + " summary"
    activate(summary, "Review an identity change by scope")
    review = 'gk-workspace-center aside[aria-label="Review scoped Git identity"]'

    def field(name, value):
        driver.script("""
          const field = [...document.querySelectorAll('gk-workspace-center details[open] label')]
            .find(label => label.textContent.trim() === arguments[0])?.querySelector('input');
          if (!field) throw Error('Missing reviewed identity field');
          field.value = arguments[1];
          field.dispatchEvent(new Event('input', { bubbles: true }));
        """, name, value)

    def preview(expected_path):
        activate(root + " button", "Preview identity settings")
        driver.wait("return document.querySelector(" + json.dumps(review) + ")?.textContent.includes("
                    + json.dumps(str(expected_path)) + ")")

    field("Proposed name", "Reviewed local")
    field("Proposed email", "local-review@example.test")
    preview(config)
    assert driver.script("return document.querySelector(arguments[0]).textContent", review).find("Local Original") >= 0
    assert (config.read_bytes(), global_config.read_bytes(), sibling_config.read_bytes()) == originals
    activate(review + " button", "Update repository-local identity")
    driver.wait("return document.querySelector(" + json.dumps(root) + ")?.textContent.includes("
                "'Updated the reviewed Git identity configuration.')")
    assert fixtures.git(active, "config", "--local", "user.name") == "Reviewed local"
    assert fixtures.git(active, "config", "--local", "user.email") == "local-review@example.test"
    assert (global_config.read_bytes(), sibling_config.read_bytes()) == originals[1:]
    local_after = config.read_bytes()
    report["scenarios"].append("native-reviewed-local-identity-updates-only-selected-config")

    activate(root + ' input[name=identity-write-scope]:not(:checked)')
    field("Proposed name", "Reviewed global")
    field("Proposed email", "global-review@example.test")
    preview(global_config)
    content = driver.script("return document.querySelector(arguments[0]).textContent", review)
    assert "Reviewed local" in content and "other repositories that inherit it" in content
    assert sentinel not in content and global_config.read_bytes() == originals[1]
    fixtures.git(active, "config", "--global", "ui.fixtureMarker", "external edit")
    changed = global_config.read_bytes()
    activate(review + " button", "Update global Git default")
    driver.wait("return document.querySelector('gk-workspace-center details [role=alert]')?.textContent.includes('changed')")
    assert (config.read_bytes(), global_config.read_bytes(), sibling_config.read_bytes()) == (
        local_after, changed, originals[2])
    report["scenarios"].append("native-global-identity-review-refuses-changed-configuration")

    preview(global_config)
    activate(review + " button", "Update global Git default")
    driver.wait("return document.querySelector(" + json.dumps(root) + ")?.textContent.includes("
                "'Updated the reviewed Git identity configuration.')")
    assert fixtures.git(active, "config", "--global", "user.name") == "Reviewed global"
    assert fixtures.git(active, "config", "--global", "user.email") == "global-review@example.test"
    assert fixtures.git(active, "config", "user.name") == "Reviewed local"
    assert fixtures.git(sibling, "config", "user.name") == "Reviewed global"
    assert fixtures.git(sibling, "config", "--global", "credential.username") == sentinel
    assert fixtures.git(sibling, "config", "--global", "ui.fixtureMarker") == "external edit"
    assert (config.read_bytes(), sibling_config.read_bytes()) == (local_after, originals[2])
    assert (fixtures.git(active, "rev-parse", "HEAD"), fixtures.git(sibling, "rev-parse", "HEAD")) == (
        active_head, sibling_head)
    report["scenarios"].append("native-global-identity-update-preserves-credentials-repo-configs-and-history")
    return active
