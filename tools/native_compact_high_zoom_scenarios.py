"""Exploratory private-display layout probe using trusted native key actions."""
from native_worktree_scenarios import checkout_footprint


def exercise(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repo = fixtures.repository('compact-high-zoom', commits=4)
    branch = 'long-working-branch-' + ('long-selection-context-' * 4) + 'tip'
    tag = 'long-release-tag-' + ('long-milestone-context-' * 4) + 'anchor'
    path = 'long-project-directory/' + ('long-fixture-segment-' * 4) + 'response.txt'
    git = lambda *args: fixtures.git(repo, *args)
    git('switch', '-c', branch)
    (repo / path).parent.mkdir()
    (repo / path).write_text('before baseline content\n')
    git('add', '--', path)
    git('commit', '-qm', 'Owned comparison base with a deliberately long history summary ' * 3)
    base = git('rev-parse', 'HEAD')
    git('tag', tag, base)
    (repo / path).write_text('after updated content\n')
    git('commit', '-qam', 'Owned comparison target with a deliberately long history summary ' * 3)
    tip = git('rev-parse', 'HEAD')
    (repo / path).write_text('unsaved authored content\n')
    before = checkout_footprint(fixtures, repo, (path,))
    repo_id = open_ui(driver, repo)
    evidence = report['layoutObservations'] = []

    geometry = '''const e = document.querySelector(arguments[0]);
      const box = e?.getBoundingClientRect();
      if (!box || !box.width || !box.height) return null;
      const under = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2);
      return {x: box.x, y: box.y, w: box.width, h: box.height,
        vw: innerWidth, vh: innerHeight, topmost: e.contains(under),
        hit: under?.outerHTML.split('>').at(0), style: getComputedStyle(e).display, label: e.getAttribute('aria-label')};'''
    file_control = f'gk-revision-inspector [aria-label="Open diff for {path}"]'
    for mode in ('standard', 'high-zoom'):
        if mode == 'high-zoom':
            zoom = '.zoom-select'
            driver.script('document.querySelector(arguments[0]).focus()', zoom)
            driver.key('\ue010')  # End: highest multiplier in the native select.
            driver.key('\ue007')
            driver.wait("return document.querySelector('.zoom-select').value === '200' && devicePixelRatio >= 1.99")
        if mode == 'high-zoom' and driver.script('''return !!document.querySelector('[aria-label="Hide Commit Panel"]')'''):
            driver.activate_visible_by_key('[aria-label="Hide Commit Panel"]')
        observed = {'mode': mode, 'window': driver.script(
            "return {w: innerWidth, h: innerHeight, scale: devicePixelRatio, screenW: screen.width, screenH: screen.height}")}
        evidence.append(observed)
        labels = (f'.commit-row[data-commit-oid="{tip}"] .current-ref',
                  f'.commit-row[data-commit-oid="{base}"] .interactive-tag-ref')
        observed['labels'] = [driver.script(geometry, label) for label in labels]
        driver.screenshot(output / f'graph-{mode}.png')
        current, release = observed['labels']
        assert current and current['topmost'] and current['label'] == f'Graph reference {branch}, local branch, current'
        assert release and release['topmost'] and release['label'] == f'Tag {tag}'
        assert driver.script("return !!document.querySelector('.current-ref gk-icon') && !!document.querySelector('.interactive-tag-ref gk-icon')")


        driver.activate_visible_by_key('.wip-row[data-graph-row]')
        if driver.script('''return !!document.querySelector('[aria-label="Show Commit Panel"]')'''):
            driver.activate_visible_by_key('[aria-label="Show Commit Panel"]')
        driver.activate_visible_by_key('[aria-label="Discard all unstaged changes"]')
        dialog = '[role="alertdialog"]'
        confirm = dialog + ' .confirm-action'
        driver.wait(f'return document.querySelector({confirm!r})?.getClientRects().length > 0')
        observed['confirm'] = driver.script(geometry, confirm)
        assert observed['confirm'] and observed['confirm']['topmost']
        assert observed['confirm']['y'] >= 0
        assert observed['confirm']['y'] + observed['confirm']['h'] <= observed['confirm']['vh']
        assert not driver.script(f'return document.querySelector({confirm!r}).disabled')
        driver.screenshot(output / f'confirmation-{mode}.png')
        driver.key('\ue00c')  # Cancel by Escape; no destructive test action.
        driver.wait(f'return !document.querySelector({dialog!r})')
        if driver.script('''return !!document.querySelector('[aria-label="Hide Commit Panel"]')'''):
            driver.activate_visible_by_key('[aria-label="Hide Commit Panel"]')
        assert checkout_footprint(fixtures, repo, (path,)) == before

        tip_row = f'.commit-row[data-commit-oid="{tip}"]'
        driver.activate_visible_by_key(tip_row)
        driver.wait(f'return document.querySelector({tip_row!r})?.getAttribute("aria-pressed") === "true"')
        if driver.script('''return !!document.querySelector('[aria-label="Show Commit Panel"]')'''):
            driver.activate_visible_by_key('[aria-label="Show Commit Panel"]')
        driver.activate_visible_by_key(file_control)
        driver.wait("return document.querySelector('.diff-primary-view')?.textContent.includes('after updated content')")
        layout = '[data-diff-mode][aria-pressed=true]'
        driver.script('document.querySelector(arguments[0]).focus()', layout)
        driver.key('\ue010')
        driver.wait("return document.querySelector('[data-diff-mode=split]').getAttribute('aria-pressed') === 'true'")
        observed['diff'] = driver.script('''return { layout: document.querySelector('.diff-primary-view')?.className,
          before: document.querySelector('.diff-primary-view')?.textContent.includes('before baseline content'),
          after: document.querySelector('.diff-primary-view')?.textContent.includes('after updated content'),
          stacked: !!document.querySelector('.diff-mode-split-compact')?.getClientRects().length };''')
        observed['workspaceWidth'] = driver.script('''const ws = document.querySelector('.diff-workspace');
          const mm = n => matchMedia('(max-width: '+n+'px)').matches; return {
             bounds: ws.getBoundingClientRect().width, width: getComputedStyle(ws).width,
             media600: mm(600), media760: mm(760), media1088: mm(1088)
          };''')
        observed['diffControls'] = {
            'layout': [driver.script(geometry, f'[data-diff-mode="{name}"]') for name in ('hunk', 'inline', 'split')],
            'insights': driver.script(geometry, '.diff-insight-toggle'),
        }
        driver.screenshot(output / f'diff-{mode}.png')
        assert all(item and item['topmost'] for item in observed['diffControls']['layout'])
        assert observed['diff']['before'] and observed['diff']['after']
        if observed['window']['w'] <= 820:
            assert observed['diff']['stacked']
        if not observed['diff']['stacked']:
            assert observed['workspaceWidth']['bounds'] > 820
        driver.click_performance_target('[data-diff-mode="inline"]')
        driver.wait("""return document.querySelector('[data-diff-mode="inline"]').getAttribute('aria-pressed') === 'true'""")
        driver.click_performance_target('[data-diff-mode="split"]')
        driver.wait("""return document.querySelector('[data-diff-mode="split"]').getAttribute('aria-pressed') === 'true'""")

        if mode == 'high-zoom':
            # Leave this very diff open across native page-zoom changes.
            for expected in (175, 150, 140, 125, 110, 100):
                driver.activate_visible_by_key('[aria-label="Decrease zoom"]')
                driver.wait(f"""return document.querySelector('.zoom-select')?.value === '{expected}'""")
            observed['afterZoomOut'] = driver.wait("""const pane = document.querySelector('.diff-workspace');
              const width = pane?.getBoundingClientRect().width;
              if (devicePixelRatio > 1.01 || !width) return null;
              const stacked = !!document.querySelector('.diff-mode-split-compact')?.getClientRects().length;
              return stacked === (width <= 820) && {width, stacked, scale: devicePixelRatio};""")
            assert observed['afterZoomOut']['width'] >= observed['workspaceWidth']['bounds']
            assert all(driver.script(geometry, f'[data-diff-mode="{name}"]')['topmost']
                       for name in ('hunk', 'inline', 'split'))
            driver.screenshot(output / 'diff-after-native-zoom-out.png')
        driver.activate_visible_by_key('.diff-close')
        assert checkout_footprint(fixtures, repo, (path,)) == before

    report['scenarios'].append('native-compact-high-zoom-diff-controls-and-confirmation-remain-reachable')
    return repo, repo_id
