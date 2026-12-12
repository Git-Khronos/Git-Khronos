"""Owned image fixtures through actual packaged IPC and native WebKit controls."""
import base64
import json
import shlex
import socket
import subprocess
from pathlib import Path
import uuid

from native_acceptance import open_ui


def file_media_comparisons(driver, fixtures, original_repository, report):
    source = Path(__file__).resolve().parents[1] / 'crates/git-core/tests/fixtures/media'
    repository = fixtures.repository('selected-file-media', commits=2)
    formats = [
        ('png', 'tiles.png', 'image/png', 3, 2),
        ('jpeg', 'rotated.jpg', 'image/jpeg', 2, 3),
        ('gif', 'tiles.gif', 'image/gif', 3, 2),
        ('webp', 'tiles.webp', 'image/webp', 3, 2),
        ('bmp', 'tiles.bmp', 'image/bmp', 3, 2),
        ('ico', 'tiles.ico', 'image/x-icon', 16, 16),
    ]
    before_bytes, after_bytes = {}, {}
    for name, file, _, _, _ in formats:
        path = 'image-' + name
        before_bytes[path] = (source / ('tiles.jpg' if name == 'png' else 'tiles.png')).read_bytes()
        after_bytes[path] = (source / file).read_bytes()
        (repository / path).write_bytes(before_bytes[path])
    base_svg = b'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="blue"/></svg>'
    (repository / 'svg-image').write_bytes(base_svg)
    fixtures.git(repository, 'add', '--all')
    fixtures.git(repository, 'commit', '-qm', 'Owned before-image fixtures')
    base = fixtures.git(repository, 'rev-parse', 'HEAD')
    for path, data in after_bytes.items():
        (repository / path).write_bytes(data)
    dirty = dict(after_bytes)
    dirty['pointer-image'] = ('version https://git-lfs.github.com/spec/v1\noid sha256:'
                              + 'ab' * 32 + '\nsize 18446744073709551615\n').encode()
    dirty['svg-image'] = (b'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10">'
                          b'<rect width="20" height="10" fill="red"/></svg>')
    # A local control proves the listener can observe a connection. Leave
    # later connections queued through the entire native comparison.
    listener = socket.create_server(('127.0.0.1', 0))
    listener.settimeout(2)
    with socket.create_connection(listener.getsockname(), timeout=2):
        listener.accept()[0].close()
    listener.setblocking(False)
    url = f'http://127.0.0.1:{listener.getsockname()[1]}/shape.png'
    rejected = {
        'linked.svg': f'<image href="{url}"/>',
        'scripted.svg': '<script>window.__ownedSvgScriptRan = true</script>',
        'oversized.svg': '<rect width="1" height="1"/>',
    }
    for path, body in rejected.items():
        width = 16385 if path == 'oversized.svg' else 20
        dirty[path] = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="10">'
                       f'{body}</svg>').encode()
    dirty['binary-image'] = b'owned\0binary'
    dirty['malformed-image'] = (source / 'tiles.png').read_bytes()[:24]
    for path, data in dirty.items():
        (repository / path).write_bytes(data)
    index = (repository / '.git/index').read_bytes()
    config = (repository / '.git/config').read_bytes()
    refs = fixtures.git(repository, 'show-ref')

    def call(path, context=None, repository_id=None):
        return driver.invoke('inspect_file_media', repoId=repository_id or repo_id,
                             operationId=str(uuid.uuid4()), request=dict(
                                 context=context or dict(kind='workingTree', staged=False),
                                 path=path, previousPath=None))

    def click_file(selector):
        # The new SVG cases can place the last row outside the virtual window.
        driver.wait("return !!document.querySelector('#unstaged-files-list .file-row')")
        if not driver.script('return !!document.querySelector(arguments[0])', selector):
            driver.script("document.querySelector('#unstaged-files-list').focus()")
            driver.key('\ue010')  # End
        driver.wait('return !!document.querySelector(' + json.dumps(selector) + ')')
        driver.script("""
          const candidates = [...document.querySelectorAll(arguments[0])]
            .filter(element => element.getClientRects().length && getComputedStyle(element).visibility === 'visible');
          if (candidates.length !== 1) throw Error('Expected one visible owned media row');
          // A partially clipped row counts as near enough for scrollIntoView,
          // even when the group header covers its click target.
          candidates[0].scrollIntoView({block: 'center', inline: 'nearest', behavior: 'auto'});
        """, selector)
        driver.click_visible(selector)

    def open_content():
        # Row clicks load the diff asynchronously. Element lookup is immediate;
        # wait for the actual enabled control, without replaying the row click.
        driver.wait("""return [...document.querySelectorAll('.diff-insight-toggle button')]
          .some(button => button.textContent.trim() === 'Content' && !button.disabled
            && button.getClientRects().length > 0)""")
        driver.click_text('.diff-insight-toggle button', 'Content')

    def payload(side):
        assert side['state'] == 'raster', side
        return base64.b64decode(side['dataUrl'].split(',', 1)[1], validate=True)

    def wait_pressed(text):
        driver.wait('return [...document.querySelectorAll(\'gk-file-media button[aria-pressed="true"]\')].some('
                    'button => button.textContent.trim() === ' + json.dumps(text) + ')')

    try:
        repo_id = driver.invoke('open_repository', path=str(repository))['id']
        for name, _, mime, _, _ in formats:
            path = 'image-' + name
            pair = call(path)
            assert payload(pair['before']) == before_bytes[path]
            assert payload(pair['after']) == after_bytes[path]
            assert pair['after']['raster']['mime'] == mime
            assert pair['after']['size'] == str(len(after_bytes[path]))
            immutable = call(path, dict(kind='commit', oid=base))
            assert payload(immutable['after']) == before_bytes[path]
            against_working = call(path, dict(kind='revisionWorktree', baseOid=base))
            assert payload(against_working['before']) == before_bytes[path]
            assert payload(against_working['after']) == after_bytes[path]
        report['scenarios'].append('native-media-six-formats-exact-commit-index-working-and-revision-working-bytes')

        pointer = call('pointer-image')['after']
        assert pointer['state'] == 'lfsPointer' and pointer['dataUrl'] is None
        assert pointer['lfs']['sha256'] == 'ab' * 32
        assert pointer['lfs']['size'] == '18446744073709551615'
        assert pointer['lfs']['availability']['cache'] == 'missing'
        svg_after = call('svg-image')['after']
        assert svg_after['state'] == 'svg'
        assert base64.b64decode(svg_after['dataUrl'].split(',', 1)[1], validate=True) == dirty['svg-image']
        assert base64.b64decode(call('svg-image', dict(kind='commit', oid=base))['after']['dataUrl'].split(',', 1)[1], validate=True) == base_svg
        assert base64.b64decode(call('svg-image', dict(kind='revisionWorktree', baseOid=base))['after']['dataUrl'].split(',', 1)[1], validate=True) == dirty['svg-image']
        assert base64.b64decode(call('svg-image', dict(kind='workingTree', staged=True))['after']['dataUrl'].split(',', 1)[1], validate=True) == base_svg
        assert call('binary-image')['after']['state'] == 'binary'
        for bad_id, bad_path in [('expired-owned-media-session', 'image-png'), (repo_id, '../outside')]:
            try:
                call(bad_path, repository_id=bad_id)
                raise AssertionError('Invalid media selection reached file presentation')
            except RuntimeError as error:
                assert ('unknownRepository' if bad_id != repo_id else 'fileContentRefused') in str(error), error
        report['scenarios'].append('native-media-lfs-large-size-svg-binary-and-session-path-boundaries')

        open_ui(driver, repository)
        driver.click('.wip-nav')
        for name, _, mime, width, height in formats:
            path = 'image-' + name
            selector = '[aria-label=' + json.dumps('View changes in ' + path) + ']'
            click_file(selector)
            open_content()
            driver.wait('''return (() => {
              const article = document.querySelector('gk-file-media article[aria-label="After content"]');
              const image = article?.querySelector('img');
              return image?.complete && image.naturalWidth === ''' + str(width) + ''' && image.naturalHeight === ''' + str(height) + ''';
            })()''')
            assert driver.script("return document.querySelector('gk-file-media').textContent.includes(arguments[0])", mime)
            assert not driver.script("return !!document.querySelector('gk-file-media [role=alert]')")
            driver.click_text('gk-file-media button', 'Actual size')
            wait_pressed('Actual size')
            driver.click_text('gk-file-media button', 'After only')
            wait_pressed('After only')
            driver.wait("""return document.querySelectorAll('gk-file-media article').length === 1
              && !!document.querySelector('gk-file-media article[aria-label="After content"]')""")
            driver.screenshot(Path(report['artifactsDirectory']) / ('media-native-' + name + '.png'))
            driver.click('[aria-label="Close diff"]')
            driver.wait("return !document.querySelector('[aria-label=\"Diff viewer\"]')")
            report['scenarios'].append('native-ui-media-' + name + '-decode-fit-actual-size-and-single-side')

        selector = '[aria-label="View changes in svg-image"]'
        click_file(selector)
        open_content()
        driver.wait("""return (() => {
          const image = document.querySelector('gk-file-media article[aria-label="After content"] img');
          return image?.complete && image.naturalWidth === 20 && image.naturalHeight === 10;
        })()""")
        assert driver.script("return window.__ownedSvgScriptRan === undefined")
        driver.click('[aria-label="Close diff"]')
        report['scenarios'].append('native-ui-svg-renders-as-non-interactive-image')

        for path in rejected:
            side = call(path)['after']
            assert side['state'] == 'text' and side['dataUrl'] is None, side
            assert 'SVG preview unavailable' in side['message']
            click_file(f'[aria-label="View changes in {path}"]')
            open_content()
            driver.wait("""return document.querySelector('gk-file-media article[aria-label="After content"]')
              ?.textContent.includes('SVG preview unavailable')""")
            assert driver.script("""return !document.querySelector('gk-file-media article img, gk-file-media article svg')
                && window.__ownedSvgScriptRan === undefined""")
            driver.click('[aria-label="Close diff"]')
            driver.wait("return !document.querySelector('[aria-label=\"Diff viewer\"]')")
        selector = '[aria-label="View changes in malformed-image"]'
        click_file(selector)
        open_content()
        driver.wait("return document.querySelector('gk-file-media')?.textContent.includes('Image decoding failed')")
        assert driver.script("return document.querySelectorAll('gk-file-media img').length") == 0
        driver.screenshot(Path(report['artifactsDirectory']) / 'media-native-decode-failure.png')
        driver.click('[aria-label="Close diff"]')
        report['scenarios'].append('native-ui-media-valid-header-truncated-body-reports-actual-webkit-decode-failure')

        assert (repository / '.git/index').read_bytes() == index
        assert (repository / '.git/config').read_bytes() == config
        assert fixtures.git(repository, 'show-ref') == refs
        assert fixtures.git(repository, 'rev-parse', 'HEAD') == base
        for path, data in dirty.items():
            assert (repository / path).read_bytes() == data
        try:
            listener.accept()[0].close()
        except BlockingIOError:
            pass
        else:
            raise AssertionError('SVG comparison contacted the owned resource listener')
        report['scenarios'].append('native-static-svg-fallback-without-resource-load-or-file-change')
        direct_file_content(driver, fixtures, source, report)
    except Exception:
        try:
            destination = Path(report['artifactsDirectory'])
            driver.screenshot(destination / 'media-native-failure.png')
            state = driver.script("""return {
              text: document.body.innerText.slice(0, 30000),
              rows: [...document.querySelectorAll('.file-name-button')].map(element => ({
                label: element.getAttribute('aria-label'), title: element.title,
                rect: element.getBoundingClientRect().toJSON(),
                parent: {scrollTop: element.parentElement.parentElement.scrollTop,
                  height: element.parentElement.parentElement.clientHeight}
              }))
            }""")
            (destination / 'media-native-failure.json').write_text(json.dumps(state, indent=2))
        except Exception as capture_error:
            (Path(report['artifactsDirectory']) / 'media-capture-error.txt').write_text(str(capture_error))
        raise
    finally:
        listener.close()
        open_ui(driver, original_repository)


