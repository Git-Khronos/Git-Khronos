"""Exact graph ref visibility across two owned linked checkouts and restart."""
import json

from native_worktree_scenarios import checkout_footprint


def graph_filter_worktree(driver, fixtures, report):
    repo = fixtures.repository('owned-graph-primary', commits=1)
    linked = fixtures.root / 'owned-graph-linked'
    base = fixtures.git(repo, 'rev-parse', 'HEAD')
    local_ref, remote_ref = 'refs/heads/origin/topic', 'refs/remotes/origin/topic'
    fixtures.git(repo, 'remote', 'add', 'origin', str(repo))
    fixtures.git(repo, 'switch', '-qc', 'origin/topic', base)
    fixtures.git(repo, 'commit', '-qm', 'Graph fixture local tip', '--allow-empty')
    local = fixtures.git(repo, 'rev-parse', 'HEAD')
    fixtures.git(repo, 'switch', '-qc', 'remote-only-fixture', base)
    fixtures.git(repo, 'commit', '-qm', 'Graph fixture remote tip', '--allow-empty')
    remote = fixtures.git(repo, 'rev-parse', 'HEAD')
    fixtures.git(repo, 'update-ref', remote_ref, remote)
    fixtures.git(repo, 'switch', '-q', 'main')
    fixtures.git(repo, 'branch', '-D', 'remote-only-fixture')
    fixtures.git(repo, 'worktree', 'add', '-qb', 'linked-checkout', str(linked), base)
    assert local != remote
    before = [checkout_footprint(fixtures, path) for path in (repo, linked)]
    evidence = report['graphFilterWorktree'] = {'referenceTips': {local_ref: local, remote_ref: remote}}

    # Seed only the existing persisted workspace schema; all graph filters are
    # then chosen using trusted input in the packaged renderer.
    workspace = {'id': 'owned-graph-filter', 'name': 'Owned graph filter',
                 'repositoryPaths': [str(repo), str(linked)], 'activeRepositoryPath': str(repo)}
    driver.wait("return !!document.querySelector('gk-root')")
    driver.script("""
      localStorage.clear();
      localStorage.setItem('git-khronos.workspaces.v1', JSON.stringify([arguments[0]]));
      localStorage.setItem('git-khronos.active-workspace.v1', arguments[0].id);
    """, workspace)
    driver.reload()

    def active(path):
        driver.wait("return document.querySelector('.status-repository-path')?.textContent.trim() === "
                    + json.dumps(str(path)), 15)

    def visit(path):
        selector = '.repo-tab-main[role=tab][title$=' + json.dumps(str(path), ensure_ascii=False) + ']'
        driver.click_visible(selector)
        active(path)

    def graph(label, expected):
        read = f"""const rows = new Set([...document.querySelectorAll('.commit-row[data-commit-oid]')]
            .map(row => row.dataset.commitOid));
          const visible = {{localTipVisible: rows.has({local!r}), remoteTipVisible: rows.has({remote!r})}};"""
        try:
            evidence[label] = driver.wait(read + f"""
              return rows.has({base!r}) && visible.localTipVisible === {json.dumps(expected[0])}
                && visible.remoteTipVisible === {json.dumps(expected[1])} ? visible : null;""", 8)
        except TimeoutError:
            evidence[label] = driver.script(read + "return visible;")
            raise

    def trigger(label):
        driver.activate_visible_by_key('button[aria-label=' + json.dumps(label) + ']')

    active(repo)
    graph('primaryUnfiltered', (True, True))
    trigger('Hide origin/topic from graph')
    graph('primaryLocalHidden', (False, True))
    visit(linked)
    graph('linkedStartsUnfiltered', (True, True))
    trigger('Hide remote origin in graph')
    graph('linkedRemoteGroupHidden', (True, False))
    trigger('Show remote origin in graph')
    graph('linkedRemoteGroupRestored', (True, True))
    driver.context_click('button.remote-branch-item[aria-label="Remote branch origin/topic"]')
    driver.activate_visible_by_key('gk-graph-action-menu [role=menuitem]', 'Solo branch')
    graph('linkedRemoteSolo', (False, True))
    assert driver.script("return document.querySelector('.reference-filter-bar')?.textContent.includes('SOLO MODE')")
    report['scenarios'].append('native-graph-filters-distinguish-local-and-remote-refs-with-the-same-name')

    visit(repo)
    graph('primaryRestored', (False, True))
    assert driver.script("return document.querySelector('.reference-filter-bar')?.textContent.includes('1 HIDDEN')")
    evidence['restart'] = driver.restart_application()
    active(repo)
    graph('primaryAfterRestart', (False, True))
    assert driver.script("return document.querySelector('.reference-filter-bar')?.textContent.includes('1 HIDDEN')")
    visit(linked)
    graph('linkedAfterRestart', (False, True))
    assert driver.script("return document.querySelector('.reference-filter-bar')?.textContent.includes('SOLO MODE')")
    assert [checkout_footprint(fixtures, path) for path in (repo, linked)] == before
    report['scenarios'].append('native-graph-filter-states-are-checkout-local-and-survive-process-restart')
    return linked, driver.invoke('open_repository', path=str(linked))['id']
