# Wrapped diff resize and Page Down

Run `wrapped-diff-performance` against an extracted Debian archive on an idle
Linux host with WebKitGTK. It uses the native acceptance harness's private
display, D-Bus, settings and Git repository, not the installed app. For one
functional check:

```sh
python3 tools/native_acceptance.py --suite wrapped-diff-performance --headless \
  --package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256"
```

The fixture adds 1,600 numbered source lines (every fifth line is long) to a
tracked file. The scenario selects the first addition in the wrapped,
windowed inline diff, focuses the scroll region, resizes the native window
from 1440×900 to 1000×900 and sends one trusted Page Down. Neither scroll
offsets nor renderer state are injected. The visible selection count and focus
must survive both operations. Finally the real Stage action must put exactly
the selected line into the index, leaving HEAD and the working file unchanged.

`report.json` records `patchBytes` and two durations under
`wrappedDiffPerformance`:

| Metric | Starts | First qualifying animation frame callback |
| --- | --- | --- |
| `resizeToVerifiedFrameMs` | Trusted window `resize` event | The scroll region is narrower and the selected long row is taller. |
| `pageDownToVerifiedFrameMs` | Trusted `PageDown` keydown on the focused region | The offset advanced ≥75% of the previously observed region height and both sampled source line numbers advanced. |

Both callbacks hit-test the midpoint and 85%-height point of the scroll region
and match the actual visible rows' line numbers **and exact code text** to the
fixture. A mounted overscan row or scrolled blank spacer does not qualify. The
report includes the observed line numbers, geometry, offsets and mounted row
counts. Durations use the page's monotonic clock, exclude WebDriver transport
and fixture setup, and include the observation cost. They are **not paint
latencies** or times to final layout stability.

When the windowed source region itself has focus, unmodified Page Down and
Page Up move by seven eighths of the viewport, keeping some context visible.
The viewer mounts the destination rows before moving the scroll offset.
This replaces the WebView's intermediate animation, so a shorter time to
the verified destination does not imply faster initial key delivery. Keys
from child controls and modified shortcuts retain their existing handling.

For a comparison, use `tools/run-native-performance-comparison.py` with
`--suite wrapped-diff-performance`, both original package paths and reviewed
SHA-256 values, and a fresh `--output` directory. This interleaves samples
rather than timing all runs of one build first. Keep the patch fingerprint,
viewport, fixture policy and graphics environment matched; do not run builds
or other benchmarks concurrently. Report sample count and range alongside
medians. A single smoke run establishes correctness, not comparative speed.