def direct_file_content(driver, fixtures, source, report):
    """Normal menu actions, real IPC and a non-vacuous local fetch sentinel."""
    repository = fixtures.repository('direct-content', commits=2)
    path = 'direct-owned-image'
    before = b'owned unavailable base\0direct content fixture'
    after = (source / 'tiles.png').read_bytes()
    (repository / path).write_bytes(before)
    fixtures.git(repository, 'add', '--', path)
    fixtures.git(repository, 'commit', '-qm', 'Owned direct content base')
    blob = fixtures.git(repository, 'rev-parse', 'HEAD:' + path)
    (repository / path).write_bytes(after)

    def preview(selector):
        driver.context_click(selector)
        driver.click_scrolled_text('gk-file-action-menu [role=menuitem]', 'Preview file content', wait_for_ready=True)
        driver.wait("return !!document.querySelector('gk-file-content-dialog [role=dialog]')")

    def decoded():
        driver.wait("""return (() => {
          const image = document.querySelector('gk-file-content-dialog article[aria-label="After content"] img');
          return image?.complete && image.naturalWidth === 3 && image.naturalHeight === 2;
        })()""")

    open_ui(driver, repository)
    driver.click('.wip-nav')
    selector = '[aria-label="View changes in ' + path + '"]'
    preview(selector)
    decoded()
    assert not driver.script("return !!document.querySelector('.diff-workspace')")
    driver.key('\ue00c')
    driver.wait("return !document.querySelector('gk-file-content-dialog')")
    report['scenarios'].append('native-ui-direct-unstaged-content-real-webkit-decode-and-escape')

    # Stage only through the owned Git fixture; the app's menu must choose HEAD/index.
    fixtures.git(repository, 'add', '--', path)
    open_ui(driver, repository)
    driver.click('.wip-nav')
    preview('[aria-label="View staged changes in ' + path + '"]')
    decoded()
    assert driver.script("return document.querySelector('gk-file-content-dialog').textContent.includes('HEAD → index')")
    driver.click('[aria-label="Close file content"]')
    report['scenarios'].append('native-ui-direct-staged-content-selects-head-and-index')
    fixtures.git(repository, 'reset', '-q', 'HEAD', '--', path)
    open_ui(driver, repository)
    driver.click('.wip-nav')
    driver.wait('return !!document.querySelector(' + json.dumps(selector) + ')')

    loose = repository / '.git/objects' / blob[:2] / blob[2:]
    saved = loose.read_bytes()
    remote = fixtures.root / 'direct-owned-promisor.git'
    fixtures.git(repository, 'init', '--bare', str(remote))
    marker = fixtures.root / 'direct-unexpected-lazy-fetch'
    helper = fixtures.root / 'direct-owned-upload-pack'
    helper.write_text('#!/bin/sh\nprintf owned > ' + shlex.quote(str(marker)) + '\nexit 1\n')
    helper.chmod(0o700)
    for key, value in [('extensions.partialClone', 'owned'), ('remote.owned.promisor', 'true'),
                       ('remote.owned.url', str(remote)), ('remote.owned.uploadpack', str(helper)),
                       ('protocol.file.allow', 'always')]:
        fixtures.git(repository, 'config', key, value)
    index = (repository / '.git/index').read_bytes()
    config = (repository / '.git/config').read_bytes()
    refs = fixtures.git(repository, 'show-ref')
    loose.unlink()
    try:
        preview(selector)
        decoded()
        driver.wait("return document.querySelector('gk-file-content-dialog article[aria-label=\"Before content\"]')?.textContent.toLowerCase().includes('unavailable')")
        assert not marker.exists(), 'Direct preview started an implicit fetch'
        assert not loose.exists(), 'Direct preview materialized the missing blob'
        assert (repository / '.git/index').read_bytes() == index
        assert (repository / '.git/config').read_bytes() == config
        assert fixtures.git(repository, 'show-ref') == refs
        assert (repository / path).read_bytes() == after
        driver.screenshot(Path(report['artifactsDirectory']) / 'direct-content-missing-base.png')
        driver.click('[aria-label="Close file content"]')
        control_env = dict(fixtures.env)
        control_env.pop('GIT_NO_LAZY_FETCH', None)
        control = subprocess.run(['git', '-C', str(repository), 'cat-file', '-t', blob],
                                 env=control_env, capture_output=True, timeout=30)
        assert control.returncode != 0 and marker.read_bytes() == b'owned', 'Fetch sentinel was not effective'
        report['scenarios'].append('native-ui-direct-missing-promised-base-keeps-working-image-without-fetch-or-write')
    finally:
        loose.write_bytes(saved)
