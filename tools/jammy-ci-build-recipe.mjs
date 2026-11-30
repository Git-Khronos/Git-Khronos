import { readFileSync } from 'node:fs';
import { isCliEntry } from './cli-entry.mjs';

// Keep global workflow configuration and the package producer, without
// invalidating a package when only its downstream test consumers change.
export function jammyCiBuildRecipe(workflow) {
  const lines = workflow.split(/\r?\n/);
  const jobs = lines.indexOf('jobs:');
  const builders = lines.flatMap((line, i) => line === '  packaged-build:' ? [i] : []);
  if (jobs < 0 || builders.length !== 1 || builders[0] <= jobs) {
    throw new Error('Expected exactly one top-level Jammy package producer.');
  }
  const start = builders[0];
  const next = lines.findIndex((line, i) => i > start && /^  [\w-]+:\s*$/.test(line));
  return [...lines.slice(0, jobs), ...lines.slice(start, next < 0 ? undefined : next)].join('\n').trimEnd();
}

if (isCliEntry(import.meta)) {
  process.stdout.write(jammyCiBuildRecipe(readFileSync('.github/workflows/ci.yml', 'utf8')) + '\n');
}
