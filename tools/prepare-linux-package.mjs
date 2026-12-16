#!/usr/bin/env node

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { prepareRustNotices, rustToolchainNotices } from './prepare-rust-notices.mjs';
import { prepareFrontendNotices } from './prepare-frontend-notices.mjs';

const toolsDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = dirname(toolsDirectory);
const sourceDirectory = join(repositoryRoot, 'packaging', 'debian');
const outputDirectory = join(repositoryRoot, 'target', 'package-assets');
const rendererDirectory = join(repositoryRoot, 'dist', 'apps', 'desktop');

// Run the same validation after the renderer build (including cache hits)
// and again before bundling. Preflight must not publish package assets.
const frontendNotices = prepareFrontendNotices(join(rendererDirectory, '3rdpartylicenses.txt'), { repositoryRoot, rendererDirectory });
if (process.argv[2] === '--check-frontend') {
  console.log('Frontend notice preflight passed.');
} else {
  // Compute the entire catalog before replacing any generated asset. Missing or
  // changed upstream terms must fail bundling, never retain an earlier catalog.
  const rustNotices = prepareRustNotices({
    repositoryRoot, target: process.env.TAURI_ENV_TARGET_TRIPLE,
    toolchain: rustToolchainNotices(repositoryRoot),
  });
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(join(outputDirectory, 'rust-dependency-notices.json.gz'), rustNotices);
  await writeFile(join(outputDirectory, 'frontend-dependency-notices.txt.gz'), frontendNotices);

  for (const [sourceName, outputName] of [
    ['changelog', 'changelog.gz'],
    ['git-khronos.1', 'git-khronos.1.gz'],
  ]) {
    const contents = await readFile(join(sourceDirectory, sourceName));
    await writeFile(join(outputDirectory, outputName), gzipSync(contents, { level: 9 }));
  }
}
