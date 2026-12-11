"""Qualify reviewed worktree refusals using only runner-owned checkouts."""
import json

from native_worktree_scenarios import checkout_footprint


def stale_worktree_reviews(driver, fixtures, report):
    from native_acceptance import open_ui

    main = fixtures.repository('stale-worktree-review', commits=2)
    linked = fixtures.root / 'owned-reviewed-checkout'
    branch = 'owned-stale-review'
    fixtures.git(main, 'worktree', 'add', '-b', branch, str(linked))
    for repo in (main, linked):
        file = repo / 'fixture.txt'
        file.write_text('Owned staged review data.\n')
        fixtures.git(repo, 'add', 'fixture.txt')
        file.write_text('Owned working review data.\n')
    linked_files = ('fixture.txt', 'note.txt')
    (linked / 'note.txt').write_text('Untracked linked worktree data.\n')
    (main / 'note.txt').write_text('Untracked source checkout data.\n')
    report['staleWorktreeReviews'] = observations = {}
    modal = 'gk-worktree-move-dialog [role=dialog]'
    menu = '.worktree-card-menu [role=menuitem]'

    def footprint(path=linked):
        return {
            'source': checkout_footprint(fixtures, main, linked_files),
            'linked': checkout_footprint(fixtures, path, linked_files),
            'registrations': fixtures.git(main, 'worktree', 'list', '--porcelain', '-z'),
            'linkedGitFile': (path / '.git').read_text(),
            'registeredGitFile': (main / '.git/worktrees' / linked.name / 'gitdir').read_text(),
        }

    def open_action(action, review):
        driver.click_visible(f'[aria-label="Worktree actions for {branch}"]')
        driver.click_scrolled_text(menu, action, wait_for_ready=True)
        driver.wait(f"return !!document.querySelector({review!r})")
        assert str(main) in driver.script('return document.querySelector(arguments[0]).textContent', review)

    def set_field(field, value):
        driver.script('''const field = document.querySelector(arguments[0]);
          field.value = arguments[1]; field.dispatchEvent(new Event('input', { bubbles: true }));''',
                      field, str(value))

    def refusal(selector, text):
        driver.wait(f"return document.querySelector({selector!r})?.textContent.includes({text!r})")
        return driver.script('return document.querySelector(arguments[0]).textContent.trim()', selector)

    repo_id = open_ui(driver, main)
    toggle = '#reference-section-worktrees .heading-toggle'
    if driver.script("return document.querySelector(arguments[0])?.getAttribute('aria-expanded') === 'false'", toggle):
        driver.click_visible(toggle)

    # The reviewed destination is free at review time, then another ordinary
    # directory takes the slot before the user submits.
    destination = fixtures.root / 'occupied-after-review'
    open_action('Move linked worktree…', modal)
    set_field('#move-parent', fixtures.root)
    set_field('#move-folder', destination.name)
    assert not destination.exists()
    destination.mkdir()
    witness = destination / 'keep.txt'
    witness.write_bytes(b'Owned destination contents must survive.\n')
    before = footprint()
    driver.click_scrolled_text(modal + ' button[type=submit]', 'Move worktree', wait_for_ready=True)
    alert = refusal(modal + ' [role=alert]', 'That destination already exists.')
    assert footprint() == before
    assert list(destination.iterdir()) == [witness]
    assert witness.read_bytes() == b'Owned destination contents must survive.\n'
    observations['move'] = {'message': alert, 'bothCheckoutsUnchanged': True, 'destinationUnchanged': True}
    report['scenarios'].append('native-stale-worktree-move-refuses-newly-occupied-destination')
    driver.key('\ue00c')
    driver.wait(f"return !document.querySelector({modal!r})")

    # A Git lock acquired after the removal review must win over the
    # review's older state, including when branch deletion was selected.
    removal = '[aria-labelledby="remove-worktree-title"]'
    open_action('Remove worktree and delete branch', removal)
    fixtures.git(main, 'worktree', 'lock', '--reason', 'New lock after review', str(linked))
    before = footprint()
    driver.click_visible(removal + ' .confirm-action', 'Remove and delete branch')
    alert = refusal('.error-toast', 'Unlock that worktree before removing it.')
    assert footprint() == before
    assert 'locked New lock after review' in before['registrations']
    assert driver.invoke('load_operation_recoveries', repoId=repo_id) == []
    observations['remove'] = {'message': alert, 'bothCheckoutsUnchanged': True, 'lockUnchanged': True}
    report['scenarios'].append('native-stale-worktree-removal-respects-new-lock-and-keeps-branch')
    fixtures.git(main, 'worktree', 'unlock', str(linked))

    # An external rename creates a legitimate repair review. The old path
    # then becomes occupied again while the actual checkout still exists.
    actual = fixtures.root / 'owned-checkout-external-move'
    linked.rename(actual)
    open_ui(driver, main)
    open_action('Repair after external move…', modal)
    set_field('#repair-directory', actual)
    linked.mkdir()
    witness = linked / 'keep.txt'
    witness.write_bytes(b'Owned contents at the old path.\n')
    before = footprint(actual)
    driver.click_scrolled_text(modal + ' button[type=submit]', 'Repair registration', wait_for_ready=True)
    alert = refusal(modal + ' [role=alert]', 'The registered source path still exists.')
    assert footprint(actual) == before
    assert list(linked.iterdir()) == [witness]
    assert witness.read_bytes() == b'Owned contents at the old path.\n'
    observations['repair'] = {'message': alert, 'bothCheckoutsUnchanged': True, 'registrationUnchanged': True}
    report['scenarios'].append('native-stale-worktree-repair-refuses-when-registered-source-returns')
    return main, driver.invoke("open_repository", path=str(main))["id"]
