"""Reviewed issue changes against a private offline GitHub CLI fixture."""
import json

from native_worktree_scenarios import checkout_footprint


def qualify_issue_edit(driver, fixtures, report, output):
    from native_acceptance import open_ui

    repo = fixtures.repository('issue-edit', commits=2)
    slug = 'owned-fixture/issue-edit'
    fixtures.git(repo, 'remote', 'add', 'origin', f'https://github.com/{slug}.git')
    before = checkout_footprint(fixtures, repo)
    gate = fixtures.hosting_gate
    settings = gate / 'config.json'
    initial = settings.read_bytes()
    config = dict(repository=slug, issueEdit=True, oid=before['head'])
    panel = 'gk-hosted-issue-editor'
    state = gate / 'write-state.json'

    def writes():
        calls = map(json.loads, (gate / 'requests.jsonl').read_text().splitlines())
        return [r['payload']['variables']['input'] for r in calls
                if r['method'] == 'POST' and r['payload']['query'].strip().startswith('mutation ')]

    def click(text):
        driver.activate_visible_by_key(panel + ' button', text)

    def draft(field, text):
        driver.activate_visible_by_key('gk-hosting-panel button', 'Edit issue #1…')
        driver.wait("return !!document.querySelector('#issue-draft-title')?.value")
        driver.script("""const field=document.querySelector(arguments[0]);
          field.value=arguments[1];field.dispatchEvent(new Event('input',{bubbles:true}));""",
                      '#issue-draft-' + field, text)
        click('Review issue changes')

    try:
        settings.write_text(json.dumps(config))
        repo_id = open_ui(driver, repo)
        driver.activate_visible_by_key('.workspace-toggle')
        driver.click_scrolled_text('.workspace-menu-actions button', 'Reviews and checks', wait_for_ready=True)
        driver.wait("return !!document.querySelector('#hosting-section')")
        driver.script("""const field=document.querySelector('#hosting-section');
            field.value='issues';field.dispatchEvent(new Event('change',{bubbles:true}));""")
        driver.activate_visible_by_key('gk-hosting-panel button', 'Load from GitHub')
        draft('title', 'Revised title')
        driver.wait("return !!document.querySelector('gk-hosted-issue-editor h4')")
        assert not writes()
        state.write_text(json.dumps({'body': 'Concurrent text'}))
        click('Save reviewed changes to #1')
        driver.wait("return document.querySelector('#issue-draft-title')?.value === 'Revised title'")
        assert not writes()
        click('Review issue changes')
        driver.wait("return document.querySelector('gk-hosted-issue-editor pre + pre')?.textContent === 'Concurrent text'")
        click('Compare draft against latest version')
        driver.wait("return document.querySelector('#issue-draft-body')?.value === 'Concurrent text'")
        click('Review issue changes')
        click('Save reviewed changes to #1')
        driver.wait("return document.querySelector('gk-hosted-issue-editor')?.textContent.includes('GitHub confirmed')")
        assert writes() == [{'id': 'I_owned', 'title': 'Revised title'}]
        assert json.loads(state.read_text())['body'] == 'Concurrent text'
        report['scenarios'].append('reviewed-title-keeps-concurrent-description-after-explicit-comparison')
        click('Close issue draft')
        driver.wait("return !document.querySelector('gk-hosted-issue-editor')")
        settings.write_text(json.dumps(config | {'loseIssueReply': True}))
        draft('body', 'New body')
        click('Save reviewed changes to #1')
        driver.wait("return document.querySelector('gk-hosted-issue-editor')?.textContent.includes('Nothing was retried')")
        assert len(writes()) == 2 and writes()[1] == {'id': 'I_owned', 'body': 'New body'}
        assert json.loads(state.read_text())['title'] == 'Revised title'
        assert not driver.script("return !!document.querySelector('#issue-draft-title, gk-hosted-issue-editor h4')")
        report['scenarios'].append('issue-body-lost-acknowledgment-no-replay')
        (output / 'issue-edits.json').write_text(json.dumps(writes(), indent=2))
        assert checkout_footprint(fixtures, repo) == before
        return repo, repo_id
    finally:
        settings.write_bytes(initial)
