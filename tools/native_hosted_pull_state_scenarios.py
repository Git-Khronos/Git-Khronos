"""One-shot GitHub PR lifecycle reviews using the owned CLI only."""
import json

from native_worktree_scenarios import checkout_footprint


def qualify_pull_state(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repo = fixtures.repository('pull-state', commits=3)
    slug = 'owned-fixture/pull-state'
    fixtures.git(repo, 'remote', 'add', 'origin', f'https://github.com/{slug}.git')
    before = checkout_footprint(fixtures, repo)
    gate = fixtures.hosting_gate
    settings = gate / 'config.json'
    initial = settings.read_bytes()
    config = dict(repository=slug, allowWrites=True, allowPullState=True,
                  oid=before['head'], baseOid=fixtures.git(repo, 'rev-parse', 'HEAD~1'))
    panel = 'gk-hosted-write-panel'

    def writes():
        return [r for r in map(json.loads, (gate / 'requests.jsonl').read_text().splitlines()) if r['method'] != 'GET']

    try:
        settings.write_text(json.dumps(config))
        repo_id = open_ui(driver, repo)
        driver.activate_visible_by_key('.workspace-toggle')
        driver.click_scrolled_text('.workspace-menu-actions button', 'Reviews and checks', wait_for_ready=True)
        driver.wait("return !!document.querySelector('#hosting-state:not(:disabled)')")
        for index, (prior, desired, mode) in enumerate([
            ('open', 'closed', 'confirmed'), ('closed', 'open', 'confirmed'),
            ('open', 'closed', 'denyBeforeWrite'), ('open', 'closed', 'uncertainAfterWrite'),
        ]):
            settings.write_text(json.dumps(config | {mode: True}))
            driver.script("""const select=document.querySelector('#hosting-state');
                select.value=arguments[0]; select.dispatchEvent(new Event('change', {bubbles:true}));""", prior)
            driver.activate_visible_by_key('gk-hosting-panel button', 'Load from GitHub')
            driver.activate_visible_by_key('gk-hosting-panel button', 'Inspect #1')
            verb = 'Close' if desired == 'closed' else 'Reopen'
            driver.activate_visible_by_key('gk-hosting-panel button', verb + ' pull request…')
            driver.activate_visible_by_key(panel + ' button', 'Prepare submission preview')
            driver.wait("""const text=document.querySelector('[data-write-preview]')?.textContent;
              return text?.includes('owned-author') && text.includes('owned-fixture/pull-state')
                && text.includes('GitHub does not lock the head')""")
            assert len(writes()) == index
            driver.activate_visible_by_key(panel + ' button', verb + ' pull request #1')
            if mode == 'confirmed':
                driver.wait(f"""return document.querySelector('[data-write-receipt]')?.textContent.includes('is {desired}.')""")
            else:
                driver.wait(f"""return document.querySelector('{panel}')?.textContent.includes('may already have been applied')
                    && !document.querySelector('[data-write-receipt], {panel} .submit')""")
            calls = writes()
            assert len(calls) == index + 1 and calls[-1]['method'] == 'PATCH'
            assert calls[-1]['endpoint'] == 'repos/' + slug + '/pulls/1'
            assert calls[-1]['payload'] == {'state': desired}
            state = json.loads((gate / 'write-state.json').read_text())
            assert state['pullState'] == (prior if mode == 'denyBeforeWrite' else desired)
            driver.activate_visible_by_key(panel + ' button', 'Close submission')
            driver.wait("return !document.querySelector('gk-hosted-write-panel')")
            report['scenarios'].append(f'pull-{desired}-{mode}-one-explicit-request')
        (output / 'pull-state-writes.json').write_text(json.dumps(writes(), indent=2))
        assert checkout_footprint(fixtures, repo) == before
        return repo, repo_id
    finally:
        settings.write_bytes(initial)
