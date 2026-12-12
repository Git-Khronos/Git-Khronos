"""Export reviewed workspace data and remap it with real owned folder dialogs."""
import json

from native_folder_picker import respond_to_owned_picker
from native_worktree_scenarios import checkout_footprint
from native_workspace_edit_scenarios import review_saved_repositories


def workspace_layout(driver, fixtures, report):
    from native_acceptance import open_ui

    source = fixtures.repository("portable-layout-source", commits=2)
    targets = [fixtures.repository(f"home/portable-layout-local-{name}", commits=2) for name in ("app", "tests")]
    footprint = [checkout_footprint(fixtures, repo) for repo in targets]
    open_ui(driver, source)

    def workspace_state():
        return driver.script("""
          const prefix = 'git-khronos.';
          return {
            workspaces: JSON.parse(localStorage.getItem(prefix + 'workspaces.v1') ?? '[]'),
            active: localStorage.getItem(prefix + 'active-workspace.v1'),
            path: document.querySelector('.status-repository-path')?.textContent.trim(),
            tabs: [...document.querySelectorAll('.repo-tab-main[role=tab]')].map(tab => tab.getAttribute('aria-label')),
          };
        """)

    initial = workspace_state()
    assert initial["path"] == str(source) and len(initial["tabs"]) == 1, initial
    review_saved_repositories(driver)
    layout = 'gk-workspace-layout'
    driver.click_scrolled_text(f"{layout} button", "Export workspace layout…", wait_for_ready=True)
    driver.click_visible(f'{layout} input[type="checkbox"]')
    driver.wait(f"return !!document.querySelector('{layout} textarea[readonly]')?.value")
    text = driver.script(f"return document.querySelector('{layout} textarea[readonly]').value")
    assert str(source) not in text and str(fixtures.root) not in text
    export = json.loads(text)
    assert export == {"format": "git-khronos.workspace-layout", "version": 1,
                      "repositories": [{"id": "repo-1", "label": "Repository 1"}], "activeId": None}
    report["scenarios"].append("native-workspace-layout-export-previews-only-reviewed-portable-fields")

    driver.click_scrolled_text(f"{layout} button", "Import workspace layout…", wait_for_ready=True)
    imported = {**export, "activeId": "repo-2", "repositories": [
        {"id": "repo-1", "label": "Application"}, {"id": "repo-2", "label": "Tests"},
    ]}
    driver.script("""
      const field = document.querySelector('gk-workspace-layout textarea');
      field.value = arguments[0]; field.dispatchEvent(new Event('input', { bubbles: true }));
    """, json.dumps(imported))
    driver.click_scrolled_text(f"{layout} button", "Preview layout", wait_for_ready=True)
    driver.script("""
      const field = document.querySelector('gk-workspace-layout input:not([type=checkbox])');
      field.value = 'Mapped workspace'; field.dispatchEvent(new Event('input', { bubbles: true }));
    """)
    report["workspaceLayoutPicker"] = []
    for index, (entry, destination) in enumerate(zip(imported["repositories"], targets)):
        row = f'{layout} li[aria-label=' + json.dumps(f'{entry["label"]} ({entry["id"]})') + ']'
        driver.click_scrolled_text(row + " button", "Choose local folder…", wait_for_ready=True)
        report["workspaceLayoutPicker"].append(respond_to_owned_picker(
            driver.owned_display, driver.owned_session_application_pid,
            "Choose local checkout for " + entry["label"], fixtures.root, destination,
            visible_folders=targets,
        ))
        driver.wait("return document.querySelector(" + json.dumps(row) + ")?.textContent.includes("
                    + json.dumps(str(destination)) + ")")
        if index == 0:
            assert workspace_state() == initial

    driver.click_scrolled_text(f"{layout} button", "Review mapped workspace", wait_for_ready=True)
    assert workspace_state() == initial
    driver.click_scrolled_text(f"{layout} button", "Save inactive workspace", wait_for_ready=True)
    driver.wait(f"return document.querySelector('{layout}')?.textContent.includes('Workspace saved without opening or cloning repositories.')")
    actual = workspace_state()
    mapped = [workspace for workspace in actual["workspaces"] if workspace["name"] == "Mapped workspace"]
    assert len(mapped) == 1
    assert mapped[0]["repositoryPaths"] == [str(path) for path in targets]
    assert mapped[0]["activeRepositoryPath"] == str(targets[1])
    assert actual["active"] == initial["active"] and actual["tabs"] == initial["tabs"] and actual["path"] == initial["path"]
    assert [checkout_footprint(fixtures, repo) for repo in targets] == footprint
    report["scenarios"].append("native-workspace-layout-maps-real-selected-folders-and-saves-without-opening")
    report["workspaceLayoutRestart"] = driver.restart_application()
    driver.wait("return document.querySelector('.status-repository-path')?.textContent.trim() === " + json.dumps(str(source)), 60)
    persisted = workspace_state()
    assert persisted["workspaces"] == actual["workspaces"] and persisted["active"] == actual["active"]
    report["scenarios"].append("native-workspace-layout-retains-inactive-mapping-across-restart")
    return source
