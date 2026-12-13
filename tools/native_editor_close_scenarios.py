"""Actual owned Linux window-close requests and disk/index oracles."""
import json
import sys
import time
from pathlib import Path
from native_acceptance import open_ui, private_pointer_point
from native_pointer import owned_left_press
from native_window_close import process_running, request_owned_window_close


def click_owned_close_decision(driver, text, pid):
    # The release can destroy the WebDriver session. Verify the trusted press
    # while the window still exists, then release exactly once through Xvfb.
    geometry = driver.wait("""const buttons = [...document.querySelectorAll(
        'gk-working-file-editor [aria-label="Review unsaved draft"] button')].filter(button =>
          button.textContent.trim() === """ + json.dumps(text) + """ && !button.matches(':disabled')
          && !button.closest('[inert]') && button.getClientRects().length);
        if (buttons.length !== 1) return null;
        const target = buttons[0], rect = target.getBoundingClientRect();
        const clientX = rect.left + rect.width / 2, clientY = rect.top + rect.height / 2;
        if (!target.contains(document.elementFromPoint(clientX, clientY))) return null;
        return {target, clientX, clientY, scale: devicePixelRatio, screenX, screenY};""")
    target = geometry.pop('target')

    def owner():
        actual = driver.owned_session_application_pid()
        if actual != pid:
            raise RuntimeError('The editor window owner changed before the decision')
        return actual

    def verify():
        driver.script("""const [button, point, text] = arguments;
            if (!button.isConnected || button.matches(':disabled') || button.closest('[inert]')
                || button.textContent.trim() !== text || point.scale !== devicePixelRatio
                || point.screenX !== screenX || point.screenY !== screenY
                || !button.contains(document.elementFromPoint(point.clientX, point.clientY)))
              throw Error('Editor decision moved before native click');
            window.__ownedClosePress = false;
            document.addEventListener('mousedown', event => {
              window.__ownedClosePress = event.isTrusted && event.button === 0 && button.contains(event.target);
            }, {capture: true, once: true});""", target, geometry, text)

    with owned_left_press(driver.owned_display, owner, *private_pointer_point(geometry),
                          verify_target=verify) as delivery:
        driver.wait("return window.__ownedClosePress === true", 3)
    return {**delivery, 'action': text, 'trustedPress': True}


def approve_editor_window_close(driver, text, pid, report):
    if driver.owned_display:
        delivery = click_owned_close_decision(driver, text, pid)
        report.setdefault('editorWindowClosePresses', []).append(delivery)
        return
    # Observe one visible enabled control, then dispatch exactly one real click.
    element = driver.wait("return (() => {const buttons=[...document.querySelectorAll('gk-working-file-editor button')]"
                          + ".filter(button=>button.textContent.trim()===" + json.dumps(text)
                          + " && !button.matches(':disabled') && button.getClientRects().length);return buttons.length===1 ? buttons[0] : null;})()")
    identifier = element['element-6066-11e4-a52e-4f735466cecf']
    try:
        driver.request('POST', driver.path('element/' + identifier + '/click'), {})
    except RuntimeError as error:
        try: detail = json.loads(str(error))
        except (ValueError, TypeError): raise error
        value = detail.get('value', {}) if isinstance(detail, dict) else {}
        if not isinstance(value, dict) or value.get('error') != 'unknown error' or value.get('message') != 'Session terminated without a reply':
            raise
        deadline = time.monotonic() + 10
        while process_running(pid) and time.monotonic() < deadline: time.sleep(.02)
        if process_running(pid):
            raise RuntimeError('The approved close lost its reply but the owned application is still running') from error
        report.setdefault('editorWindowCloseTerminatedReplies', []).append({
            'pid': pid, 'action': text, 'ownedProcessExited': True, 'clickReplayed': False})


