import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, open, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { runOwnedCommand } from '../owned-command.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const args = process.argv.slice(2);
const smoke = args.length === 1 && args[0] === '--smoke';
if (!smoke && !(args.length === 2 && args[0] === '--pairs' && /^[1-9]\d?$/.test(args[1]))) {
  throw new Error('Usage: node tools/dev-browser-benchmark/run.mjs --smoke | --pairs 1..99');
}
const pairs = smoke ? 1 : Number(args[1]);
const runId = randomUUID();
const evidence = join(root, 'test-results/dev-browser-benchmark', runId);
const scratch = join(evidence, 'scratch');
const main = 'apps/desktop/src/main.ts';
const abort = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => abort.abort(new Error(signal)));
const ms = start => Math.round(performance.now() - start);
const report = {
  runId, kind: smoke ? 'functional-smoke' : 'qualification', pairs,
  startedAt: new Date().toISOString(), node: process.version,
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  setup: {}, samples: [], status: 'running',
};
const save = () => writeFile(join(evidence, 'samples.json'), JSON.stringify(report, null, 2) + '\n');
const workspace = mode => join(scratch, mode);

async function freePort() {
  const server = createServer();
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const { port } = server.address();
  await new Promise((ok, fail) => server.close(e => e ? fail(e) : ok()));
  return port;
}

async function makeFixture() {
  const fresh = workspace('fresh');
  for (const path of ['package.json', 'angular.json', 'tsconfig.base.json', 'apps/desktop/src',
    'apps/desktop/tsconfig.app.json', 'apps/desktop/tsconfig.worker.json',
    'apps/desktop/src-tauri/icons/icon.svg', 'libs/contracts/src']) {
    // Dereference inputs so even a locally symlinked main.ts cannot write through.
    await cp(join(root, path), join(fresh, path), { recursive: true, dereference: true });
  }
  // The optional public asset directory does not exist in every checkout.
  const assets = 'apps/desktop/public';
  try { await cp(join(root, assets), join(fresh, assets), { recursive: true, dereference: true }); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  await cp(fresh, workspace('watch'), { recursive: true });
  for (const mode of ['fresh', 'watch']) {
    await symlink(join(root, 'node_modules'), join(workspace(mode), 'node_modules'), 'dir');
  }
  return readFile(join(fresh, main), 'utf8');
}

async function command(mode, label, argv, env, signal) {
  const log = await open(join(evidence, `${label}.log`), 'wx');
  try {
    const result = await runOwnedCommand(process.execPath, argv, {
      signal, cwd: workspace(mode), gracefulSignal: 'SIGINT', graceMs: 10_000,
      env: { ...process.env, TMPDIR: join(scratch, 'tmp'), NG_CLI_ANALYTICS: 'false', ...env },
      stdio: ['ignore', log.fd, log.fd],
    });
    if (result.code !== 0) throw new Error(`${label} exited ${result.code ?? result.signal}; see ${label}.log`);
  } finally { await log.close(); }
}

async function waitServed(port, marker, signal) {
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  while (true) {
    timeout.throwIfAborted();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/main.js`, { signal: timeout, redirect: 'error' });
      if (res.ok && (await res.text()).includes(marker)) return;
    } catch (e) { if (!(e instanceof TypeError)) throw e; }
    await delay(100, undefined, { signal: timeout });
  }
}

const stopWatch = new AbortController();
let watch;
await mkdir(join(scratch, 'tmp'), { recursive: true });
console.log(`Evidence: ${evidence}`);
try {
  const setup = performance.now();
  const original = await makeFixture();
  const edit = (mode, marker) => writeFile(join(workspace(mode), main),
    `${original}\ndocument.documentElement.setAttribute('data-feedback-source', '${marker}');\n`);
  report.setup.copyMs = ms(setup);
  const start = performance.now();
  const watchPort = await freePort();
  const initial = `${runId}-setup`;
  await edit('watch', initial);
  const watchSignal = AbortSignal.any([abort.signal, stopWatch.signal]);
  watch = command('watch', 'watch-server', ['node_modules/@angular/cli/bin/ng.js', 'serve', 'desktop',
    '--watch=true', '--no-hmr', '--live-reload=false', '--host', '127.0.0.1', '--port', String(watchPort)],
  {}, watchSignal).then(() => { throw new Error('Watch server exited early'); });
  watch.catch(e => { if (!watchSignal.aborted) abort.abort(e); });
  await waitServed(watchPort, initial, abort.signal);
  report.setup.watchReadyMs = ms(start);
  for (let pair = 1; pair <= pairs; pair++) {
    for (const mode of pair % 2 ? ['fresh', 'watch'] : ['watch', 'fresh']) {
      abort.signal.throwIfAborted();
      const marker = `${runId}-${pair}-${mode}`;
      const port = mode === 'watch' ? watchPort : await freePort();
      const sample = { pair, mode, marker, port, status: 'running' };
      report.samples.push(sample);
      const begin = performance.now();
      await edit(mode, marker);
      const edited = performance.now();
      if (mode === 'watch') await waitServed(port, marker, abort.signal);
      const rerun = performance.now();
      await command(mode, `pair-${pair}-${mode}`, ['node_modules/@playwright/test/cli.js', 'test',
        '--config', join(here, 'playwright.config.cjs')], {
        BENCH_MODE: mode, BENCH_WORKSPACE: workspace(mode), BENCH_PORT: String(port),
        BENCH_MARKER: marker, BENCH_OUTPUT: join(scratch, 'outputs', mode),
      }, AbortSignal.any([abort.signal, AbortSignal.timeout(180_000)]));
      Object.assign(sample, { editMs: Math.round(edited - begin),
        servedWaitMs: mode === 'watch' ? Math.round(rerun - edited) : null,
        playwrightMs: ms(rerun), feedbackMs: ms(begin), status: 'passed' });
      await save();
    }
  }
  let freshMs = 0, watchMs = report.setup.watchReadyMs;
  report.cumulativeFeedback = Array.from({ length: pairs }, (_, i) => {
    const samples = report.samples.filter(sample => sample.pair === i + 1);
    freshMs += samples.find(sample => sample.mode === 'fresh').feedbackMs;
    watchMs += samples.find(sample => sample.mode === 'watch').feedbackMs;
    return { edits: i + 1, freshMs, watchIncludingStartupMs: watchMs, savingMs: freshMs - watchMs };
  });
  report.status = 'passed';
} catch (e) {
  report.status = 'failed';
  report.error = String(abort.signal.reason ?? e);
  throw e;
} finally {
  stopWatch.abort();
  try { await watch; } catch (e) {
    if (e !== stopWatch.signal.reason && e !== abort.signal.reason) throw e;
  } finally {
    await save();
    await rm(scratch, { recursive: true, force: true });
  }
}
