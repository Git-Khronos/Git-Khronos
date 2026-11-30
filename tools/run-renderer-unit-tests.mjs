import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { globSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isCliEntry } from './cli-entry.mjs';

const keyPattern = /^renderer-unit-v1-[0-9a-f]{64}$/;
const testPattern = 'apps/desktop/src/app/*.spec.ts';
const inputPaths = [
  'apps/desktop/src', 'apps/desktop/project.json', 'apps/desktop/tsconfig.app.json',
  'apps/desktop/tsconfig.worker.json', 'libs', 'tools',
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.nvmrc',
  'nx.json', 'angular.json', 'vitest.config.mts', ':(glob)tsconfig*.json',
  ':(glob).env*', 'patches', '.github/workflows/ci.yml',
];

export function rendererUnitKey(root, runtime) {
  const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others',
    '--exclude-standard', '--', ...inputPaths], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean);
  if (!paths.includes('pnpm-lock.yaml') || !paths.includes('vitest.config.mts')) {
    throw new Error('Renderer test cache inputs are incomplete.');
  }
  const hash = createHash('sha256');
  hash.update(JSON.stringify([testPattern, runtime]));
  for (const name of [...new Set(paths)].sort()) {
    const path = join(root, name);
    if (!lstatSync(path).isFile()) throw new Error(`Unexpected renderer test input: ${name}`);
    const content = createHash('sha256').update(readFileSync(path)).digest('hex');
    hash.update(JSON.stringify([name, content]));
  }
  return `renderer-unit-v1-${hash.digest('hex')}`;
}

export function rendererUnitResult(directory, key, run, log = console.log) {
  const marker = directory && keyPattern.test(key ?? '') ? join(directory, `${key}.passed`) : null;
  const contents = `${key}\n`;
  if (marker) {
    try {
      const metadata = lstatSync(marker);
      if (metadata.isFile() && metadata.size === Buffer.byteLength(contents)
          && readFileSync(marker, 'utf8') === contents) {
        log(`Renderer unit tests: trusted input match (${key}); reusing the successful result.`);
        return 0;
      }
    } catch (error) {
      if (error.code !== 'ENOENT') log(`Could not read the renderer unit result cache: ${error.code ?? 'unknown error'}.`);
    }
    log(`Renderer unit tests: cache miss (${key}); running Vitest.`);
  }
  const status = run();
  if (status === 0 && marker) {
    try {
      mkdirSync(directory, { recursive: true });
      const temp = `${marker}.${process.pid}.tmp`;
      writeFileSync(temp, contents, { flag: 'wx' });
      renameSync(temp, marker);
    } catch (error) {
      log(`Could not save the renderer unit result cache: ${error.code ?? 'unknown error'}.`);
    }
  }
  return status;
}

if (isCliEntry(import.meta)) {
  if (process.argv[2] === '--key' && process.argv.length === 3) {
    console.log(rendererUnitKey(process.cwd(), [
      process.platform, process.arch, process.version,
      execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim(),
      process.env.ImageOS, process.env.ImageVersion,
    ]));
  } else {
    // Custom test arguments must always run; only the full default command
    // receives a trusted CI result.
    const args = process.argv.slice(2);
    const directory = args.length ? undefined : process.env.GK_RENDERER_UNIT_CACHE_DIR;
    process.exitCode = rendererUnitResult(directory, process.env.GK_RENDERER_UNIT_CACHE_KEY, () => {
      const specs = globSync(testPattern).sort();
      if (!specs.length) throw new Error('No renderer unit specs found.');
      const result = spawnSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
        ['exec', 'vitest', 'run', ...specs, ...args], { stdio: 'inherit', shell: process.platform === 'win32' });
      if (result.error) throw result.error;
      return result.status ?? 1;
    });
  }
}
