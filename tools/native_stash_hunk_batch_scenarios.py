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
        assert reviewed == [first.name + ': Hunks 1, 3', second.name + ': Hunks 2'], reviewed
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
