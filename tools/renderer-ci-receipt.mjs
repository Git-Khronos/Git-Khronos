import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { isCliEntry } from './cli-entry.mjs';

const keyPattern = /^renderer-ci-v1-[0-9a-f]{64}$/;
const positiveInt = /^[1-9]\d*$/;

export function rendererCiKey(tree, runtime, shard, total, workers) {
  if (!/^[0-9a-f]{40,64}$/.test(tree) || runtime.some(value => !value)
      || !positiveInt.test(shard) || !positiveInt.test(total) || Number(shard) > Number(total)
      || !['1', '2', '4'].includes(workers)) {
    throw new Error('Renderer receipt identity is incomplete.');
  }
  const hash = createHash('sha256').update(JSON.stringify([tree, runtime, shard, total, workers]));
  return `renderer-ci-v1-${hash.digest('hex')}`;
}

export function completeRendererSuite(progress, expected) {
  const outcomes = progress?.latestOutcomes;
  return Number.isSafeInteger(expected) && expected > 0
    && progress?.version === 1 && progress.playwrightStatus === 'passed'
    && progress.totalTests === expected && progress.testsReported === expected
    && progress.attemptsReported === expected && progress.activeAttempts === 0
    && outcomes?.passed === expected
    && ['failed', 'timedOut', 'skipped', 'interrupted'].every(name => outcomes[name] === 0);
}

export function isRendererReceipt(receipt, key, expected, planDigest) {
  return keyPattern.test(key ?? '') && receipt?.version === 1 && receipt.key === key
    && Number.isSafeInteger(expected) && expected > 0 && receipt.passed === expected
    && /^[0-9a-f]{64}$/.test(planDigest) && receipt.plan === planDigest
    && typeof receipt.run === 'string' && positiveInt.test(receipt.run)
    && typeof receipt.attempt === 'string' && positiveInt.test(receipt.attempt);
}

function command(program, args) {
  return execFileSync(program, args, { encoding: 'utf8' }).trim();
}

function run(args, env) {
  const [mode, file, planPath] = args;
  if (mode === 'key' && args.length === 1) {
    // The full Git tree is conservative: browser tests can read files outside
    // their own directory (for example the app config and media fixtures).
    if (command('git', ['status', '--porcelain', '--untracked-files=all'])) {
      throw new Error('Renderer receipt requires an unchanged checkout.');
    }
    const packages = command('dpkg-query', ['-W', '-f=${binary:Package}\t${Version}\n']).split('\n').sort();
    console.log(rendererCiKey(command('git', ['rev-parse', 'HEAD^{tree}']),
      [process.platform, process.arch, process.version, command('pnpm', ['--version']),
        env.ImageOS, env.ImageVersion, JSON.stringify(packages)],
      env.SHARD, env.SHARD_TOTAL, env.WORKERS));
    return 0;
  }
  if (!['restore', 'save'].includes(mode) || args.length !== 3) {
    throw new Error('Expected key, restore RECEIPT PLAN, or save RECEIPT PLAN.');
  }
  const plan = readFileSync(planPath, 'utf8');
  const expected = plan.trimEnd().split('\n').filter(line => /^  \[chromium\] › /.test(line)).length;
  const planDigest = createHash('sha256').update(plan).digest('hex');
  const key = env.GK_RENDERER_CI_KEY;
  if (mode === 'restore') {
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 1024) return 1;
    const receipt = JSON.parse(readFileSync(file, 'utf8'));
    if (!isRendererReceipt(receipt, key, expected, planDigest)) return 1;
    console.log(`Reusing ${expected} exact renderer results from run ${receipt.run}, attempt ${receipt.attempt}.`);
    return 0;
  }
  const progress = JSON.parse(readFileSync(env.GIT_KHRONOS_RENDERER_PROGRESS_FILE, 'utf8'));
  const receipt = {
    version: 1, key, plan: planDigest, passed: expected,
    run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
  };
  if (!completeRendererSuite(progress, expected) || !isRendererReceipt(receipt, key, expected, planDigest)) return 1;
  writeFileSync(file, JSON.stringify(receipt) + '\n', { flag: 'wx', mode: 0o600 });
  return 0;
}

if (isCliEntry(import.meta)) {
  try {
    process.exitCode = run(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`Renderer receipt unavailable: ${error.code ?? error.message}`);
    process.exitCode = 1;
  }
}
