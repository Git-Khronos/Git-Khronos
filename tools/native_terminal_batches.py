"""Packaged PTY byte integrity at the webview boundary, independent of xterm."""

import hashlib
import uuid


def terminal_batches(driver, fixtures, report):
    from native_acceptance import open_ui

    repo = fixtures.repository("terminal-batches", commits=2)
    repo_id = open_ui(driver, repo)
    results = report["terminalBatches"] = []
    for mib in (1, 10, 1, 10):
        owner = str(uuid.uuid4())
        session = driver.invoke("open_terminal", repoId=repo_id, rows=24, cols=80,
                                binary=True, requestId=owner)["id"]
        try:
            try:
                driver.invoke("read_terminal_output", sessionId=session, requestId="wrong-owner")
            except RuntimeError as error:
                if "transferUnavailable" not in str(error):
                    raise
            else:
                raise AssertionError("Another open consumed the session")
            # Switch to raw mode before emitting all 256 octets. Keep the
            # delimiter out of the echoed command and outside the payload.
            command = ("stty raw -echo && exec python3 -c 'import sys; "
                       f"sys.stdout.buffer.write(bytes([64])*8+bytes(range(256))*{4096 * mib})'\n")
            driver.invoke("write_terminal", sessionId=session, data=list(command.encode()))
            driver.script("""
              const [sessionId, requestId, size] = arguments;
              window.batchResult = null;
              (async () => {
                const output = new Uint8Array(size + 65536);
                let offset = 0, batches = 0, largest = 0;
                for (;;) {
                  const body = await window.__TAURI_INTERNALS__.invoke(
                    'read_terminal_output', {sessionId, requestId});
                  const bytes = new Uint8Array(body);
                  if (!(body instanceof ArrayBuffer) || ![0,1,2].includes(bytes[0])
                      || bytes.length > 262145) throw Error('Invalid batch: ' + Object.prototype.toString.call(body) + ', ' + bytes.length + ' bytes, status ' + bytes[0]);
                  output.set(bytes.subarray(1), offset);
                  offset += bytes.length - 1;
                  largest = Math.max(largest, bytes.length - 1);
                  batches++;
                  if (bytes[0] === 2) break;
                  // Deliberately let the writer outrun the reader.
                  await new Promise(resolve => setTimeout(resolve, 12));
                }
                const start = offset - size;
                if (start < 8 || !output.subarray(start - 8, start).every(b => b === 64))
                  throw Error('Unexpected payload length');
                const digest = await crypto.subtle.digest('SHA-256', output.subarray(start, offset));
                window.batchResult = {batches, largest, size,
                  sha256: Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')};
              })().catch(error => { window.batchResult = {error: String(error)}; });
            """, session, owner, mib * 1048576)
            result = driver.wait("return window.batchResult")
            results.append(result)
            if result.get("sha256") != hashlib.sha256(bytes(range(256)) * (4096 * mib)).hexdigest():
                raise AssertionError(result)
        finally:
            driver.invoke("close_terminal", sessionId=session)
    report["scenarios"].append("terminal-bounded-binary-slow-consumer")
    return repo, repo_id
