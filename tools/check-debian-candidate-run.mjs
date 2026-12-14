import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { noticeCoverageDigest, scopeDebianArtifactInventory } from './scope-debian-artifact-inventory.mjs';
import { isCliEntry } from './cli-entry.mjs';

const REPO = 'Git-Khronos/Git-Khronos';
const WORKFLOW = '.github/workflows/release.yml';
const TAG = /^v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;
const COMMIT = /^[a-f0-9]{40}$/;
const ID = /^[1-9][0-9]{0,15}$/;

export function selectCandidateRun(run, runId) {
  if (!ID.test(runId) || !Number.isSafeInteger(run?.id) || String(run.id) !== runId ||
      run.path !== WORKFLOW || run.event !== 'workflow_dispatch' ||
      run.head_branch !== 'main' || run.head_repository?.full_name !== REPO ||
      run.repository?.full_name !== REPO || !COMMIT.test(run.head_sha ?? '') ||
      !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    throw new Error('Expected a release candidate workflow dispatched on official main.');
  }
  const link = `https://github.com/${REPO}/actions/runs/${runId}`;
  if (run.status !== 'completed') {
    const active = ['queued', 'requested', 'waiting', 'pending', 'in_progress'].includes(run.status);
    if (active) throw new Error(`Candidate qualification is not finished (${run.status.replaceAll('_', ' ')}). Wait for success: ${link}`);
    throw new Error(`Cannot establish the status of candidate qualification: ${link}`);
  }
  if (run.conclusion !== 'success') {
    const conclusion = ['failure', 'cancelled', 'timed_out', 'action_required', 'skipped', 'neutral', 'stale', 'startup_failure']
      .includes(run.conclusion) ? run.conclusion.replaceAll('_', ' ') : 'unknown result';
    throw new Error(`Candidate qualification did not pass (${conclusion}). Review the run before trying again: ${link}`);
  }
  return { head: run.head_sha, attempt: String(run.run_attempt) };
}

export function matchCandidateIdentity(run, candidate, runId, tag, commit) {
  const { attempt } = selectCandidateRun(run, runId);
  if (!TAG.test(tag) || !COMMIT.test(commit) || candidate?.schema !== 1 ||
      candidate.repository !== REPO || candidate.runId !== runId ||
      candidate.tag !== tag || candidate.commit !== commit || candidate.attempt !== attempt) {
    throw new Error('The downloaded candidate does not match this workflow attempt and release tag commit.');
  }
}

async function regularFile(path, limit) {
  const metadata = await lstat(path);
  if (!metadata.isFile() || metadata.size < 1 || metadata.size > limit) throw new Error('Invalid candidate metadata size.');
}

async function json(path, limit) {
  await regularFile(path, limit);
  return JSON.parse(await readFile(path, 'utf8'));
}

// Compare the separate builder report with the actual handoff. Never read
// paths from either the downloaded checksum file or the coverage report.
async function verifyInventories(directory, coveragePath, tag) {
  if (!TAG.test(tag)) throw new Error('Invalid candidate release tag.');
  const base = 'Git-Khronos_' + tag.slice(1);
  const coverage = await json(coveragePath, 1024 * 1024);
  let manifest = '';
  let artifact;
  for (const [suffix, expected] of [
    ['_amd64.deb', coverage.archiveSha256],
    ['_amd64.cdx.json', coverage.artifactInventorySha256],
    ['_source.cdx.json', coverage.sourceInventorySha256],
  ]) {
    const name = base + suffix;
    const path = resolve(directory, name);
    await regularFile(path, 256 * 1024 * 1024);
    const hash = createHash('sha256');
    if (suffix === '_amd64.cdx.json') {
      // Parse the same bytes whose digest is checked below.
      artifact = await readFile(path);
      hash.update(artifact);
    } else {
      for await (const chunk of createReadStream(path)) hash.update(chunk);
    }
    const digest = hash.digest('hex');
    if (digest !== expected) throw new Error('Builder notice report does not match ' + name);
    manifest += digest + '  ' + name + '\n';
  }
  const inventory = scopeDebianArtifactInventory(JSON.parse(artifact), base + '_amd64.deb', coverage.archiveSha256);
  const executables = inventory.components.filter(c => c['bom-ref'] === 'payload:/usr/bin/git-khronos');
  const bindings = executables[0]?.properties?.filter(p => p.name === 'gk:debian:notice-coverage-sha256');
  if (executables.length !== 1 || bindings?.length !== 1 || bindings[0].value !== noticeCoverageDigest(coverage)) {
    throw new Error('Artifact inventory does not match the builder notice evidence.');
  }
  const sums = resolve(directory, 'SHA256SUMS');
  await regularFile(sums, 4096);
  if (!(await readFile(sums)).equals(Buffer.from(manifest))) throw new Error('Candidate inventory checksums differ.');
  return createHash('sha256').update(manifest).digest('hex');
}

if (isCliEntry(import.meta)) {
  try {
    const [runPath, runId, candidatePath, tag, commit] = process.argv.slice(2);
    if (runPath === '--inventories' && process.argv.length === 6) {
      console.log(await verifyInventories(runId, candidatePath, tag));
    } else if (process.argv.length === 4) {
      const run = await json(runPath, 128 * 1024);
      const { head, attempt } = selectCandidateRun(run, runId);
      console.log(`${head} ${attempt}`);
    } else if (process.argv.length === 7) {
      const run = await json(runPath, 128 * 1024);
      matchCandidateIdentity(run, await json(candidatePath, 4096), runId, tag, commit);
    } else {
      throw new Error('Usage: check-debian-candidate-run RUN-JSON RUN-ID [CANDIDATE-JSON TAG COMMIT] or --inventories DIRECTORY COVERAGE-JSON TAG');
    }
  } catch (error) {
    console.error(`Git Khronos: ${error.message}`);
    process.exitCode = 1;
  }
}
