import ctypes as c
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, call, patch

from native_acceptance import Driver
from native_pointer import _X11Pointer, owned_left_press, owned_right_press
from native_window_close import _WindowAttributes, owned_application_pid


class OwnedPointerTests(unittest.TestCase):
    def setUp(self):
        self.server = SimpleNamespace(args=['Xvfb', '-displayfd', '1'], pid=123,
                                      poll=MagicMock(return_value=None))
        self.display = (':42', self.server)
        self.owner = MagicMock(return_value=789)

    def test_press_checks_display_and_window_then_releases_once(self):
        pointer = MagicMock()
        pointer.require_owned_window.return_value = 456
        with patch('native_pointer.os.getpgid', return_value=123), \
                patch('native_pointer._X11Pointer', return_value=pointer) as factory:
            with owned_right_press(self.display, self.owner, 200, 300) as delivery:
                self.assertEqual(delivery, {'pid': 789, 'windowId': 456, 'x': 200, 'y': 300})
                self.assertEqual(pointer.method_calls, [
                    call.move(200, 300), call.require_owned_window(200, 300, 789), call.button(True)])
        factory.assert_called_once_with(':42')
        self.assertEqual(self.owner.call_args_list, [call(), call()])
        self.assertEqual(pointer.method_calls, [
            call.move(200, 300), call.require_owned_window(200, 300, 789),
            call.button(True), call.button(False), call.close()])

    def test_accepts_owned_explicit_xvfb_display_fallback(self):
        server = SimpleNamespace(args=['Xvfb', ':93', '-noreset'], pid=123,
                                 poll=MagicMock(return_value=None))
        pointer = MagicMock()
        pointer.require_owned_window.return_value = 456
        with patch('native_pointer.os.getpgid', return_value=123), \
                patch('native_pointer._X11Pointer', return_value=pointer) as factory:
            with owned_right_press((':93', server), self.owner, 200, 300):
                pass
        factory.assert_called_once_with(':93')
        self.assertEqual(pointer.button.call_args_list, [call(True), call(False)])

    def test_left_button_requires_hover_validation_and_does_not_retry_press(self):
        for can_click in (True, False):
            with self.subTest(can_click=can_click):
                mock = MagicMock()
                pointer = mock.pointer
                pointer.require_owned_window.return_value = 456
                if not can_click:
                    mock.verify_target.side_effect = RuntimeError('wrong hover')
                with patch('native_pointer.os.getpgid', return_value=123), \
                        patch('native_pointer._X11Pointer', return_value=pointer):
                    if can_click:
                        with owned_left_press(self.display, self.owner, 2, 3,
                                              verify_target=mock.verify_target):
                            pass
                    else:
                        with self.assertRaisesRegex(RuntimeError, 'wrong hover'):
                            with owned_left_press(self.display, self.owner, 2, 3,
                                                  verify_target=mock.verify_target):
                                self.fail('Pointer was pressed on the wrong target')
                before_click = [call.pointer.move(2, 3),
                                call.pointer.require_owned_window(2, 3, 789), call.verify_target()]
                clicked = [call.pointer.require_owned_window(2, 3, 789),
                           call.pointer.button(True, 1), call.pointer.button(False, 1)]
                self.assertEqual(mock.mock_calls, before_click + (clicked if can_click else [])
                                 + [call.pointer.close()])

    def test_releases_after_wait_failure_or_uncertain_press(self):
        for fail_press in (False, True):
            with self.subTest(fail_press=fail_press):
                pointer = MagicMock()
                pointer.require_owned_window.return_value = 456
                if fail_press:
                    pointer.button.side_effect = [RuntimeError('uncertain press'), None]
                with patch('native_pointer.os.getpgid', return_value=123), \
                        patch('native_pointer._X11Pointer', return_value=pointer):
                    with self.assertRaises(RuntimeError):
                        with owned_right_press(self.display, self.owner, 200, 300):
                            raise RuntimeError('context event not observed')
                self.assertEqual(pointer.button.call_args_list, [call(True), call(False)])
                pointer.close.assert_called_once_with()

    def test_refuses_unowned_or_dead_displays_before_opening_x11(self):
        cases = [
            None,
            ('localhost:42', self.server),
            (':42', SimpleNamespace(args=['Xorg', '-displayfd'], pid=123, poll=MagicMock(return_value=None))),
            (':42', SimpleNamespace(args=['Xvfb', '-displayfd'], pid=1, poll=MagicMock(return_value=None))),
            (':42', SimpleNamespace(args=['Xvfb', '-displayfd'], pid=123, poll=MagicMock(return_value=1))),
            (':42', SimpleNamespace(args=['Xvfb', ':93'], pid=123, poll=MagicMock(return_value=None))),
        ]
        with patch('native_pointer.os.getpgid', return_value=123), \
                patch('native_pointer._X11Pointer') as factory:
            for display in cases:
                with self.subTest(display=display):
                    with self.assertRaises(RuntimeError):
                        with owned_right_press(display, self.owner, 1, 2):
                            self.fail('Unowned display accepted')
            self.owner.assert_not_called()
            factory.assert_not_called()
        with patch('native_pointer.os.getpgid', return_value=999), \
                patch('native_pointer._X11Pointer') as factory:
            with self.assertRaises(RuntimeError):
                with owned_right_press(self.display, self.owner, 1, 2):
                    self.fail('Unowned process group accepted')
            factory.assert_not_called()

    def test_refuses_changed_owner_before_press(self):
        self.owner.side_effect = [789, 790]
        pointer = MagicMock()
        pointer.require_owned_window.return_value = 456
        with patch('native_pointer.os.getpgid', return_value=123), \
                patch('native_pointer._X11Pointer', return_value=pointer):
            with self.assertRaisesRegex(RuntimeError, 'changed before pointer input'):
                with owned_right_press(self.display, self.owner, 1, 2):
                    self.fail('Changed owner accepted')
        pointer.button.assert_not_called()
        pointer.close.assert_called_once_with()

    def test_refuses_wrong_window_before_press(self):
        pointer = MagicMock()
        pointer.require_owned_window.side_effect = RuntimeError('not owned')
        with patch('native_pointer.os.getpgid', return_value=123), \
                patch('native_pointer._X11Pointer', return_value=pointer):
            with self.assertRaisesRegex(RuntimeError, 'not owned'):
                with owned_right_press(self.display, self.owner, 1, 2):
                    self.fail('Wrong window accepted')
        pointer.button.assert_not_called()
        pointer.close.assert_called_once_with()

    def test_refuses_display_that_exits_before_press(self):
        pointer = MagicMock()
        self.server.poll.side_effect = [None, 1]
        with patch('native_pointer.os.getpgid', return_value=123), \
                patch('native_pointer._X11Pointer', return_value=pointer):
            with self.assertRaisesRegex(RuntimeError, 'changed before pointer input'):
                with owned_right_press(self.display, self.owner, 1, 2):
                    self.fail('Stopped display accepted')
        pointer.button.assert_not_called()
        pointer.close.assert_called_once_with()


