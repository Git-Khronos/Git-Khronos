"""Verify packaged GitLab MR pagination and details with an owned TLS fixture."""
import json
from uuid import uuid4

from native_repository_navigation import open_gitlab_catalogue
from native_worktree_scenarios import checkout_footprint


def qualify_merge_requests(driver, fixtures, repository, report):
    gate, origin = fixtures.gitlab_gate, fixtures.gitlab_origin
    project, token = 'team/subgroup/owned-project', 'owned-api-fixture-token'
    prefix = '/api/v4/projects/101'
    mrs = prefix + '/merge_requests'
    page1 = mrs + '?per_page=20&page=1&scope=all&order_by=created_at&sort=desc'
    page2 = mrs + '?per_page=20&page=2&scope=all&order_by=created_at&sort=desc'
    detail = mrs + '/7'
    ledger = gate / 'requests.jsonl'
    before = checkout_footprint(fixtures, repository)

    def row(iid):
        return {'iid': iid, 'project_id': 101, 'target_project_id': 101,
                'source_project_id': 42, 'title': 'Owned request ' + str(iid),
                'state': 'opened', 'draft': True, 'source_branch': 'topic', 'target_branch': 'main'}

    desc = 'Owned literal <strong>text</strong>'
    (gate / 'fork-resources.json').write_text(json.dumps({
        page1: [row(iid) for iid in range(1, 21)], page2: [],
        detail: {**row(7), 'description': desc},
    }))

    def requests():
        return [json.loads(line) for line in ledger.read_text().splitlines()] if ledger.exists() else []

    def button(text):
        driver.click_scrolled_text('gk-gitlab-projects button', text, wait_for_ready=True)

    def fill(selector, value):
        driver.script("""const field = document.querySelector(arguments[0]);
          field.value = arguments[1];
          field.dispatchEvent(new Event('input',{bubbles:true}));""", selector, value)

    def exact_read(endpoint, start, *, denied=False):
        expected = ['/api/v4/user', prefix, endpoint]
        if not denied:
            expected.append('/api/v4/user')
        assert [row['path'] for row in requests()[start:]] == expected

    open_gitlab_catalogue(driver)
    assert not requests()
    fill('#gitlab-origin', origin)
    fill('#gitlab-token', token)
    button('Connect to GitLab')
    driver.wait("return !!document.querySelector('#gitlab-account')?.value")
    connection = driver.invoke('gitlab_connections')[0]
    assert connection['account'] == {'origin': origin, 'id': '41', 'login': 'owned-reader'}
    button('Load GitLab projects')
    driver.wait("""return !!document.querySelector('[aria-label="GitLab projects"] li strong')""")
    start = len(requests())
    button('Browse merge requests for ' + project)
    driver.wait("""return document.querySelectorAll('[aria-label="GitLab merge requests"] li').length === 20""")
    exact_read(page1, start)

    start = len(requests())
    button('Inspect merge request !7')
    driver.wait(f"""const details = document.querySelector('[aria-label="Merge request details"]');
      return details?.textContent.includes({json.dumps(desc)}) && !details.querySelector('strong');""")
    exact_read(detail, start)

    (gate / 'read-status.json').write_text(json.dumps({detail: 403}))
    start = len(requests())
    button('Inspect merge request !7')
    driver.wait("""return document.querySelector('gk-gitlab-projects [role=alert]')?.textContent.toLowerCase().includes('refused access');""")
    exact_read(detail, start, denied=True)
    alert = driver.script("return document.querySelector('gk-gitlab-projects [role=alert]').textContent")
    assert token not in alert and 'owned-upstream-diagnostic' not in alert
    (gate / 'read-status.json').unlink()

    start = len(requests())
    button('Next merge request page')
    driver.wait("""return document.querySelector('[aria-label="GitLab merge requests"]')?.textContent.includes('No merge requests');""")
    exact_read(page2, start)

    button('Disconnect owned-reader')
    driver.wait("return document.querySelector('#gitlab-account')?.value === ''")
    start = len(requests())
    try:
        driver.invoke('load_gitlab_merge_requests', scope={
            'connectionId': connection['connectionId'], 'expectedAccount': connection['account'],
            'project': {'id': '101', 'fullPath': project}, 'operationId': str(uuid4()),
        }, page=1)
    except RuntimeError as err:
        assert json.loads(str(err))['kind'] == 'gitlabConnectionExpired'
    else:
        raise AssertionError('The disconnected GitLab account authorized a second read')
    assert len(requests()) == start
    assert all(item['method'] == 'GET' and not item['destination'] and item['credentialMatched']
               for item in requests())
    assert checkout_footprint(fixtures, repository) == before
    report['gitlabMergeRequestReads'] = requests()
    report['scenarios'].append('native-gitlab-merge-request-reads-stay-bound-to-project-and-verified-account')
