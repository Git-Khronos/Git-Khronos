"""Drive real owned folder choosers and independently verify moved checkouts."""
import json

from native_folder_picker import respond_to_owned_picker
from native_worktree_scenarios import checkout_footprint
from native_workspace_edit_scenarios import review_saved_repositories, wait_for_saved_restore_failures


def locate_workspace_paths(driver, fixtures, report, batch, *, start_nearby=False, reconcile_metadata=False):
    active = fixtures.repository('workspace-locate-active', commits=2)
    if start_nearby:
        (fixtures.root / 'nearby').mkdir()
    first = fixtures.repository('nearby/workspace-locate-first' if start_nearby else 'workspace-locate-first', commits=2)
    next_path = fixtures.repository('workspace-locate-next', commits=2)
    last = fixtures.repository('workspace-locate-last', commits=2)
    old_paths = [active, first, next_path, last]
    files = ('fixture.txt', 'working note.txt')
    for repository in old_paths:
        (repository / 'fixture.txt').write_text(f'An owned staged edit for {repository.name}.\n')
        fixtures.git(repository, 'add', '--', 'fixture.txt')
        (repository / files[1]).write_text('Untracked and unchanged.\n')
    before = [checkout_footprint(fixtures, repository, files) for repository in old_paths]
    actual = [active]
    for old in old_paths[1:]:
        destination_root = (first.parent if start_nearby else fixtures.root / 'home') if old == first else fixtures.root
        destination = destination_root / (old.name + ' moved checkout')
        old.rename(destination)
        actual.append(destination)
    saved = [str(path) for path in old_paths]
    primary = {'id': 'owned-locate', 'name': 'Owned relocation', 'repositoryPaths': saved, 'activeRepositoryPath': str(active)}
    other = {'id': 'other-locate', 'name': 'Other saved layouts', 'repositoryPaths': [str(first)], 'activeRepositoryPath': str(first)}
    alias = 'Owned checkout display name'
    preferences = {'aliases': {str(first): alias, str(active): 'Owned unrelated display name'},
                   'recent': [str(first), str(active), str(actual[1]), str(last)]}
    driver.wait('return !!document.querySelector("gk-root")', 60)
    driver.script("""
      localStorage.clear();
      localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify(arguments[0]));
      localStorage.setItem('git-khronos.active-workspace.v1', arguments[0][0].id);
      if (arguments[1]) {
        localStorage.setItem('git-khronos.repository-aliases.v1', JSON.stringify(arguments[1].aliases));
        localStorage.setItem('git-khronos.recent-repositories.v1', JSON.stringify(arguments[1].recent));
      }
    """, [primary, other], preferences if reconcile_metadata else None)
    driver.reload()

    def wait_active(path):
        driver.wait('return document.querySelector(".status-repository-path")?.textContent.trim() === ' + json.dumps(str(path)), 60)

    def memberships():
        return driver.script("""
          return Object.fromEntries(JSON.parse(localStorage.getItem('git-khronos.workspaces.v1'))
            .map(workspace => [workspace.id, workspace.repositoryPaths]));
        """)

    wait_active(active)
    wait_for_saved_restore_failures(driver, 3)
    assert memberships() == {primary['id']: saved, other['id']: [str(first)]}
    review_saved_repositories(driver)
    overview = 'gk-workspace-center [aria-label="Workspace center"]'
    saved_region = overview + ' [aria-label="Saved repositories not open"]'
    evidence = report['workspacePathLocation'] = {'pickerInputs': [], 'before': memberships()}
    if batch:
        driver.click_scrolled_text(saved_region + ' button', 'Select all saved paths', wait_for_ready=True)
        driver.click_scrolled_text(saved_region + ' button', 'Locate selected saved paths (3)…', wait_for_ready=True)
        first_title = f'Locate the new folder for {first} (1 of 3)'
    else:
        choose = saved_region + ' button[aria-label=' + json.dumps(f'Locate and open {first}') + ']'
        driver.click_scrolled_text(choose, 'Locate and open…', wait_for_ready=True)
        first_title = f'Locate the new folder for {alias if reconcile_metadata else first.name}'
    evidence['pickerInputs'].append(respond_to_owned_picker(
        driver.owned_display, driver.owned_session_application_pid, first_title, fixtures.root, actual[1],
        from_initial_location=start_nearby))
    wait_active(actual[1])

    if batch:
        evidence['pickerInputs'].append(respond_to_owned_picker(
            driver.owned_display, driver.owned_session_application_pid,
            f'Locate the new folder for {next_path} (2 of 3)', fixtures.root))
        driver.wait('return document.querySelector(' + json.dumps(overview + ' [aria-label="Repository action results"]')
                    + ')?.textContent.includes("Stopped before choosing a folder for this path.")')
        driver.wait('return document.querySelector(' + json.dumps(saved_region + ' [role=status]')
                    + ')?.textContent.includes("Located 1 of 3 selected repositories.")')
    else:
        driver.wait('return document.querySelector(' + json.dumps(saved_region + ' [role=status]')
                    + ')?.textContent.includes("Replaced the saved path with")')

    expected = {primary['id']: [str(active), str(actual[1]), str(next_path), str(last)], other['id']: [str(first)]}
    def check_preferences(key):
        observed = driver.script("""
          return {aliases: JSON.parse(localStorage.getItem('git-khronos.repository-aliases.v1') ?? '{}'),
            recent: JSON.parse(localStorage.getItem('git-khronos.recent-repositories.v1') ?? '[]'),
            tab: document.querySelector('.repo-tab-main[aria-selected="true"] .repo-tab-full-label')
              ?.textContent.trim()};
        """)
        evidence[key] = observed
        assert observed == {'aliases': {str(actual[1]): alias, str(active): 'Owned unrelated display name'},
                            'recent': [str(actual[1]), str(active), str(last)], 'tab': alias}, observed

    assert memberships() == expected
    if reconcile_metadata:
        check_preferences('metadataAfterLocate')
        evidence['restart'] = driver.restart_application()
        assert evidence['restart']['oldPid'] != evidence['restart']['newPid']
    else:
        driver.reload()
    wait_active(actual[1])
    driver.wait('return document.querySelectorAll(".repo-tab-main[role=tab]").length === 2', 60)
    evidence['afterReload'] = memberships()
    assert evidence['afterReload'] == expected
    if reconcile_metadata:
        check_preferences('metadataAfterRestart')
        report['scenarios'].append('native-locate-retains-display-name-and-canonical-recent-across-process-restart')
    assert [checkout_footprint(fixtures, repository, files) for repository in actual] == before
    evidence['checkoutsUnchanged'] = True
    if batch:
        report['scenarios'].append('native-workspace-bulk-locate-stops-on-native-picker-cancel-and-preserves-saved-slots')
    elif start_nearby:
        report['scenarios'].append('native-workspace-locate-starts-in-the-previous-parent-and-selects-renamed-checkout')
    else:
        report['scenarios'].append('native-workspace-locate-replaces-one-path-using-owned-native-folder-picker')
    return actual[1]
