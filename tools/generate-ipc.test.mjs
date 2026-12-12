import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptBindingFiles, adaptBindings } from './generate-ipc.mjs';

test('derives named arguments, native names, and nullable top-level options', () => {
  const source = `import { invoke as TAURI_INVOKE } from "@tauri-apps/api/core";
  export const commands = {
    async fetchBranches(repoId: string, options: FetchOptions, operationId: string | null): Promise<Snapshot> {
      return await TAURI_INVOKE("fetch_branches", { repoId, options, operationId });
    },
    async systemInfo(): Promise<Info> { return await TAURI_INVOKE("system_info"); }
    async optionalSnapshot(repoId: string | null): Promise<Snapshot> {
      return await TAURI_INVOKE("optional_snapshot", { repoId });
    },
  };`;
  const output = adaptBindings(source);
  assert.match(output, /const fetch_branches: \(args: \{ repoId: string; options: FetchOptions; operationId\?: string \| null \}\) => Promise<Snapshot> = \/\* @__PURE__ \*\/ __bindCommand__\("fetch_branches"\)/);
  assert.doesNotMatch(output, /export const commands/);
  assert.match(output, /const system_info: \(args\?: \{\}\) => Promise<Info> = \/\* @__PURE__ \*\/ __bindOptionalCommand__\("system_info"\)/);
  assert.match(output, /const optional_snapshot: \(args\?: \{ repoId\?: string \| null \}\) => Promise<Snapshot> = \/\* @__PURE__ \*\/ __bindOptionalCommand__\("optional_snapshot"\)/);
  assert.match(output, /safeInvoke as TAURI_INVOKE/);
});

test('fails closed when the exporter shape changes', () => {
  assert.throws(() => adaptBindings('export const commands = null;'), /Missing generated commands/);
  assert.throws(() => adaptBindings('export const commands = { async wrong(): Promise<null> { return null; } };'), /Missing native command/);
});

test('normalizes trailing exporter whitespace without changing literal spaces', () => {
  const source = 'import { invoke as TAURI_INVOKE } from "@tauri-apps/api/core"; \t\n'
    + 'export type Info = { field: " "; \t\n};\n'
    + 'export const commands = { async systemInfo(): Promise<Info> { return await TAURI_INVOKE("system_info"); } };';
  const output = adaptBindings(source);
  assert.doesNotMatch(output, /[ \t]+$/m);
  assert.match(output, /field: " ";\n/);
});

test('keeps explicitly deferred hosting wrappers out of the common runtime module', () => {
  const { main, hosted } = adaptBindingFiles(`import { invoke as TAURI_INVOKE } from "@tauri-apps/api/core";
  export const commands = {
    async executeGitlabForkRemote(repoId: string): Promise<Review> {
      return await TAURI_INVOKE("execute_gitlab_fork_remote", { repoId });
    },
    async systemInfo(): Promise<Info> { return await TAURI_INVOKE("system_info"); }
  };`);
  assert.doesNotMatch(main, /export const execute_gitlab_fork_remote/);
  assert.match(main, /execute_gitlab_fork_remote: \(args: \{ repoId: string \}\) => Promise<Review>/);
  assert.match(main, /export const system_info/);
  assert.match(hosted, /export const execute_gitlab_fork_remote: DeferredHostingCommandMap/);
  assert.doesNotMatch(hosted, /system_info/);
});