class PointerWindowBindingTests(unittest.TestCase):
    def pointer(self, owner=789, visible=True):
        pointer = object.__new__(_X11Pointer)
        pointer.display = 1
        pointer.x = MagicMock()
        pointer.position = MagicMock(return_value=(10, 20, 456))
        pointer.sync = MagicMock()
        pointer.x.XInternAtom.return_value = 55
        owner_value = (c.c_ulong * 1)(owner)

        def attributes(_display, _window, output):
            value = c.cast(output, c.POINTER(_WindowAttributes)).contents
            value.map_state = 2 if visible else 0
            value.window_class = 1
            value.width = 800
            value.height = 600
            return 1

        def window_property(*args):
            c.cast(args[7], c.POINTER(c.c_ulong))[0] = 6
            c.cast(args[8], c.POINTER(c.c_int))[0] = 32
            c.cast(args[9], c.POINTER(c.c_ulong))[0] = 1
            c.cast(args[10], c.POINTER(c.c_ulong))[0] = 0
            c.cast(args[11], c.POINTER(c.c_void_p))[0] = c.cast(owner_value, c.c_void_p)
            return 0

        pointer.x.XGetWindowAttributes.side_effect = attributes
        pointer.x.XGetWindowProperty.side_effect = window_property
        return pointer

    def test_requires_matching_pid_and_visible_regular_window(self):
        pointer = self.pointer()
        self.assertEqual(pointer.require_owned_window(10, 20, 789), 456)
        pointer.x.XFree.assert_called_once()
        for owner, visible in ((790, True), (789, False)):
            with self.subTest(owner=owner, visible=visible):
                pointer = self.pointer(owner, visible)
                with self.assertRaisesRegex(RuntimeError, 'not over the owned visible'):
                    pointer.require_owned_window(10, 20, 789)
                pointer.x.XFree.assert_called_once()

    def test_refuses_wrong_pointer_location_before_reading_window(self):
        for position in ((11, 20, 456), (10, 20, 0)):
            with self.subTest(position=position):
                pointer = self.pointer()
                pointer.position.return_value = position
                with self.assertRaisesRegex(RuntimeError, 'did not reach'):
                    pointer.require_owned_window(10, 20, 789)
                pointer.x.XGetWindowProperty.assert_not_called()


