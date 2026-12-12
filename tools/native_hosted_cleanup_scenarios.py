"""Merged PR branch cleanup against an owned bare Git receiver and offline CLI."""
import json
import shlex

from native_worktree_scenarios import checkout_footprint


def qualify_cleanup(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repo = fixtures.repository('cleanup', commits=3)
    slug = 'owned-fixture/cleanup'
    def git(*args):
        return fixtures.git(repo, *args)

    oid = git('rev-parse', 'HEAD~1')
    git('branch', 'feature', oid)
    receiver = fixtures.root / 'owned-receiver.git'
    git('clone', '--bare', str(repo), str(receiver))
    helper = fixtures.root / 'hosting-bin' / 'ssh'
    helper.write_text("""#!/bin/sh
set -eu
while [ "$#" -gt 2 ] && [ "$1" = -o ]; do shift 2; done
test "$#" = 2 && test "$1" = git@github.com && test "$2" = "git-receive-pack 'owned-fixture/cleanup.git'" || exit 1
exec git receive-pack """ + shlex.quote(str(receiver)) + "\n")
    helper.chmod(0o700)
    git('remote', 'add', 'origin', f'git@github.com:{slug}.git')
    before = checkout_footprint(fixtures, repo)
    gate = fixtures.hosting_gate
    settings = gate / 'config.json'
    initial = settings.read_bytes()
    panel = 'gk-hosted-write-panel'

    def refs():
        return fixtures.git(receiver, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads')

    try:
        settings.write_text(json.dumps(dict(repository=slug, allowWrites=True, allowCleanup=True,
                                            oid=oid, baseOid=before['head'])))
        repo_id = open_ui(driver, repo)
        driver.activate_visible_by_key(".workspace-toggle")
        driver.click_scrolled_text(".workspace-menu-actions button", "Reviews and checks", wait_for_ready=True)
        driver.wait("return !!document.querySelector('#hosting-state:not(:disabled)')")
        driver.script("""const select=document.querySelector('#hosting-state');
            select.value='closed'; select.dispatchEvent(new Event('change', {bubbles:true}));""")
        driver.activate_visible_by_key('gk-hosting-panel button', 'Load from GitHub')
        driver.activate_visible_by_key('gk-hosting-panel button', 'Inspect #1')
        driver.activate_visible_by_key('gk-hosting-panel button', 'Review source branch deletion…')
        driver.activate_visible_by_key(panel + ' button', 'Prepare submission preview')
        driver.wait("""const text=document.querySelector('[data-write-preview]')?.textContent;
          return text?.includes('refs/heads/feature') && text.includes('owned-fixture/cleanup')
            && text.includes('OID') && text.includes('origin')""".replace('OID', oid))
        original = refs()
        assert 'refs/heads/feature ' + oid in original
        driver.activate_visible_by_key(panel + ' button', 'Delete remote branch feature')
        driver.wait("""return document.querySelector('[data-write-receipt]')?.textContent.includes('Git confirmed deletion')""")
        assert refs() == "refs/heads/main " + before['head']
        assert git('rev-parse', 'refs/heads/feature') == oid
        assert checkout_footprint(fixtures, repo) == before
        assert all(json.loads(row)['method'] == 'GET' for row in (gate / 'requests.jsonl').read_text().splitlines())
        (output / 'cleanup-refs.json').write_text(json.dumps(dict(before=original, after=refs())))
        report['scenarios'].append('explicit-merged-source-deletion-preserves-local-and-base-branches')
        return repo, repo_id
    finally:
        settings.write_bytes(initial)
