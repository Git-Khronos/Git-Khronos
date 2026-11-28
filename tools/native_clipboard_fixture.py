"""Verify exact text via a real paste on an owned WebDriver display."""

import json


def assert_private_clipboard(driver, expected, anchor):
    # Real input and paste in the private WebDriver display, including newlines.
    driver.script("""
      const probe = document.createElement('textarea');
      probe.id = 'owned-report-paste';
      probe.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483647';
      // Check the paste payload, not WebKit's textarea newline normalization.
      probe.addEventListener('paste', event => {
        probe.ownedPastedText = event.clipboardData.getData('text/plain');
        event.preventDefault();
      }, { once: true });
      document.querySelector(arguments[0]).append(probe);
      probe.focus();
    """, anchor)
    try:
        driver.key('v', modifiers=('\ue009',))
        try:
            driver.wait("return document.querySelector('#owned-report-paste')?.ownedPastedText === "
                        + json.dumps(expected), 5)
        except TimeoutError:
            actual = driver.script("return document.querySelector('#owned-report-paste').ownedPastedText")
            raise AssertionError(f"Exact clipboard paste mismatch: {actual!r}") from None
    finally:
        driver.script("document.querySelector('#owned-report-paste')?.remove()")
