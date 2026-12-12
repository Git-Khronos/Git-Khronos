import { isCliEntry } from './cli-entry.mjs';

const step = (job, name) => job?.steps?.find(item => item.name === name)?.conclusion;
const rendererName = /^Renderer acceptance \((\d+)\/(\d+)\)$/;
const markdownText = text => text.replace(/\s+/gu, ' ').replace(/[^\p{L}\p{N} ()/.-]/gu, char => `&#${char.codePointAt(0)};`);
const elapsed = job => {
  const ms = Date.parse(job.completed_at) - Date.parse(job.started_at);
  return Number.isFinite(ms) && ms >= 0 ? Math.floor(ms / 1000) : null;
};

export function desktopCiSummary(pages) {
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !Array.isArray(page?.jobs))) {
    throw new Error('Expected GitHub workflow job pages.');
  }
  const jobs = pages.flatMap(page => page.jobs);
  const shards = jobs
    .map(job => ({ job, match: rendererName.exec(job.name) }))
    .filter(({ match }) => match)
    .sort((a, b) => Number(a.match[1]) - Number(b.match[1]));
  const lines = ['## Desktop CI execution summary', '', '| Renderer shard | Execution | Job result |',
    '| --- | --- | --- |'];
  for (const { job, match: [, shard, total] } of shards) {
    const run = step(job, 'Run the renderer acceptance shard');
    const reuse = step(job, 'Record verified renderer receipt reuse');
    const mode = reuse === 'success' ? 'Verified receipt reused'
      : run === 'success' && reuse === 'skipped' ? 'Ran browser tests'
        : run === 'failure' ? 'Shard step failed' : 'Not confirmed';
    lines.push(`| ${shard}/${total} | ${mode} | ${markdownText(job.conclusion ?? 'not completed')} |`);
  }
  if (!shards.length) lines.push('| — | No renderer jobs reported | — |');

  const packageJob = jobs.find(job => job.name === 'Build and verify Jammy package');
  const build = step(packageJob, 'Build and verify Debian package');
  const receipt = step(packageJob, 'Verify the restored Jammy build receipt');
  const abi = step(packageJob, 'Gate the release ABI and capture one immutable runtime-test artifact');
  const packageMode = abi === 'success' && build === 'success' ? 'rebuilt and ABI-verified'
    : abi === 'success' && build === 'skipped' && receipt === 'success' ? 'restored from a verified build receipt and ABI-verified'
      : 'not confirmed';
  lines.push('', `**Jammy package:** ${packageMode}.`);

  const nativeJobs = jobs.filter(job => /^(?:Jammy native acceptance \(|.*Installed package on (?:Ubuntu|Debian) )/.test(job.name));
  const nativeGate = jobs.find(job => job.name === 'Jammy package and native acceptance');
  lines.push('', `**Jammy native gate:** ${markdownText(nativeGate?.conclusion ?? 'not confirmed')}.`,
    '', '| Native job | Exact artifact | Diagnostics | Job result |', '| --- | --- | --- | --- |');
  for (const job of nativeJobs) {
    const verify = step(job, 'Verify the exact package before native acceptance')
      ?? step(job, "Verify the build job's exact artifact checksums");
    const artifact = verify === 'success' ? 'Verified' : verify === 'failure' ? 'Rejected' : 'Not confirmed';
    const upload = step(job, 'Upload packaged acceptance diagnostics');
    const diagnostics = upload === 'success' ? 'Uploaded' : upload === 'failure' ? 'Upload failed' : 'Not confirmed';
    lines.push(`| ${markdownText(job.name)} | ${artifact} | ${diagnostics} | ${markdownText(job.conclusion ?? 'not completed')} |`);
  }
  if (!nativeJobs.length) lines.push('| — | No native jobs reported | — | — |');

  const longest = jobs.filter(job => job.status === 'completed' && job.conclusion !== 'skipped')
    .map(job => ({ job, seconds: elapsed(job) }))
    .filter(({ seconds }) => seconds !== null)
    .sort((left, right) => right.seconds - left.seconds)[0];
  if (longest) {
    const { job, seconds } = longest;
    const formatted = `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
    lines.push(`**Longest completed job:** ${markdownText(job.name)} (${formatted} on the runner, excluding queue time).`);
  }
  return `${lines.join('\n')}\n`;
}

if (isCliEntry(import.meta)) {
  process.stdin.setEncoding('utf8');
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  process.stdout.write(desktopCiSummary(JSON.parse(input)));
}
