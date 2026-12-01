import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Only individual, interactive summaries. No shell programs, machine-readable
// output, validation, mutations, extra arguments, or explicit opt-outs.
const summaries = new Set([
  'git status',
  'git status --short',
  'git status --short --branch',
  'git status -sb',
  'git diff --stat',
  'git log --oneline',
]);

function rtkOnPath() {
  const name = process.platform === 'win32' ? 'rtk.exe' : 'rtk';
  return (process.env.PATH ?? '').split(delimiter).some((dir) => {
    if (!isAbsolute(dir)) return false;
    const file = join(dir, name);
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile();
    } catch {
      return false;
    }
  });
}

function rewrite(event) {
  const input = event?.tool_input;
  if (process.env.CI || process.env.GIT_KHRONOS_RTK === '0'
      || process.env.GIT_DIR || process.env.GIT_WORK_TREE
      || event?.hook_event_name !== 'PreToolUse' || event.tool_name !== 'Bash'
      || (input?.sandbox_permissions && input.sandbox_permissions !== 'use_default')
      || !summaries.has(input?.command)) return {};

  const root = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
  const cwd = realpathSync(resolve(event.cwd ?? process.cwd(), input.workdir ?? '.'));
  const child = relative(root, cwd);
  if (isAbsolute(child) || child === '..' || child.startsWith('..' + sep) || !rtkOnPath()) {
    return {};
  }

  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      updatedInput: { ...input, command: 'rtk ' + input.command },
    },
  };
}

try {
  process.stdout.write(JSON.stringify(rewrite(JSON.parse(readFileSync(0, 'utf8')))));
} catch {
  // A missing working directory or malformed hook input leaves the call alone.
  process.stdout.write('{}');
}
