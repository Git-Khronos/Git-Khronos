#!/usr/bin/env python3
"""Opt-in read-only GTK comparison; never launches the application or uses the desktop display."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from statistics import median
from subprocess import TimeoutExpired
from tempfile import TemporaryDirectory
from time import monotonic_ns

from native_acceptance import Fixtures, start_abstract_xvfb
from native_diff_line_selection_scenarios import large_plain_diff_fixture
from native_folder_picker import _PickerKeyboard
from native_pointer import require_owned_xvfb
from native_worktree_scenarios import checkout_footprint


def now_ms():
    return monotonic_ns() / 1_000_000


def sample(gtk, gdk, glib, owned_display, read_patch, expected):
    title = "Owned Git Khronos GTK diff surface"
    window = gtk.Window(title=title, default_width=1080, default_height=720)
    layout = gtk.Box(orientation=gtk.Orientation.VERTICAL)
    window.add(layout)
    button = gtk.Button(label="Open diff")
    layout.pack_start(button, False, False, 0)
    scroll = gtk.ScrolledWindow()
    layout.pack_start(scroll, True, True, 0)
    view = gtk.TextView(editable=False, monospace=True, wrap_mode=gtk.WrapMode.NONE)
    scroll.add(view)
    state = {}
    display, server = require_owned_xvfb(owned_display, "GTK diff probe")
    keyboard = _PickerKeyboard(display)

    def click():
        require_owned_xvfb(owned_display, "GTK diff probe")
        target = keyboard.picker(title, os.getpid())
        if not target or server.poll() is not None:
            raise RuntimeError("The owned GTK diff window did not map")
        x, y = button.translate_coordinates(window, button.get_allocated_width() // 2,
                                            button.get_allocated_height() // 2)
        _, left, top = window.get_window().get_origin()
        keyboard.move(left + x, top + y)
        keyboard.require_owned_window(left + x, top + y, os.getpid())
        keyboard.focus_picker(target)
        if not keyboard.xtest.XTestFakeButtonEvent(keyboard.display, 1, 1, 0):
            raise RuntimeError("Could not click the owned GTK diff button")
        if not keyboard.xtest.XTestFakeButtonEvent(keyboard.display, 1, 0, 0):
            raise RuntimeError("Could not release the owned GTK diff button")
        keyboard.sync()
        return False

    def mount(_button):
        state["click"] = now_ms()
        text = read_patch()
        buffer = view.get_buffer()
        buffer.set_text(text)
        removed = buffer.create_tag("removed", background="#3a202b", foreground="#e8c2cc")
        added = buffer.create_tag("added", background="#16332c", foreground="#bfe5d7")
        start, end = buffer.get_bounds()
        buffer.apply_tag(removed, buffer.get_iter_at_line(4), buffer.get_iter_at_line(3004))
        buffer.apply_tag(added, buffer.get_iter_at_line(3004), end)
        buffer.place_cursor(start)
        view.grab_focus()
        state["bufferReadyMs"] = now_ms() - state["click"]
        view.queue_draw()

    def press():
        require_owned_xvfb(owned_display, "GTK diff probe")
        target = keyboard.picker(title, os.getpid())
        if not target:
            raise RuntimeError("The owned GTK diff window disappeared")
        keyboard.key(target, "Page_Down")
        return False

    def key_pressed(_view, event):
        if not event.send_event and event.keyval == gdk.KEY_Page_Down:
            state.setdefault("keydown", now_ms())
        return False

    def moved(adjustment):
        if "keydown" in state and adjustment.get_value() > 1:
            state.setdefault("firstPageDownScrollMs", now_ms() - state["keydown"])
            state["scrollOffsetPx"] = adjustment.get_value()

    def after_paint(_clock):
        if "click" not in state:
            if "inputScheduled" not in state:
                state["inputScheduled"] = True
                glib.idle_add(click)
        elif "openAfterPaintMs" not in state:
            state["openAfterPaintMs"] = now_ms() - state["click"]
            glib.timeout_add(20, press)
        elif "firstPageDownScrollMs" in state:
            state["firstPageDownAfterPaintMs"] = now_ms() - state["keydown"]
            gtk.main_quit()

    def timeout():
        state["timedOut"] = True
        gtk.main_quit()
        return False

    try:
        button.connect("clicked", mount)
        view.connect("key-press-event", key_pressed)
        scroll.get_vadjustment().connect("value-changed", moved)
        window.show_all()
        window.get_frame_clock().connect("after-paint", after_paint)
        timer = glib.timeout_add_seconds(5, timeout)
        gtk.main()
        if state.get("timedOut") or "firstPageDownAfterPaintMs" not in state:
            raise RuntimeError(f"The GTK click/Page Down probe did not complete: {state}")
        glib.source_remove(timer)
        buffer = view.get_buffer()
        if buffer.get_text(*buffer.get_bounds(), False) != expected:
            raise ValueError("The native buffer did not preserve the exact Git patch")
        return {key: value for key, value in state.items() if key.endswith(("Ms", "Px"))}
    finally:
        window.destroy()
        keyboard.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", type=int, default=10)
    parser.add_argument("--output", required=True, type=Path, help="new evidence directory")
    args = parser.parse_args()
    if not 1 <= args.samples <= 30:
        parser.error("--samples must be between 1 and 30")
    args.output.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory(prefix="gk-native-diff-probe-") as tmp, (args.output / "xvfb.log").open("w") as log:
        fixtures = Fixtures(tmp)
        repository, path, _, _ = large_plain_diff_fixture(fixtures, 3_000)
        before = checkout_footprint(fixtures, repository)
        def read():
            return fixtures.git(repository, "diff", "--", path.name) + "\n"

        expected = read()
        if len(expected.encode()) != 252_127:
            raise ValueError("The probe must use the same 6,000-line Git patch as packaged acceptance")

        children = []
        try:
            size = "1920x1080x24"
            number, server, authority = start_abstract_xvfb(fixtures, children, log, Path("/tmp/.X11-unix"), size)
            os.environ.update(DISPLAY=f":{number}", XAUTHORITY=authority, GDK_BACKEND="x11")
            import gi
            gi.require_version("Gtk", "3.0")
            gi.require_version("Gdk", "3.0")
            from gi.repository import Gdk, GLib, Gtk
            samples = [sample(Gtk, Gdk, GLib, (f":{number}", server), read, expected) for _ in range(args.samples)]
        finally:
            for child in children:
                if child.poll() is None:
                    child.terminate()
                    try:
                        child.wait(timeout=2)
                    except TimeoutExpired:
                        child.kill()
                        child.wait()
        if checkout_footprint(fixtures, repository) != before:
            raise ValueError("The native read-only probe changed its checkout")
        report = {
            "surface": "standalone Gtk.TextView; no packaged shell, line actions or IPC",
            "patchBytes": len(expected.encode()),
            "patchSha256": hashlib.sha256(expected.encode()).hexdigest(),
            "display": "private Xvfb " + size,
            "samples": samples,
            "medians": {key: median(sample[key] for sample in samples) for key in samples[0]},
        }
        (args.output / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
