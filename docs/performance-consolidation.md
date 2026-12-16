# Desktop binary transport qualification — 2026-12-16

**2026-12-17 update:** The [bounded parse window](#bounded-parse-window)
passes the terminal delivery goal on a new package. The original measurements
and release decision below apply to the December 16 packages only.

**December 16 decision: the raster change meets the measured targets. Do not qualify the
terminal change or combined package for release.** Binary PTY delivery passed
byte-integrity checks but missed the 7 MiB/s throughput requirement. The
original indexed-channel candidate is not an acceptable fallback. Immediate
window reveal and bounded synchronous JSON remain the control behavior.

## Source and artifacts

These are extracted Linux amd64 Debian packages, not installed-app tests.
The two pre-existing archives were preserved and checked against their recorded
hashes. The rejected experimental candidate is not a fifth cohort.

| Cohort | Source | SHA-256 of Debian package |
|---|---|---|
| Baseline | previous verified package, control for `75b0d755` | `1016ba3f06dd9d5314688b917bb255ef6031b906767d64dce62c89a3c3b34bab` |
| Media | `54a68da1` | `736853244693caebd4fa545f59f5a48d904b7da80e97cdd412aa45f277ea0049` |
| Terminal | `a230616b` minus raster changes, retaining shared binary response type | `11167ecb0c74fc2c94257e8c50fea76ed3182058474357c2a418eccb328b36bc` |
| Combined | `a230616b` | `2ff8ae7acf81b31e4d2a141e74cc2dfe3d5d2bbc6c8ba06330b63d50200911d6` |
| Rejected candidate | uncommitted experiments on `75b0d755` | `73be8cf1084aa8fbae89f37a3e1216d72c04cbb642b7d0dbcaea7c2612f4c183` |

Terminal-only source patch SHA-256:
`a99469ff7a908f597ee62b288f15e63d48b5c9410a3e53fd488335797b94ca6e`.
The original package hash identifies the control; its source was not rebuilt
or independently attested. A later Clippy-only conditional simplification
(`a96d9753`) is not in the measured packages. The terminal variants include
the new packaging preflight; this is not a runtime optimization.

## Results

Each cell is **median [minimum–maximum]**, ten samples per variant. No p95
claims. One excluded warm-up per variant, then baseline → media → terminal →
combined followed by the reverse order, five cycles. Each sample opened a
fresh owned process on a private Xvfb display, 1632 × 918 CSS pixels, scale 1.
No compilation during measurement. These are local observations, not portable
threshold guarantees.

| Variant | Image ms | RSS growth MiB | Terminal MiB/s | Large JSON ms | Small JSON ms |
|---|---:|---:|---:|---:|---:|
| Baseline | 371.5 [338–413] | 121.2 [105.8–134.7] | 4.4 [3.1–4.8] | 261 [240–295] | 78.5 [75–96] |
| Media | 167 [156–182] | 73.8 [68.7–78.3] | 4.4 [2.5–4.7] | 246 [228–287] | 68.5 [62–77] |
| Terminal | 362 [336–482] | 119.1 [113.3–123.4] | 4.4 [3.8–5.0] | 252.5 [240–319] | 77 [75–92] |
| Combined | 160 [154–175] | 75.1 [69.6–79.7] | 4.1 [2.9–4.7] | 246 [235–268] | 68.5 [62–123] |

All 40 timed application trials completed. The local audit probe uses the
native acceptance driver with an owned two-revision fixture. Image time runs
from preview activation to a frame with both 1024² random RGB PNGs decoded.
Memory is the change in summed Linux process-tree VmRSS, **not** peak or
unique memory. JSON time ends at the first measurable code line for 4,000 or
15 records with 232-character values; it is not a measure of every interaction.
Frame observations are not physical screen paint.

Terminal throughput is one MiB divided by the time from submitting the fixture
command to its last observed data delivery. This includes process startup,
payload generation and a 20 ms pause splitting UTF-8. All 40 payloads matched
the expected digest; the child was reaped and the observed binary callback was
not retained. A separate slow-consumer test checks the raw webview boundary,
not xterm rendering. Reproduce on a terminal-enabled archive:

```bash
python3 tools/native_acceptance.py --suite terminal-batches --headless \
  --package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256"
```

The first combined pilot on `0396e9f0` incorrectly reported interruption at
normal PTY hangup. It was excluded, not silently retried as a timed sample.
The real-PTY regression reproduced a BrokenPipe before the fix. Both corrected
terminal variants passed the slow-reader check with two 1 MiB and two 10 MiB
bursts, wrong-owner rejection and ordered EOF. No claim is made that the
per-batch xterm acknowledgement is the sole throughput bottleneck. Measure
native queue residency, IPC transit and xterm parse time separately before
changing backpressure or accepting this transport.

## Faults and functional coverage

On the media and combined packages a separate local probe intercepted both
raster replies at the webview boundary, clicked Cancel and held the native
boolean acknowledgement. It timed click to the first animation frame with
the dismissal text. Ten trials per variant: media **9 ms [8–10]** and
combined **9.5 ms [8–15]**. Releasing all three replies did not resurrect an
image. These trials overlapped other functional checks, not the throughput
or startup measurements. They test late renderer delivery, not a deliberately
stalled Git subprocess. URL revocation is also covered by the browser tests.

| Source configuration | Chromium | WebKit | Rust media | Rust terminal |
|---|---:|---:|---:|---:|
| Control | 101 | 101 | 21 | 38 |
| Media | 104 | 104 | 22 | 38 |
| Terminal | 105 | 105 | 21 | 40 |
| Combined | 108 | 108 | 22 | 40 |

Counts are passing focused tests, not complete repository suites. Each
browser run skipped the opt-in renderer-only JSON timer; the package probe
measured JSON instead. The renderer suites used the corresponding transport
fixtures. The table predates the native-only hangup correction; the corrected
combined terminal filter passed **41** tests including the new real-PTY
regression. Strict Clippy passed for desktop and Git core libraries/tests.
The native harness unit suite passed 341 tests; nine packaging checks passed
with the [fail-fast changes](fail-fast-audit.md).

All 14 final package suite runs passed. Each variant completed file-media
(36 scenarios), LFS image preview (2), and terminal profile restart (22,
including live terminal coverage). Both terminal-enabled variants also
completed the dedicated batch scenario. The pre-fix failure described above
is retained separately.

## Cold process startup

Ten additional alternating trials per cohort, zero failures, using
`large-repo-performance --diagnose-startup --performance-cold-process --startup-only`
on a private display. This is a new process, **not** a flushed OS disk cache.
Times in ms, median [range]. The combined first-file median changed by
+6.9 ms at 20k and −5.6 ms at 100k. No consistent startup regression is
apparent; the ranges overlap and this is not an equivalence test.

| Cohort / commits | Window mapped | First graph frame | First file frame |
|---|---:|---:|---:|
| Control 20k | 127.3 [123.4–167.0] | 672.4 [656.3–801.3] | 807.4 [781.3–949.3] |
| Control 100k | 125.2 [122.7–166.7] | 669.8 [652.7–923.6] | 802.1 [778.7–1119.6] |
| Media 20k | 126.2 [121.8–130.2] | 665.3 [654.8–706.6] | 806.5 [784.8–840.6] |
| Media 100k | 127.1 [124.4–131.2] | 675.8 [651.3–731.1] | 813.3 [780.3–870.1] |
| Terminal 20k | 126.2 [123.3–146.6] | 681.5 [651.3–713.5] | 817.2 [789.7–839.5] |
| Terminal 100k | 127.7 [123.9–135.9] | 680.6 [653.7–721.8] | 823.9 [783.7–863.8] |
| Combined 20k | 127.6 [125.1–151.0] | 680.3 [656.2–731.3] | 814.3 [786.2–867.3] |
| Combined 100k | 126.7 [119.5–139.9] | 663.5 [648.4–771.2] | 796.5 [783.4–911.2] |

At 4.09 MiB/s the combined build delivers 58% of the terminal goal. The
audited one-MiB command took 244.5 ms median; the budget is 142.9 ms.
The terminal-only build reached 4.36 MiB/s against 4.42 for the control.
The next experiment should test a bounded number of outstanding xterm
writes while retaining one IPC read, a byte ceiling, and a final parse
barrier before exit. Do not remove backpressure to improve a timing score.

## Bounded parse window

On December 17, the new Linux amd64 package reached **9.76 MiB/s median**
on the audited one-MiB command. Nine of ten samples exceeded 7 MiB/s. The
budget is for delivery, **not** screen completion: including the xterm parse
barrier and the tab's ended state, the median was 194.5 ms (5.16 MiB/s).
The longer ten-MiB burst exceeded the target through parsed exit in every
sample. Neither DOM observation measures physical paint.

| Fixture and package | Delivery MiB/s | Delivery ms | Parsed exit ms |
|---|---:|---:|---:|
| 1 MiB, prior combined | 4.28 [3.29–4.78] | 234 [209–304] | 242.5 [211–310] |
| 1 MiB, parse window | 9.76 [6.29–10.75] | 102.5 [93–159] | 194.5 [172–264] |
| 10 MiB, prior combined | 10.00 [9.14–10.41] | 1000 [961–1094] | 1003 [970–1097] |
| 10 MiB, parse window | 14.74 [13.12–15.41] | 678.5 [649–762] | 682.5 [652–765] |

Each row is median [min–max], ten fresh processes with one excluded warm-up
per package and size. Alternating order AB/BA, same local audit probe and
private display as above, no concurrent builds or test suites. All 40 timed
runs matched the expected SHA-256 including the split π and final marker,
reaped the producer and released the observed callback. In the 1 MiB cohort,
image and large/small JSON medians were 158.5/234/67 ms on the prior package
and 158.5/235.5/65.5 ms with the window. This comparison does not repeat
the earlier cold startup matrix or establish a p95.

The control was the archived combined package above. The new package was
built from `8b1db215` plus the terminal panel and output window runtime patch
(SHA-256 `bb0873f55efaed26d7fd1c1323a730757386336352ac923dc04af9a0c7eef72c`).
Debian package SHA-256:
`a1b346f31333105e3f157d402a387b21509b6914db7d2325e6651cd5847a3932`.

The renderer keeps a single outstanding IPC read. It can submit multiple
writes while xterm parses, but reserves space for the next response and
stops at a hard limit of 1.25 MiB or 32 batches per session. Small arrivals
flush immediately; bulk bursts use a 24 ms timer and 32 KiB views. Only
the final ordered slice returns a batch's credit. The first, smaller window
measured 6.85 MiB/s; a shorter timer with 16 KiB slices measured 5.88 MiB/s
in a separate comparison. An intermediate package also exposed a native
detach race: cancellation of a pending read could mask a successful detach.
The close result now owns that error path.

The `terminal-batches` command above now also runs the mounted panel command
at both sizes. See `terminalMounted` for delivery, parsed exit and digest.
This is a single-run correctness and timing diagnostic, not the alternating
audit: it follows the slow-reader test rather than image and JSON previews.

Final checks: 467 renderer unit tests, 67 Chromium and 67 WebKit terminal
lifecycle/pin tests passed. The pinned package passed both terminal-batches
scenarios and all 22 terminal-profile-restart scenarios, including live
detach/reconnect. No Rust or IPC contract changed in this follow-up.
