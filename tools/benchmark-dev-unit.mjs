import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

process.chdir(join(import.meta.dirname, '..'));
const allowlist = Object.fromEntries(Object.entries({
  'branch-order': 1,
  'graph-scroll-markers': 3,
  'natural-name-order': 1,
  'remote-order': 4,
  'virtual-list': 5,
}).map(([name, count]) => [`apps/desktop/src/app/${name}.spec.ts`, count]));

const settings = {
  pool: 'forks', maxWorkers: 1, fileParallelism: false, cache: false,
  fsModuleCache: false, retry: 0, expect: { requireAssertions: true },
};

async function sample(mode, seed) {
  const { startVitest } = await import('vitest/node');
  const modules = [];
  const order = [];
  const reporter = {
    onTestCaseReady(test) { order.push([test.module.relativeModuleId, test.fullName]); },
    onTestModuleEnd(module) {
      modules.push({
        file: module.relativeModuleId, state: module.state(), workerId: module.diagnostic().workerId,
        tests: Array.from(module.children.allTests(), test => ({
          name: test.fullName, state: test.result().state,
          errors: test.result().errors?.map(error => error.message),
        })),
      });
    },
    onTestRunEnd(_, errors, reason) {
      writeFileSync(3, JSON.stringify({ modules, order, reason, errors: errors.map(e => e.message) }));
    },
  };
  const ctx = await startVitest([], {
    ...settings, config: 'vitest.config.mts', run: true, watch: false,
    include: Object.keys(allowlist), isolate: mode === 'isolate',
    sequence: { shuffle: true, seed }, reporters: [reporter],
  });
  await ctx.close();
}

function verify({ status, report }) {
  assert.equal(status, 0, 'Vitest failed');
  assert.equal(report.reason, 'passed');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.modules.map(m => m.file).sort(), Object.keys(allowlist).sort());
  const names = [];
  for (const m of report.modules) {
    assert.equal(m.state, 'passed', m.file);
    assert.ok(Number.isInteger(m.workerId) && m.workerId > 0, m.file);
    assert.equal(m.tests.length, allowlist[m.file], m.file);
    for (const test of m.tests) {
      assert.equal(test.state, 'passed', test.name);
      names.push(JSON.stringify([m.file, test.name]));
    }
  }
  assert.equal(new Set(names).size, names.length, 'Duplicate test names');
  assert.deepEqual(report.order.map(t => JSON.stringify(t)).sort(), names.sort());
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function benchmark() {
  const { values } = parseArgs({ options: {
    pairs: { type: 'string', default: '6' }, seed: { type: 'string', default: '1729' },
  } });
  const pairs = Number(values.pairs);
  const baseSeed = Number(values.seed);
  assert.ok(Number.isSafeInteger(pairs) && pairs >= 2 && pairs % 2 === 0, '--pairs must be positive and even');
  assert.ok(Number.isSafeInteger(baseSeed) && baseSeed >= 1 && baseSeed + pairs <= 2 ** 31,
    '--seed range must fit in positive signed 32-bit integers');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const directory = 'test-results/dev-unit-benchmark';
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${randomUUID()}.json`);
  const evidence = {
    schemaVersion: 1, verified: false, startedAt: new Date().toISOString(),
    commit: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain')),
    node: process.version, vitest: JSON.parse(readFileSync(new URL('../node_modules/vitest/package.json', import.meta.url))).version,
    platform: [platform(), release(), arch()], allowlist, settings, pairs, baseSeed, samples: [],
  };
  console.log(`Evidence: ${path}`);
  try {
    const savings = [];
    for (let pair = 0; pair < pairs; pair++) {
      const seed = baseSeed + pair;
      const modes = pair % 2 ? ['reuse', 'isolate'] : ['isolate', 'reuse'];
      const durations = {};
      let previousOrder;
      for (const mode of modes) {
        const start = performance.now();
        const result = spawnSync(process.execPath, [import.meta.filename, '--sample', mode, String(seed)], {
          encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
          env: { ...process.env, NODE_DISABLE_COMPILE_CACHE: '1' },
        });
        const ms = performance.now() - start;
        const run = { pair: pair + 1, seed, mode, ms, status: result.status, signal: result.signal };
        evidence.samples.push(run);
        if (result.error) throw result.error;
        if (result.status !== 0) run.log = `${result.stdout}\n${result.stderr}`;
        run.report = JSON.parse(result.output[3] || 'null');
        verify(run);
        const workers = new Set(run.report.modules.map(m => m.workerId));
        assert.equal(workers.size, mode === 'reuse' ? 1 : Object.keys(allowlist).length, `${mode} worker count`);
        if (previousOrder) assert.deepEqual(run.report.order, previousOrder, 'Paired execution order differs');
        previousOrder = run.report.order;
        durations[mode] = ms;
        console.log(`pair=${pair + 1} seed=${seed} ${mode}=${ms.toFixed(1)}ms workers=${workers.size}`);
      }
      savings.push(durations.isolate - durations.reuse);
    }
    evidence.medianPairedSavingMs = median(savings);
    evidence.verified = true;
    console.log(`Median paired saving: ${evidence.medianPairedSavingMs.toFixed(1)}ms`);
  } catch (error) {
    evidence.error = error.message;
    throw error;
  } finally {
    writeFileSync(path, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  }
}

if (process.argv[2] === '--sample') {
  await sample(process.argv[3], Number(process.argv[4]));
} else {
  benchmark();
}
