"""Verify reviewed workspace clone dispatch against owned Git sources and folders."""
import json

from native_folder_picker import respond_to_owned_picker
from native_worktree_scenarios import checkout_footprint


def workspace_clone_recipe(driver, fixtures, report):
    from native_acceptance import open_ui

    active = fixtures.repository('recipe-active', commits=2)
    origin = 'https://git.example.test/fixtures/portable-project.git'
    fixtures.git(active, 'remote', 'add', 'origin', origin)
    fixtures.git(active, 'remote', 'set-url', '--push', 'origin', 'ssh://git@push.example.test/private-push.git')
    fixtures.git(active, 'remote', 'add', 'local', str(fixtures.root / 'private-local-checkout'))
    fixtures.git(active, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    destination = fixtures.root / 'home' / 'recipe-clones'
    destination.mkdir()
    before = checkout_footprint(fixtures, active)
    repo_id = open_ui(driver, active)
    driver.click_visible('.workspace-toggle')
    driver.click_scrolled_text('.workspace-menu-actions [role=menuitem]', 'Repository overview', wait_for_ready=True)
    driver.click_scrolled_text('gk-workspace-center button', 'Refresh local state', wait_for_ready=True)
    driver.wait("""return document.querySelector('[data-git-operation-status]')?.textContent.includes('Workspace overview refreshed')""", 40)
    buttons = 'gk-workspace-clone button'
    driver.click_scrolled_text(buttons, 'Share clone recipe…', wait_for_ready=True)
    recipe_text = driver.wait("return document.getElementById('workspace-clone-recipe')?.value")
    assert json.loads(recipe_text) == {'format': 'git-khronos.clone-recipe', 'version': 1,
                                       'repositories': [{'source': origin, 'folder': 'portable-project'}]}
    driver.click_scrolled_text(buttons, 'Share clone recipe…', wait_for_ready=True)
    driver.click_scrolled_text(buttons, 'Clone multiple repositories', wait_for_ready=True)
    driver.wait('return !!document.querySelector("#workspace-clone-sources")')
    driver.script("""
      const field = document.getElementById('workspace-clone-sources');
      field.value = arguments[0];
      field.dispatchEvent(new Event('input', { bubbles: true }));
    """, recipe_text)
    driver.click_scrolled_text(buttons, 'Choose destination…', wait_for_ready=True)
    picker = respond_to_owned_picker(driver.owned_display, driver.owned_session_application_pid,
                                     'Choose a destination for the workspace clones', fixtures.root, destination)
    driver.click_scrolled_text(buttons, 'Review clones', wait_for_ready=True)
    driver.wait("""return document.querySelector('gk-workspace-clone ol li input')?.value === 'portable-project'
        && document.querySelector('gk-workspace-clone ol li code')?.textContent === """ + json.dumps(origin))
    assert not list(destination.iterdir())
    driver.wait('return document.querySelector(".status-repository-path")?.textContent.trim() === ' + json.dumps(str(active)))
    assert checkout_footprint(fixtures, active) == before
    report['workspaceCloneRecipe'] = {'onlyReviewedFetchSource': True, 'destinationStillEmpty': True, 'picker': picker}
    report['scenarios'].append('native-workspace-clone-recipe-round-trips-reviewed-remote-without-starting-clone')
    return active, repo_id


def workspace_clone(driver, fixtures, report):
    from native_acceptance import open_ui

    active = fixtures.repository('batch-clone-active', commits=2)
    sources = [fixtures.repository('batch-source-' + name, commits=2)
               for name in ('first', 'blocked', 'last')]
    # The owned GTK picker uses Alt+Home and requires exactly one visible row.
    destination = fixtures.root / 'home' / 'batch-clones'
    destination.mkdir()
    blocked = destination / sources[1].name
    blocked.mkdir()
    marker = blocked / 'marker.txt'
    marker.write_text('Existing folder must not be overwritten.\n')
    source_footprints = [checkout_footprint(fixtures, source) for source in sources]
    repo_id = open_ui(driver, active)
    driver.click_visible('.workspace-toggle')
    driver.click_scrolled_text('.workspace-menu-actions [role=menuitem]', 'Repository overview', wait_for_ready=True)
    batch = 'gk-workspace-clone'
    driver.click_scrolled_text(batch + ' button', 'Clone multiple repositories', wait_for_ready=True)
    driver.wait('return !!document.querySelector("#workspace-clone-sources")')
    driver.script("""
      const field = document.getElementById('workspace-clone-sources');
      field.value = arguments[0];
      field.dispatchEvent(new Event('input', { bubbles: true }));
    """, '\n'.join(map(str, sources)))
    driver.click_scrolled_text(batch + ' button', 'Choose destination…', wait_for_ready=True)
    picker = respond_to_owned_picker(driver.owned_display, driver.owned_session_application_pid,
                                     'Choose a destination for the workspace clones', fixtures.root, destination)
    driver.click_scrolled_text(batch + ' button', 'Review clones', wait_for_ready=True)
    driver.wait('return document.querySelector("gk-workspace-clone section")?.textContent.includes('
                + json.dumps(str(destination)) + ')')
    assert list(destination.iterdir()) == [blocked]
    driver.click_scrolled_text(batch + ' button', 'Clone 3 repositories', wait_for_ready=True)
    driver.wait('return document.querySelector("gk-workspace-clone [role=status]")?.textContent.trim() === '
                + json.dumps('Cloned 2 of 3 repositories.'), 70)
    results = driver.script("""return [...document.querySelectorAll('gk-workspace-clone [aria-label="Clone results"] li')]
        .map(row => row.textContent.trim());""")
    assert len(results) == 3 and 'The clone destination already exists.' in results[1], results
    copies = [destination / sources[index].name for index in (0, 2)]
    for source, copy in zip((sources[0], sources[2]), copies):
        assert fixtures.git(copy, 'rev-parse', 'HEAD') == fixtures.git(source, 'rev-parse', 'HEAD')
        assert fixtures.git(copy, 'remote', 'get-url', 'origin') == str(source)
    assert marker.read_text() == 'Existing folder must not be overwritten.\n'
    assert list(blocked.iterdir()) == [marker]
    assert [checkout_footprint(fixtures, source) for source in sources] == source_footprints
    driver.wait('return document.querySelector(".status-repository-path")?.textContent.trim() === '
                + json.dumps(str(active)))
    tabs = driver.script("""return [...document.querySelectorAll('.repo-tab-main[role=tab]')]
        .map(node => node.querySelector('.repo-tab-full-label').textContent.trim());""")
    assert tabs == [active.name, *[copy.name for copy in copies]], tabs
    paths = driver.script("""const workspace = localStorage.getItem('git-khronos.active-workspace.v1') ?? 'default';
        return JSON.parse(localStorage.getItem('git-khronos.workspaces.v1'))
          .find(item => item.id === workspace).repositoryPaths;""")
    assert paths == [str(active), *map(str, copies)], paths
    report['workspaceClone'] = {'results': results, 'tabs': tabs, 'picker': picker}
    report['scenarios'].append('native-workspace-clone-reviews-destinations-continues-after-collision-and-preserves-active-tab')
    return active, repo_id


def workspace_clone_options(driver, fixtures, report):
    """Keep the per-entry review intact through successful and refused clones."""
    from native_acceptance import open_ui

    active = fixtures.repository('clone-scope-active', commits=2)
    shallow, unsupported, partial, full = (
        fixtures.repository(name, commits=4) for name in ('shallow', 'unsupported', 'partial', 'full')
    )
    sources = (shallow, unsupported, partial, full)
    fixtures.git(shallow, 'branch', 'reviewed', 'HEAD^')
    fixtures.git(unsupported, 'config', 'uploadpack.allowFilter', 'false')
    fixtures.git(partial, 'config', 'uploadpack.allowFilter', 'true')
    fixtures.git(partial, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
    footprints = [checkout_footprint(fixtures, source) for source in sources]
    parent = fixtures.root / 'home' / 'reviewed-clones'
    parent.mkdir()
    repo_id = open_ui(driver, active)
    driver.click_visible('.workspace-toggle')
    driver.click_scrolled_text('.workspace-menu-actions [role=menuitem]', 'Repository overview', wait_for_ready=True)
    buttons = 'gk-workspace-clone button'
    driver.click_scrolled_text(buttons, 'Clone multiple repositories', wait_for_ready=True)
    driver.script("""
      const field = document.getElementById('workspace-clone-sources');
      field.value = arguments[0];
      field.dispatchEvent(new Event('input', { bubbles: true }));
    """, '\n'.join(map(str, sources)))
    driver.click_scrolled_text(buttons, 'Choose destination…', wait_for_ready=True)
    picker = respond_to_owned_picker(driver.owned_display, driver.owned_session_application_pid,
                                     'Choose a destination for the workspace clones', fixtures.root, parent)
    driver.click_scrolled_text(buttons, 'Review clones', wait_for_ready=True)
    driver.wait("return document.querySelectorAll('gk-workspace-clone fieldset').length === 4")
    driver.script("""
      const fields = document.querySelectorAll('gk-workspace-clone fieldset');
      for (const [index, value] of ['reviewed', '1'].entries()) {
        const field = fields[0].querySelectorAll('input')[index];
        field.value = value;
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
    """)
    for row in (2, 3):
        driver.click_scrolled_text(f'gk-workspace-clone ol li:nth-child({row}) fieldset input[type=checkbox]',
                                   wait_for_ready=True)
    reviewed = driver.script("""return [...document.querySelectorAll('gk-workspace-clone .clone-scope')]
      .map(node => node.textContent.trim());""")
    assert reviewed == ['reviewed · Depth 1 · No object filter',
                        'Remote default branch · Full history · Filter blob:none',
                        'Remote default branch · Full history · Filter blob:none',
                        'Remote default branch · Full history · No object filter'], reviewed
    assert not list(parent.iterdir())
    driver.click_scrolled_text(buttons, 'Clone 4 repositories', wait_for_ready=True)
    driver.wait("""return document.querySelector('gk-workspace-clone [role=status]')?.textContent.trim()
      === 'Cloned 3 of 4 repositories.';""", 70)
    results = driver.script("""return [...document.querySelectorAll('gk-workspace-clone [aria-label="Clone results"] li')]
      .map(row => row.textContent.trim());""")
    assert len(results) == 4 and 'The remote did not honor partial clone.' in results[1], results
    copies = [parent / source.name for source in sources]
    assert fixtures.git(copies[0], 'branch', '--show-current') == 'reviewed'
    assert fixtures.git(copies[0], 'rev-parse', 'HEAD') == fixtures.git(shallow, 'rev-parse', 'reviewed')
    assert fixtures.git(copies[0], 'rev-list', '--count', 'HEAD') == '1'
    assert fixtures.git(copies[0], 'rev-parse', '--is-shallow-repository') == 'true'
    assert (copies[1] / '.git').is_dir() and not (copies[1] / 'fixture.txt').exists()
    assert fixtures.git(copies[2], 'config', '--get', 'remote.origin.partialclonefilter') == 'blob:none'
    omitted = fixtures.git(partial, 'rev-parse', 'HEAD^:fixture.txt')
    assert '?' + omitted in fixtures.git(copies[2], 'rev-list', '--objects', '--missing=print', 'HEAD').splitlines()
    assert fixtures.git(copies[3], 'rev-list', '--count', 'HEAD') == '4'
    assert '?' + fixtures.git(full, 'rev-parse', 'HEAD^:fixture.txt') not in fixtures.git(
        copies[3], 'rev-list', '--objects', '--missing=print', 'HEAD').splitlines()
    for source, copy in ((partial, copies[2]), (full, copies[3])):
        assert fixtures.git(copy, 'rev-parse', 'HEAD') == fixtures.git(source, 'rev-parse', 'HEAD')
        assert (copy / 'fixture.txt').read_bytes() == (source / 'fixture.txt').read_bytes()
    assert [checkout_footprint(fixtures, source) for source in sources] == footprints
    tabs = driver.script("""return [...document.querySelectorAll('.repo-tab-main[role=tab]')]
      .map(node => node.querySelector('.repo-tab-full-label').textContent.trim());""")
    assert tabs == [active.name, shallow.name, partial.name, full.name], tabs
    driver.wait('return document.querySelector(".status-repository-path")?.textContent.trim() === ' + json.dumps(str(active)))
    report['workspaceCloneOptions'] = {'reviewed': reviewed, 'results': results, 'tabs': tabs, 'picker': picker}
    report['scenarios'].append('native-workspace-clone-options-apply-per-row-and-preserve-successful-siblings')
    return active, repo_id