class DriverContextClickTests(unittest.TestCase):
    def setUp(self):
        self.element = {'element-6066-11e4-a52e-4f735466cecf': 'owned-element'}
        self.geometry = {'interactable': True, 'screenX': 2, 'screenY': 3,
                         'clientX': 8, 'clientY': 17, 'scale': 1}
        self.driver = Driver('http://127.0.0.1:1')
        self.driver.session = 'owned-session'
        self.driver.executable = Path('/owned/package/usr/bin/git-khronos')
        self.driver.wait = MagicMock(side_effect=[self.element, True, True])
        self.driver.request = MagicMock(return_value=self.geometry)
        self.driver.script = MagicMock()

    def test_headless_uses_owned_display_and_checks_both_trusted_events(self):
        self.driver.owned_display = (':42', object())
        delivery = {'pid': 789, 'windowId': 456, 'x': 10, 'y': 20}
        press = MagicMock()
        press.return_value.__enter__.return_value = delivery
        with patch('native_pointer.owned_right_press', press):
            self.driver.context_click('.owned-row')
        press.assert_called_once_with(self.driver.owned_display, self.driver.owned_session_application_pid, 10, 20)
        self.assertEqual(self.driver.native_pointer_deliveries, [{**delivery, "clientPixelRatio": 1}])
        self.assertIn('context', self.driver.wait.call_args_list[1].args[0])
        self.assertIn('release', self.driver.wait.call_args_list[2].args[0])
        self.assertEqual(self.driver.script.call_count, 2)

    def test_keyboard_activation_requires_focus_and_sends_one_enter(self):
        self.driver.key = MagicMock()
        self.driver.script.return_value = True
        self.driver.activate_visible_by_key('[role="menuitem"]', 'Copy file path')
        self.assertIn('Copy file path', self.driver.wait.call_args.args[0])
        self.driver.key.assert_called_once_with('\ue007')
        self.driver.request.assert_not_called()

    def test_keyboard_activation_does_not_send_enter_after_focus_refusal(self):
        self.driver.key = MagicMock()
        self.driver.script.return_value = False
        with self.assertRaisesRegex(RuntimeError, 'Could not focus the owned control'):
            self.driver.activate_visible_by_key('[role="menuitem"]')
        self.driver.key.assert_not_called()
        self.driver.request.assert_not_called()

    def test_zoom_scales_client_offset_but_not_private_screen_origin(self):
        self.driver.owned_display = (':42', object())
        self.geometry.update(screenX=187, screenY=125, clientX=1464.0, clientY=232.2, scale=1.3)
        press = MagicMock()
        with patch('native_pointer.owned_right_press', press):
            self.driver.context_click('.zoomed-file-row')
        press.assert_called_once_with(self.driver.owned_display, self.driver.owned_session_application_pid, 2090, 427)

    def test_private_session_distinguishes_two_live_processes_using_the_same_executable(self):
        with tempfile.TemporaryDirectory() as directory:
            # Multicall coreutils builds use argv[0] to choose the applet.
            executable = Path(directory).resolve() / 'sleep'
            shutil.copyfile(shutil.which('sleep'), executable)
            executable.chmod(0o700)
            self.driver.executable = executable
            address = 'unix:abstract=git-khronos-test-owned'
            self.driver.session_bus_address = address
            children = []
            try:
                for bus in (address, address + '-other'):
                    children.append(subprocess.Popen([executable, '20'],
                                                     env={'DBUS_SESSION_BUS_ADDRESS': bus}))
                self.assertTrue(all(child.poll() is None for child in children))
                with self.assertRaisesRegex(RuntimeError, 'exactly one process'):
                    owned_application_pid(executable)
                with patch.object(self.driver, 'single_instance_bus_call',
                                  return_value=f'method return\n uint32 {children[0].pid}') as reply:
                    self.assertEqual(self.driver.owned_session_application_pid(), children[0].pid)
                    reply.assert_called_once_with('GetConnectionUnixProcessID')
                with patch.object(self.driver, 'single_instance_bus_call',
                                  return_value=f'uint32 {children[1].pid}'):
                    with self.assertRaisesRegex(RuntimeError, 'not the reviewed application'):
                        self.driver.owned_session_application_pid()
                with patch.object(self.driver, 'single_instance_bus_call', return_value='uint32 1'):
                    with self.assertRaisesRegex(RuntimeError, 'did not identify'):
                        self.driver.owned_session_application_pid()
            finally:
                for child in children:
                    child.terminate()
                    child.wait(timeout=3)

    def test_visible_session_never_injects_into_inherited_display(self):
        with patch.dict(os.environ, {'DISPLAY': ':0'}), \
                patch('native_pointer.owned_right_press') as press:
            self.driver.context_click('.owned-row')
        press.assert_not_called()
        actions = self.driver.request.call_args_list[-1].args[2]['actions'][0]['actions']
        self.assertEqual([action['type'] for action in actions], ['pointerMove', 'pointerDown', 'pointerUp'])
        self.assertEqual([action.get('button') for action in actions[1:]], [2, 2])
        self.assertEqual(self.driver.native_pointer_deliveries, [])

    def test_unpainted_target_never_sends_input(self):
        self.driver.request.return_value = {'interactable': False}
        with patch('native_pointer.owned_right_press') as press:
            with self.assertRaisesRegex(RuntimeError, 'not interactable'):
                self.driver.context_click('.owned-row')
        press.assert_not_called()
        self.driver.script.assert_not_called()

    def test_failed_event_verification_removes_listeners_and_does_not_replay(self):
        self.driver.owned_display = (':42', object())
        self.driver.wait.side_effect = [self.element, TimeoutError('no trusted context event')]
        press = MagicMock()
        with patch('native_pointer.owned_right_press', press):
            with self.assertRaisesRegex(TimeoutError, 'no trusted context event'):
                self.driver.context_click('.owned-row')
        press.assert_called_once()
        press.return_value.__exit__.assert_called_once()
        self.assertEqual(self.driver.script.call_count, 2)
        self.assertEqual(self.driver.native_pointer_deliveries, [])


if __name__ == '__main__':
    unittest.main()
