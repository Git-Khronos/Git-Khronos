"""Verify packaged parent-relative inspection against independent stock Git."""

from native_mainline_replay_scenarios import FILES, seed
from native_worktree_scenarios import checkout_footprint


def merge_parent_inspection(driver, fixtures, report):
    from native_acceptance import open_ui

    repo, merge, parents = seed(fixtures)
    tree = fixtures.git(repo, 'rev-parse', parents[0] + '^{tree}')
    empty = fixtures.git(repo, 'commit-tree', tree, '-p', parents[0], '-p', parents[1],
                         '-m', 'Owned ancestry-only merge')
    fixtures.git(repo, 'update-ref', 'refs/heads/owned-ancestry-only', empty)
    fixtures.git(repo, 'config', 'log.diffMerges', 'separate')
    repo_id = open_ui(driver, repo)
    before = checkout_footprint(fixtures, repo, FILES)
    selector = '#merge-parent-baseline'
    inspector = 'gk-revision-inspector'
    file_button = f'{inspector} [aria-label="Open diff for {FILES[0]}"]'
    evidence = report['mergeParentInspection'] = {}

    def inspect(oid):
        row = f'.commit-row[data-commit-oid="{oid}"] .commit-main'
        driver.click_visible(row)
        options = driver.wait(f"""const select = document.querySelector({selector!r});
          return select?.options.length === 2 && [...select.options].map(option => [option.value, option.title]);""")
        assert options == [[parent, parent] for parent in parents]
        driver.wait(f"""const label = document.querySelector({selector!r})?.selectedOptions[0];
          return label?.value === {parents[0]!r} && label.textContent.includes('first parent');""")

    def get_files(oid, parent, explicit):
        expected_stats = fixtures.git(repo, 'diff', '--numstat', '-M', parent, oid, '--')
        expected_files = fixtures.git(repo, 'diff', '--name-status', '-M', parent, oid, '--')
        request = {'repoId': repo_id, 'oid': oid}
        if explicit:
            request['parentOid'] = parent
        result = driver.invoke('inspect_commit', **request)
        assert not result['filesTruncated']
        actual_files = {file['path']: (file['status'], file['additions'], file['deletions']) for file in result['files']}
        assert expected_files == '\n'.join(f'{row[0]}\t{name}' for name, row in actual_files.items())
        assert expected_stats == '\n'.join(f'{row[1]}\t{row[2]}\t{name}' for name, row in actual_files.items())
        return result

    def choose_second():
        driver.script(f'document.querySelector({selector!r}).focus()')
        driver.key('\ue015')  # ArrowDown
        driver.key('\ue007')  # Accept selected native option
        driver.wait(f'return document.querySelector({selector!r})?.value === {parents[1]!r}')

    def assert_visible_inventory(result):
        files = result['files']
        driver.wait(f"""return document.querySelector({inspector!r} + ' .file-section-toggle')
          ?.textContent.trim() === 'Changed Files ({len(files)})';""")
        for file in files:
            label = f'Open diff for {file["path"]}'
            driver.wait(f"""const row = [...document.querySelectorAll({inspector!r} + ' .commit-file')]
              .find(button => button.getAttribute('aria-label') === {label!r});
              return row?.querySelector('.file-line-stats span')?.textContent === '+{file["additions"]}'
                && row?.querySelector('.file-line-stats i')?.textContent === '−{file["deletions"]}';""")

    def patch(oid, parent, explicit):
        expected = fixtures.git(repo, '--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv',
                                '--no-color', '-M', '--unified=3', parent, oid, '--', FILES[0])
        request = {'repoId': repo_id, 'oid': oid, 'path': FILES[0], 'previousPath': None}
        if explicit:
            request['parentOid'] = parent
        actual = driver.invoke('inspect_commit_file', **request)
        assert actual['patch'].strip() == expected and not actual['truncated']
        return expected

    inspect(merge)
    first = get_files(merge, parents[0], False)
    assert_visible_inventory(first)
    first_patch = patch(merge, parents[0], False)
    driver.activate_visible_by_key(file_button)
    driver.wait("""return document.querySelector('.diff-primary-view')?.textContent.includes('left parent')""")
    choose_second()
    driver.wait("""const text = document.querySelector('.diff-primary-view')?.textContent;
      return text?.includes('right parent') && !text.includes('left parent')""")
    second = get_files(merge, parents[1], True)
    assert_visible_inventory(second)
    second_patch = patch(merge, parents[1], True)
    assert first_patch != second_patch
    evidence['merge'] = {'parents': parents, 'first': first, 'second': second,
                         'firstPatch': first_patch, 'secondPatch': second_patch}
    report['scenarios'].append('native-merge-inspection-keeps-files-counts-and-open-patch-on-the-same-parent')

    # The open diff occupies the graph workspace. Return to the graph
    # through its real close control before selecting the next commit.
    driver.activate_visible_by_key('.diff-close')
    inspect(empty)
    first = get_files(empty, parents[0], False)
    assert_visible_inventory(first)
    assert not first['files']
    driver.wait(f"""return document.querySelector({inspector!r})?.textContent
      .includes('This merge has no file changes relative to the selected parent.')""")
    choose_second()
    driver.wait(f'return document.querySelector({file_button!r})?.getClientRects().length > 0')
    second = get_files(empty, parents[1], True)
    assert_visible_inventory(second)
    assert len(second['files']) == 1
    driver.activate_visible_by_key(file_button)
    driver.wait("""const text = document.querySelector('.diff-primary-view')?.textContent;
      return text?.includes('right parent') && text.includes('left parent')""")
    evidence['emptyFirstParent'] = {'oid': empty, 'second': second, 'secondPatch': patch(empty, parents[1], True)}
    assert checkout_footprint(fixtures, repo, FILES) == before
    report['scenarios'].append('native-merge-inspection-distinguishes-a-complete-empty-parent-diff-from-a-different-parent')
    return repo, repo_id
