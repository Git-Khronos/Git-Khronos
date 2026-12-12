// Generated from the Rust command registry by tools/generate-ipc.mjs. Do not edit.
import { safeInvoke as TAURI_INVOKE } from './safe-json';
import type { DeferredHostingCommandMap } from './native';

// Named-argument functions derived from the generated command AST.
function __bindCommand__<Args extends Record<string, unknown>, R>(command: string): (args: Args) => Promise<R> {
  return args => TAURI_INVOKE<R>(command, args);
}
function __bindOptionalCommand__<Args extends Record<string, unknown>, R>(command: string): (args?: Args) => Promise<R> {
  return (args: Args | Record<string, never> = {}) => TAURI_INVOKE<R>(command, args);
}

export const connect_gitlab_note_account: DeferredHostingCommandMap["connect_gitlab_note_account"] = /* @__PURE__ */ __bindCommand__("connect_gitlab_note_account");
export const prepare_gitlab_note: DeferredHostingCommandMap["prepare_gitlab_note"] = /* @__PURE__ */ __bindCommand__("prepare_gitlab_note");
export const discard_gitlab_note: DeferredHostingCommandMap["discard_gitlab_note"] = /* @__PURE__ */ __bindCommand__("discard_gitlab_note");
export const submit_gitlab_note: DeferredHostingCommandMap["submit_gitlab_note"] = /* @__PURE__ */ __bindCommand__("submit_gitlab_note");
export const load_gitlab_merge_requests: DeferredHostingCommandMap["load_gitlab_merge_requests"] = /* @__PURE__ */ __bindCommand__("load_gitlab_merge_requests");
export const workspace_gitlab_reviews: DeferredHostingCommandMap["workspace_gitlab_reviews"] = /* @__PURE__ */ __bindCommand__("workspace_gitlab_reviews");
export const workspace_github_review_account: DeferredHostingCommandMap["workspace_github_review_account"] = /* @__PURE__ */ __bindCommand__("workspace_github_review_account");
export const workspace_github_reviews: DeferredHostingCommandMap["workspace_github_reviews"] = /* @__PURE__ */ __bindCommand__("workspace_github_reviews");
export const load_gitlab_merge_request_details: DeferredHostingCommandMap["load_gitlab_merge_request_details"] = /* @__PURE__ */ __bindCommand__("load_gitlab_merge_request_details");
export const load_hosted_reviewer_page: DeferredHostingCommandMap["load_hosted_reviewer_page"] = /* @__PURE__ */ __bindCommand__("load_hosted_reviewer_page");
export const load_hosted_issue: DeferredHostingCommandMap["load_hosted_issue"] = /* @__PURE__ */ __bindCommand__("load_hosted_issue");
export const prepare_issue_edit: DeferredHostingCommandMap["prepare_issue_edit"] = /* @__PURE__ */ __bindCommand__("prepare_issue_edit");
export const submit_issue_edit: DeferredHostingCommandMap["submit_issue_edit"] = /* @__PURE__ */ __bindCommand__("submit_issue_edit");
export const discard_issue_edit: DeferredHostingCommandMap["discard_issue_edit"] = /* @__PURE__ */ __bindCommand__("discard_issue_edit");
export const load_hosted_pull_commits: DeferredHostingCommandMap["load_hosted_pull_commits"] = /* @__PURE__ */ __bindCommand__("load_hosted_pull_commits");
export const load_ci_job_log: DeferredHostingCommandMap["load_ci_job_log"] = /* @__PURE__ */ __bindCommand__("load_ci_job_log");
export const load_hosted_filtered_pull_page: DeferredHostingCommandMap["load_hosted_filtered_pull_page"] = /* @__PURE__ */ __bindCommand__("load_hosted_filtered_pull_page");
export const load_hosted_pull_templates: DeferredHostingCommandMap["load_hosted_pull_templates"] = /* @__PURE__ */ __bindCommand__("load_hosted_pull_templates");
export const prepare_gitlab_fork_remote: DeferredHostingCommandMap["prepare_gitlab_fork_remote"] = /* @__PURE__ */ __bindCommand__("prepare_gitlab_fork_remote");
export const execute_gitlab_fork_remote: DeferredHostingCommandMap["execute_gitlab_fork_remote"] = /* @__PURE__ */ __bindCommand__("execute_gitlab_fork_remote");
export const discard_gitlab_fork_remote: DeferredHostingCommandMap["discard_gitlab_fork_remote"] = /* @__PURE__ */ __bindCommand__("discard_gitlab_fork_remote");
export const preview_identity_scope: DeferredHostingCommandMap["preview_identity_scope"] = /* @__PURE__ */ __bindCommand__("preview_identity_scope");
export const apply_identity_scope: DeferredHostingCommandMap["apply_identity_scope"] = /* @__PURE__ */ __bindCommand__("apply_identity_scope");
