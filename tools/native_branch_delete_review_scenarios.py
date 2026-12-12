"""Refuse stale destructive branch reviews in the packaged UI and native command."""

import json

from native_worktree_scenarios import checkout_footprint


def stale_branch_delete_reviews(driver, fixtures, report):
    from native_acceptance import open_ui

    branch = 'reviewed-delete'
    modal = '[aria-labelledby="branch-confirmation-title"]'
    owned_files = ('fixture.txt', 'staged.txt', 'draft.txt')
    results = report['staleBranchDeleteReviews'] = []
    for change in ('tip-moved', 'checkout-occupied'):
        for force in (False, True):
            identity = f'{change}-{"force" if force else "safe"}'
            repo = fixtures.repository('delete-review-' + identity, commits=3)
            linked = fixtures.root / ('delete-linked-' + identity)
            fixtures.git(repo, 'branch', branch, 'HEAD^')
            tip = fixtures.git(repo, 'rev-parse', 'refs/heads/' + branch)
            fixtures.git(repo, 'worktree', 'add', '-q', '-b', 'linked-safe', str(linked), tip)
            for checkout in (repo, linked):
                (checkout / 'staged.txt').write_text('staged ' + checkout.name + '\n')
                fixtures.git(checkout, 'add', '--', 'staged.txt')
                (checkout / 'draft.txt').write_text('draft ' + checkout.name + '\n')
            repo_id = open_ui(driver, repo)
            assert not driver.invoke('load_operation_recoveries', repoId=repo_id)
            driver.context_click(f'[aria-label="Local branch {branch}"]')
            driver.click_scrolled_text('.graph-action-menu button', 'Delete branch…', wait_for_ready=True)
            driver.wait('return !!document.querySelector(' + json.dumps(modal) + ')')
            assert driver.script("""const dialog = document.querySelector(arguments[0]);
              return dialog?.querySelector('#branch-confirmation-title')?.textContent.trim() === arguments[1]
                && !!dialog.querySelector('code[title="' + arguments[2] + '"]')
                && dialog.textContent.includes(arguments[3]);""", modal, branch, tip, str(repo))
            if force:
                driver.click_visible(modal + ' .force-delete-option input')
            assert driver.script('return document.querySelector(arguments[0]).checked',
                                 modal + ' .force-delete-option input') == force

            if change == 'tip-moved':
                fixtures.git(repo, 'update-ref', 'refs/heads/' + branch, 'HEAD', tip)
                assert fixtures.git(repo, 'rev-parse', 'refs/heads/' + branch) != tip
            else:
                fixtures.git(linked, 'switch', '-q', branch)
                assert fixtures.git(linked, 'branch', '--show-current') == branch
                assert fixtures.git(linked, 'rev-parse', 'HEAD') == tip
            assert fixtures.git(repo, 'branch', '--show-current') == 'main'
            before = [checkout_footprint(fixtures, checkout, owned_files) for checkout in (repo, linked)]
            links = fixtures.git(repo, 'worktree', 'list', '--porcelain')
            driver.click_visible(modal + ' .confirm-action', 'Delete branch')
            driver.wait('return !document.querySelector(' + json.dumps(modal) + ')')
            message = driver.wait("return document.querySelector('.error-toast')?.textContent.trim()")
            if change == 'tip-moved':
                assert 'selected branch moved' in message.lower(), message
            else:
                assert branch in message and ('used by worktree' in message or 'checked out' in message), message
            assert [checkout_footprint(fixtures, checkout, owned_files) for checkout in (repo, linked)] == before
            assert fixtures.git(repo, 'worktree', 'list', '--porcelain') == links
            assert not driver.invoke('load_operation_recoveries', repoId=repo_id)

            # A watcher may let the visible UI refuse a moved ref before it
            # invokes native. Exercise the exact captured request independently.
            try:
                driver.invoke('delete_branch', repoId=repo_id, name=branch, force=force, expectedOid=tip)
            except RuntimeError as error:
                refusal = json.loads(str(error))
                if change == 'tip-moved':
                    assert refusal['kind'] == 'branchDeleteReviewChanged', refusal
                else:
                    assert refusal['kind'] == 'gitFailure' and (
                        'used by worktree' in refusal['message'] or 'checked out' in refusal['message']
                    ), refusal
            else:
                raise AssertionError('The native command accepted the stale reviewed delete')
            assert [checkout_footprint(fixtures, checkout, owned_files) for checkout in (repo, linked)] == before
            assert fixtures.git(repo, 'worktree', 'list', '--porcelain') == links
            assert not driver.invoke('load_operation_recoveries', repoId=repo_id)
            results.append({'change': change, 'force': force, 'reviewedTip': tip,
                            'visibleRefusal': message, 'nativeRefusal': refusal['kind']})
            report['scenarios'].append('native-branch-delete-refuses-' + identity)
    return repo, repo_id
