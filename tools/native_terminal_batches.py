"""Packaged PTY byte integrity and throughput with both slow and mounted readers."""

import hashlib
import uuid
from pathlib import Path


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
    report["terminalMounted"] = [mounted_burst(driver, mib) for mib in (1, 10)]
    report["scenarios"].append("terminal-mounted-binary-throughput")
    return repo, repo_id


def mounted_burst(driver, mib):
    """Time the real panel through delivery and parsed exit, not physical paint."""
    records = mib * 16384
    # Keep the byte split across separate writes and include producer startup
    # and the deliberate delay in both timings. Hash outside the timed path.
    command = (
        "stty -echo; exec python3 -c 'import os,time;print(os.getpid(),flush=True);"
        'os.write(1,b"START!"+b"".join((str(i).zfill(6)+"x"*58).encode() '
        f'for i in range({records}))+bytes([207]));time.sleep(.02);'
        'os.write(1,bytes([128])+b"DONE!")' + "'\n"
    )
    driver.script("""
        // Observe incoming binary responses without changing the app's read
        // loop. No other terminal or binary transfer runs during this probe.
        const callbacks = window.__TAURI_INTERNALS__.callbacks;
        const probe = window.ptyProbe = {set: callbacks.set, chunks: [], length: 0};
        callbacks.set = function(id, handler) {
            return probe.set.call(this, id, function(body) {
                if (body instanceof ArrayBuffer && body.byteLength > 1) {
                    probe.last = performance.now();
                    probe.chunks.push(new Uint8Array(body, 1));
                    probe.length += body.byteLength - 1;
                    probe.lastCallback = id;
                }
                return handler.apply(this, arguments);
            });
        };
        probe.observer = new MutationObserver(() => {
            if (document.querySelector('.terminal-tab.ended')) {
                probe.ended = performance.now();
                probe.observer.disconnect();
            }
        });
        probe.observer.observe(document.querySelector('gk-app'),
            {subtree: true, attributes: true, attributeFilter: ['class']});
    """)
    try:
        driver.click('[title="Open repository terminal (Alt+T or Ctrl+`)"]')
        driver.wait("return !!document.querySelector('gk-terminal-panel .xterm-screen') && ptyProbe.length", 5)
        session = driver.script("return document.querySelector('.terminal-host.active').dataset.terminalId")
        driver.script("ptyProbe.start = performance.now()")
        driver.invoke("write_terminal", sessionId=session, data=list(command.encode()))
        driver.wait("return ptyProbe.ended", 15)
        driver.script(r"""
            if (window.__TAURI_INTERNALS__.callbacks.has(ptyProbe.lastCallback))
                throw Error('Retained terminal callback');
            const p = ptyProbe, bytes = new Uint8Array(p.length);
            let offset = 0;
            for (const data of p.chunks) {
                bytes.set(data, offset);
                offset += data.length;
            }
            const prefix = new TextDecoder("latin1").decode(bytes.subarray(0, 65536));
            const match = /(\d+)\s*START!/.exec(prefix);
            if (!match) throw Error('Missing terminal payload marker');
            const start = match.index + match[0].length;
            crypto.subtle.digest('SHA-256', bytes.subarray(start)).then(hash => {
                p.result = {pid: match[1], deliveryMs: p.last - p.start, parsedExitMs: p.ended - p.start,
                    sha256: Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')};
            });
        """)
        result = driver.wait("return ptyProbe.result")
        expected = hashlib.sha256()
        for index in range(records):
            expected.update(f"{index:06d}{'x' * 58}".encode())
        expected.update('πDONE!'.encode())
        if result['sha256'] != expected.hexdigest() or Path('/proc', result['pid']).exists():
            raise AssertionError(result)
        if not 0 < result['deliveryMs'] <= result['parsedExitMs']:
            raise AssertionError(result)
        result.update(mib=mib, deliveryMiBps=mib * 1000 / result['deliveryMs'])
        driver.click('gk-terminal-panel .terminal-tab-close')
        driver.wait("return !document.querySelector('gk-terminal-panel')")
        return result
    finally:
        driver.script("""
            window.__TAURI_INTERNALS__.callbacks.set = ptyProbe.set;
            ptyProbe.observer.disconnect();
            ptyProbe.chunks.length = 0;
            delete window.ptyProbe;
        """)
