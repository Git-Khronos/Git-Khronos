"""Packaged multi-file hunk review with an independent Git oracle."""
from native_worktree_scenarios import checkout_footprint


def stash_hunk_batch(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository('stash-hunk-batch', commits=2)
    base = ''.join(f'line {number:02}\n' for number in range(1, 65))
    first, second, indexed = (repo / name for name in ('batch-a.txt', 'batch-b.txt', 'index.txt'))
    for file in (first, second, indexed):
        file.write_text(base)
    fixtures.git(repo, 'add', '--', first.name, second.name, indexed.name)
    fixtures.git(repo, 'commit', '-qm', 'Prepare files for reviewed multi-file stash')
    first_only = base.replace('line 30\n', 'keep first\nextra unselected line\n')
    first_working = first_only.replace('line 05\n', 'stash first\nextra selected line\n').replace('line 56\n', '')
    second_only = base.replace('line 09', 'keep second')
    second_working = second_only.replace('line 59', 'stash second')
    first.write_text(first_working)
    second.write_text(second_working)
    indexed.write_text('separately staged\n')
    fixtures.git(repo, 'add', indexed.name)
    names = (first.name, second.name, indexed.name)
    review = '[aria-labelledby="file-confirmation-title"]'

    def queue():
        driver.click_visible('.wip-nav')
        driver.click_visible(f'[aria-label="View changes in {first.name}"]')
        driver.click_visible('[data-diff-mode="hunk"]')
        for number in (1, 3):
            driver.click_scrolled_text(f'[aria-label="Include hunk {number} in stash selection"]',
                                       'Queue for Stash', wait_for_ready=True)
        driver.click_visible('[aria-label="Next changed file"]')
        driver.wait(f"""return !!document.querySelector('[aria-label="Copy path for {second.name}"]')""")
        driver.click_scrolled_text('[aria-label="Include hunk 2 in stash selection"]',
                                   'Queue for Stash', wait_for_ready=True)
        driver.click_visible('[aria-label="Queued stash hunks"] button', 'Review 3 stash hunks')
        driver.wait(f"""const dialog = document.querySelector({review!r});
          return dialog?.querySelector('h2')?.textContent.trim() === 'Stash selected hunks'
            && dialog?.textContent.includes({first.name!r}) && dialog?.textContent.includes({second.name!r});""")
        reviewed = driver.script(f"""return [...document.querySelectorAll({(review + ' .discard-preview-paths li')!r})]
          .map(li => li.textContent.trim());""")
        assert reviewed == [first.name + ': Hunks 1, 3 (unstaged)', second.name + ': Hunks 2 (unstaged)'], reviewed
        return reviewed

    repo_id = open_ui(driver, repo)
    reviewed_rows = queue()
    first.write_text(first_working.replace('stash first', 'externally changed after review'))
    stale = checkout_footprint(fixtures, repo, names)
    driver.click_scrolled_text(review + ' .confirm-action', 'Save to Stashes', wait_for_ready=True)
    driver.wait("return document.querySelector('.error-toast')?.textContent.includes('changed after this diff was opened')")
    assert checkout_footprint(fixtures, repo, names) == stale
    assert not fixtures.git(repo, 'stash', 'list')
    assert driver.invoke('load_discard_recoveries', repoId=repo_id) == []
    report['scenarios'].append('native-stale-selected-hunk-batch-leaves-all-files-index-and-stashes-unchanged')

    first.write_text(first_working)
    before = checkout_footprint(fixtures, repo, names)
    repo_id = open_ui(driver, repo)
    assert queue() == reviewed_rows
    driver.click_scrolled_text(review + ' .confirm-action', 'Save to Stashes', wait_for_ready=True)
    driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Selected hunks saved in one stash')")
    after = checkout_footprint(fixtures, repo, names)
    assert before['head'] == after['head'] and before['indexSha256'] == after['indexSha256']
    assert first.read_text() == first_only
    assert second.read_text() == second_only
    assert indexed.read_text() == 'separately staged\n'
    assert len(fixtures.git(repo, 'stash', 'list').splitlines()) == 1
    assert fixtures.git(repo, 'show', f'stash@{{0}}:{first.name}').splitlines() == (
        base.replace('line 05\n', 'stash first\nextra selected line\n').replace('line 56\n', '').splitlines()
    )
    assert fixtures.git(repo, 'show', f'stash@{{0}}:{second.name}').splitlines() == base.replace('line 59', 'stash second').splitlines()
    assert fixtures.git(repo, 'diff', '--name-only', 'stash@{0}^1', 'stash@{0}').splitlines() == [first.name, second.name]
    report['stashHunkBatch'] = {'reviewed': reviewed_rows, 'stashesCreated': 1, 'keptIndex': True, 'staleRefused': True}
    report['scenarios'].append('native-one-stash-for-selected-hunks-across-files-preserves-unselected-edits-and-index')
    return repo, repo_id


def mixed_stash_hunk_batch(driver, fixtures, report):
    from native_acceptance import open_ui

    review = '[aria-labelledby="file-confirmation-title"]'
    base = ''.join(f'line {number:02}\n' for number in range(1, 65))
    for mode in ('overlap', 'stale', 'independent'):
        repo = fixtures.repository(f'stash-hunk-{mode}', commits=2)
        name, sibling = 'a-mixed.txt', 'z-sibling.txt'
        file = repo / name
        file.write_text(base)
        (repo / sibling).write_text(base)
        fixtures.git(repo, 'add', '--', name, sibling)
        fixtures.git(repo, 'commit', '-qm', 'Prepare mixed hunk review')
        staged = base.replace('line 08', 'selected staged').replace('line 22', 'keep staged')
        file.write_text(staged)
        (repo / sibling).write_text('keep sibling staged\n')
        fixtures.git(repo, 'add', '--', name, sibling)
        working = (staged.replace('selected staged', 'overlapping working') if mode == 'overlap'
                   else staged.replace('line 37', 'selected working')).replace('line 59', 'keep working')
        file.write_text(working)
        if mode == 'independent':
            (repo / sibling).write_text('keep sibling working\n')

        repo_id = open_ui(driver, repo)
        driver.click_visible('.wip-nav')
        driver.click_visible(f'[aria-label="View changes in {name}"]')
        driver.click_visible('[data-diff-mode="hunk"]')
        pick = '[aria-label="Include hunk 1 in stash selection"]'
        driver.click_scrolled_text(pick, 'Queue for Stash', wait_for_ready=True)
        # Working entries precede staged entries; in the success case the
        # sibling also has working changes. Wait for the intended diff itself.
        driver.click_visible('[aria-label="Next changed file"]')
        if mode == 'independent':
            driver.wait(f"""return !!document.querySelector('[aria-label="Copy path for {sibling}"]')""")
            driver.click_visible('[aria-label="Next changed file"]')
        driver.wait("""return [...document.querySelectorAll('.focus-diff-code')]
          .some(line => line.textContent.includes('selected staged') && line.closest('.focus-diff-line.addition'));""")
        driver.click_scrolled_text(pick, 'Queue for Stash', wait_for_ready=True)
        driver.click_visible('[aria-label="Queued stash hunks"] button', 'Review 2 stash hunks')
        rows = [f'{name}: Hunks 1 (unstaged)', f'{name}: Hunks 1 (staged)']
        row_selector = review + ' .discard-preview-paths li'
        driver.wait(f"""return JSON.stringify([...document.querySelectorAll({row_selector!r})]
          .map(li => li.textContent.trim())) === JSON.stringify({rows!r});""")
        if mode == 'stale':
            # Change working bytes only after both side patches are reviewed.
            file.write_text(working.replace('selected working', 'external working edit'))
        assert not fixtures.git(repo, 'stash', 'list')
        before = checkout_footprint(fixtures, repo, (name, sibling))
        driver.click_scrolled_text(review + ' .confirm-action', 'Save to Stashes', wait_for_ready=True)
        if mode != 'independent':
            message = ('cannot be separated safely' if mode == 'overlap' else 'no longer match the review')
            driver.wait(f"return document.querySelector('.error-toast')?.textContent.includes({message!r})")
            assert checkout_footprint(fixtures, repo, (name, sibling)) == before
            assert not fixtures.git(repo, 'stash', 'list')
            report['scenarios'].append(f'native-mixed-hunk-stash-refuses-{mode}-without-publishing-or-cleanup')
            continue

        driver.wait("return document.querySelector('.activity-status')?.textContent.includes('Selected hunks saved in one stash')")
        after = checkout_footprint(fixtures, repo, (name, sibling))
        assert before['head'] == after['head'] and before['branch'] == after['branch']
        assert before['files'][sibling] == after['files'][sibling]
        assert fixtures.git(repo, 'show', f':{sibling}') == 'keep sibling staged'
        assert fixtures.git(repo, 'show', f':{name}').splitlines() == base.replace('line 22', 'keep staged').splitlines()
        assert file.read_text() == base.replace('line 22', 'keep staged').replace('line 59', 'keep working')
        assert len(fixtures.git(repo, 'stash', 'list').splitlines()) == 1
        index_only = base.replace('line 08', 'selected staged')
        assert fixtures.git(repo, 'show', f'stash@{{0}}^2:{name}').splitlines() == index_only.splitlines()
        assert fixtures.git(repo, 'show', f'stash@{{0}}:{name}').splitlines() == (
            index_only.replace('line 37', 'selected working').splitlines()
        )
        for old, new in (('stash@{0}^1', 'stash@{0}^2'), ('stash@{0}^2', 'stash@{0}')):
            assert fixtures.git(repo, 'diff', '--name-only', old, new) == name
        report['mixedStashHunkBatch'] = {'reviewed': rows, 'stashesCreated': 1, 'separateParentDiffs': True}
        report['scenarios'].append('native-mixed-hunk-stash-preserves-unselected-index-and-working-edits')
    return repo, repo_id
