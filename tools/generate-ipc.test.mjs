import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptBindingFiles, adaptBindings } from './generate-ipc.mjs';

test('derives named arguments, native names, and nullable top-level options', () => {
  const source = `import { invoke as __TAURI_INVOKE } from "@tauri-apps/api/core";
  import type { InvokeOptions } from "@tauri-apps/api/core";
  export const commands = {
    fetchBranches: (repoId: string, options: FetchOptions, operationId: string | null, _options?: InvokeOptions) =>
      __TAURI_INVOKE<Snapshot>("fetch_branches", { repoId, options, operationId }, _options),
    systemInfo: (options?: InvokeOptions) => __TAURI_INVOKE<Info>("system_info", undefined, options),
    optionalSnapshot: (repoId: string | null, options?: InvokeOptions) =>
      __TAURI_INVOKE<Snapshot>("optional_snapshot", { repoId }, options),
  };`;
  const output = adaptBindings(source);
  assert.match(output, /const fetch_branches: \(args: \{ repoId: string; options: FetchOptions; operationId\?: string \| null \}\) => Promise<Snapshot> = \/\* @__PURE__ \*\/ __bindCommand__\("fetch_branches"\)/);
  assert.doesNotMatch(output, /export const commands/);
  assert.doesNotMatch(output, /InvokeOptions|__TAURI_INVOKE/);
  assert.match(output, /const system_info: \(args\?: \{\}\) => Promise<Info> = \/\* @__PURE__ \*\/ __bindOptionalCommand__\("system_info"\)/);
  assert.match(output, /const optional_snapshot: \(args\?: \{ repoId\?: string \| null \}\) => Promise<Snapshot> = \/\* @__PURE__ \*\/ __bindOptionalCommand__\("optional_snapshot"\)/);
  assert.match(output, /safeInvoke as TAURI_INVOKE/);
});

test('keeps native response fields required without tightening command inputs', () => {
  const output = adaptBindings(`import { invoke as __TAURI_INVOKE } from "@tauri-apps/api/core";
export type Query = Query_Serialize | Query_Deserialize;
export type Query_Serialize = { page: number };
export type Query_Deserialize = { page?: number };
export const commands = {
  search: (query: Query_Deserialize, options?: InvokeOptions) => __TAURI_INVOKE<Query_Serialize>("search", { query }, options),
};`);
  assert.match(output, /export type Query = Query_Serialize;/);
  assert.match(output, /query: Query_Deserialize \}\) => Promise<Query_Serialize>/);
});

test('fails closed when the exporter shape changes', () => {
  assert.throws(() => adaptBindings('export const commands = null;'), /Missing generated commands/);
  assert.throws(() => adaptBindings('export const commands = { wrong: () => null };'), /Missing native command/);
  assert.throws(() => adaptBindings('export const commands = { wrong: (id: string) => __TAURI_INVOKE<null>("wrong", { id }) };'), /Missing native command/);
});

test('normalizes trailing exporter whitespace without changing literal spaces', () => {
  const source = 'import { invoke as __TAURI_INVOKE } from "@tauri-apps/api/core"; \t\n'
    + 'export type Info = { field: " "; \t\n};\n'
    + 'export const commands = { systemInfo: (options?: InvokeOptions) => __TAURI_INVOKE<Info>("system_info", undefined, options) };';
  const output = adaptBindings(source);
  assert.doesNotMatch(output, /[ \t]+$/m);
  assert.match(output, /field: " ";\n/);
});

test('keeps explicitly deferred hosting wrappers out of the common runtime module', () => {
  const { main, hosted } = adaptBindingFiles(`import { invoke as __TAURI_INVOKE } from "@tauri-apps/api/core";
  export const commands = {
    executeGitlabForkRemote: (repoId: string, options?: InvokeOptions) =>
      __TAURI_INVOKE<Review>("execute_gitlab_fork_remote", { repoId }, options),
    systemInfo: (options?: InvokeOptions) => __TAURI_INVOKE<Info>("system_info", undefined, options),
  };`);
  assert.doesNotMatch(main, /export const execute_gitlab_fork_remote/);
  assert.match(main, /execute_gitlab_fork_remote: \(args: \{ repoId: string \}\) => Promise<Review>/);
  assert.match(main, /export const system_info/);
  assert.match(hosted, /export const execute_gitlab_fork_remote: DeferredHostingCommandMap/);
  assert.doesNotMatch(hosted, /system_info/);
});