def editor_window_close(driver, fixtures, original_repository, report):
    repository = fixtures.repository('editor-window-close-owned', commits=2)
    path = 'close guarded [owned].txt'; file = repository / path
    file.write_bytes(b'committed baseline\n')
    fixtures.git(repository, 'add', '--', path)
    fixtures.git(repository, 'commit', '-qm', 'Owned close-guard baseline')
    file.write_bytes(b'working before close\n')
    index = (repository / '.git/index').read_bytes()
    config = (repository / '.git/config').read_bytes()
    refs = fixtures.git(repository, 'show-ref')
    executable = driver.executable

    def button(text):
        driver.click_scrolled_text('gk-working-file-editor button', text, wait_for_ready=True)

    def edit():
        open_ui(driver, repository)
        driver.click('.wip-nav')
        selector = '[aria-label=' + json.dumps('View changes in ' + path) + ']'
        driver.context_click(selector)
        driver.click_scrolled_text('gk-file-action-menu [role=menuitem]', 'Preview file content', wait_for_ready=True)
        driver.click_scrolled_text('gk-file-content-dialog button', 'Edit working copy', wait_for_ready=True)
        driver.wait("return !!document.querySelector('#working-editor-text') && !document.querySelector('#working-editor-text').readOnly")

    def text(value):
        driver.script("const input=document.querySelector('#working-editor-text');if(!input || input.readOnly) throw Error('Owned close editor unavailable');input.value=arguments[0];input.dispatchEvent(new Event('input',{bubbles:true}));", value)

    def request():
        delivery = request_owned_window_close(fixtures.env['DISPLAY'], driver.owned_session_application_pid)
        report.setdefault('editorWindowCloseDeliveries', []).append(delivery)
        driver.wait("return document.querySelector('[aria-label=\"Review unsaved draft\"]')?.textContent.includes('closing the window')")
        assert process_running(delivery['pid']), 'The window closed before the draft decision'
        return delivery['pid']

    def unchanged_metadata():
        assert (repository / '.git/index').read_bytes() == index
        assert (repository / '.git/config').read_bytes() == config
        assert fixtures.git(repository, 'show-ref') == refs

    def relaunch_after_close(pid):
        end = time.monotonic() + 10
        while process_running(pid) and time.monotonic() < end: time.sleep(.02)
        assert not process_running(pid), 'Approved window close did not stop the owned application'
        driver.close()
        driver.start(executable)
        driver.wait("return !!document.querySelector('.commit-row')", 60)
        replacement = driver.owned_session_application_pid()
        assert replacement != pid
        report.setdefault('editorWindowCloseRestarts', []).append({'oldPid': pid, 'newPid': replacement})

    try:
        edit(); text('saved before window close\n')
        pid = request()
        button('Keep editing')
        assert driver.script("return document.querySelector('#working-editor-text').value") == 'saved before window close\n'
        assert file.read_bytes() == b'working before close\n'
        unchanged_metadata()
        assert driver.owned_session_application_pid() == pid
        driver.screenshot(Path(report['artifactsDirectory']) / 'editor-window-close-kept-draft.png')
        report['scenarios'].append('native-ui-editor-icccm-window-close-keeps-dirty-draft-and-original-disk-index')

        pid = request()
        approve_editor_window_close(driver, 'Save draft', pid, report)
        relaunch_after_close(pid)
        assert file.read_bytes() == b'saved before window close\n'
        unchanged_metadata()
        report['scenarios'].append('native-ui-editor-icccm-save-before-window-close-writes-disk-without-staging-and-relaunches')

        edit(); text('explicitly discarded window draft\n')
        pid = request()
        approve_editor_window_close(driver, 'Discard draft', pid, report)
        relaunch_after_close(pid)
        assert file.read_bytes() == b'saved before window close\n'
        unchanged_metadata()
        report['scenarios'].append('native-ui-editor-icccm-discard-before-window-close-preserves-saved-disk-index-and-relaunches')
    finally:
        failing = sys.exc_info()[0] is not None
        if failing:
            try:
                directory = Path(report['artifactsDirectory'])
                driver.screenshot(directory / 'editor-window-close-failure.png')
                (directory / 'editor-window-close-failure.json').write_text(json.dumps(driver.script("return {editor:document.querySelector('gk-working-file-editor')?.innerText,preview:document.querySelector('gk-file-content-dialog')?.innerText}"), indent=2))
            except Exception as error:
                report.setdefault('windowCloseCaptureErrors', []).append(str(error))
        try:
            open_ui(driver, original_repository)
        except Exception as error:
            if not failing: raise
            report.setdefault('windowCloseCleanupErrors', []).append(str(error))
