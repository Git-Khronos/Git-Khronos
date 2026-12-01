---
name: git-khronos-native-acceptance
description: Verify Git Khronos behavior in an actual packaged desktop app, including WebKitGTK input, startup, workspace restore, and package updates. Use for exact Debian artifact checks and for regressions that Chromium preview tests cannot exercise.
---

# Native acceptance

1. Read the relevant scenario in [Linux acceptance](../../../docs/linux-acceptance.md)
   and, for lifecycle changes, the corresponding invariant in
   [state machines](../../../docs/state-machines.md).
2. Prefer the narrowest existing native suite. Check its supported runtime and
   options with `python3 tools/native_acceptance.py --help`. For an exact artifact,
   supply both its archive path and the SHA-256 from the build receipt:

   ```bash
   python3 tools/native_acceptance.py --suite smoke --headless \
     --package "$PACKAGE" --expect-package-sha256 "$PACKAGE_SHA256"
   ```

3. Use the harness's owned Git fixtures, private D-Bus, and private display by
   default. Do not change the user's installed app for an extracted-package
   check. Use `--installed` only when intentionally qualifying an exact archive
   already installed in a disposable environment. Before changing packaging
   inputs, check that no build or install is active in the shared checkout.
4. To investigate a keyboard or pointer regression, exercise the visible
   control with a trusted input. An injected JavaScript click or a matching DOM
   selector alone is not proof of native input delivery.
5. Keep the receipt and failure logs with the package checksum and source
   commit. Report what actually ran: the headless harness cannot prove WSLg
   host placement, and a Chromium preview is not WebKitGTK acceptance.

## Performance qualification

Use the [interleaved package comparison](../../../docs/linux-acceptance.md)
and `tools/run-native-performance-comparison.py` for two reviewed archive hashes.
Use the same host, fixtures, viewport, rendering settings and cold/warm policy;
don't benchmark while a package build or another benchmark is using the host.
For a tab switch, measure the destination signal, not any already visible graph.

Use the report's range and sample count alongside its median. Two samples per
artifact are useful for diagnosis, not a p95 or a release claim. A DOM mark or
frame callback is not measured paint. Keep the exact archives, receipts and
logs, not a copy of the build caches.
