# IPC command to lifecycle family

When an activity log or test gives you a native command name, start with the
families listed here in the [lifecycle inventory](state-machines.md).
This includes read-only queries, commands with side effects, and review-only
steps; grouping them together does not grant them the same authority.
The generated `CommandMap` is the source of command availability. The
crosswalk adds routes, not a second schema. To find the transition and
tests, run `node tools/state-machine-index.mjs --command open_repository`.

| Start with | Native commands |
|---|---|
| `F01`, `N11` | `system_info` |
| `F36`, `N02` | `answer_authentication`, `pending_authentication` |
| `F38`, `N09` | `open_working_file_editor`, `save_working_file_editor`, `stage_saved_working_file_editor`, `close_working_file_editor` |
| `F39`, `N09` | `snapshot_editor_draft` |
| `F40`, `N09` | `inspect_editor_drafts`, `load_editor_draft_entry`, `review_editor_draft`, `discard_editor_draft`, `discard_editor_draft_entry` |
| `F33` | `inspect_gitlab_project`, `connect_gitlab_account`, `connect_gitlab_note_account`, `load_gitlab_merge_requests`, `load_gitlab_merge_request_details`, `prepare_gitlab_note`, `submit_gitlab_note`, `discard_gitlab_note`, `gitlab_connections`, `load_gitlab_projects`, `disconnect_gitlab_account` |
| `F34` | `prepare_gitlab_clone`, `execute_gitlab_clone`, `discard_gitlab_clone_plan` |
| `F35`, `N08` | `load_gitlab_namespaces`, `inspect_gitlab_namespace`, `load_gitlab_forks`, `inspect_gitlab_fork`, `connect_gitlab_fork_account`, `prepare_gitlab_fork`, `discard_gitlab_fork`, `execute_gitlab_fork`, `list_gitlab_fork_records`, `reconcile_gitlab_fork_record`, `retire_gitlab_fork_record` |
| `F43` | `validate_tool_profile` |
| `F37`, `F43` | `open_configured_terminal` |
| `F42`, `N06`, `N10` | `prepare_file_tool_launch`, `launch_reviewed_file_tool`, `list_file_tool_sessions`, `stop_file_tool_command`, `review_file_tool_result`, `save_reviewed_file_tool_result`, `review_file_tool_staging`, `stage_reviewed_file_tool_result`, `review_file_tool_cleanup`, `discard_reviewed_file_tool_session`, `discard_file_tool_review` |
| `F55` | `inspect_windows_launcher`, `repair_windows_shortcut` |
| `F44`, `N11` | `set_window_chrome_scale`, `set_window_chrome_colors`, `toggle_fullscreen` |
| `F45`, `N16` | `incoming_repository_links`, `acknowledge_incoming_repository_link`, `dismiss_incoming_repository_link_overflow`, `repository_link_read_policy`, `repository_link_read_policies`, `resume_repository_link_auto_fetch` |
| `F45` | `parse_repository_link`, `create_repository_link`, `discover_repository_link`, `open_repository_link` |
| `F11`, `N01` | `cancel_git_operation` |
| `F03` | `open_repository`, `clone_repository`, `initialize_repository` |
| `F27` | `inspect_saved_checkout_status`, `list_repository_files`, `review_repository_file_move`, `move_repository_file`, `create_repository_file`, `delete_repository_file`, `delete_untracked_repository_file` |
| `F27`, `F41` | `read_repository_file_text` |
| `F27` | `search_repository_content`, `summarize_contributors`, `list_scalar_registrations` |
| `F07` | `describe_commit`, `preview_history_drop`, `review_commit_note`, `save_commit_note` |
| `F04` | `refresh_repository`, `refresh_repository_status` |
| `F50` | `diagnose_signing` |
| `F05` | `load_more_commits`, `set_checkpoint_visibility` |
| `F06` | `search_tracked_files`, `load_more_changes` |
| `F18` | `load_reflog` |
| `F46a` | `inspect_previous_local_branch` |
| `N21` | `open_repository_in_file_manager` |
| `N14` | `open_external_terminal` |
| `N21`, `F49` | `open_external_url` |
| `F12` | `stage_all`, `unstage_all`, `stage_path`, `unstage_path`, `stage_worktree_rename`, `unstage_index_rename`, `ignore_path`, `apply_working_tree_hunk`, `apply_working_tree_lines`, `restore_files_from_commit` |
| `F18`, `N19` | `discard_path`, `preview_discard`, `release_discard_preview`, `discard_changes`, `load_discard_recoveries`, `apply_saved_discard`, `forget_saved_discard`, `undo_discard`, `redo_discard` |
| `F19` | `manage_reference`, `configure_remote`, `transport_reference`, `rename_reference`, `preview_remote_tag`, `create_branch`, `create_branch_at`, `create_branch_reference`, `rename_branch`, `fast_forward_local_branch`, `set_branch_upstream`, `delete_branch`, `delete_checkpoint_reference`, `delete_original_reference`, `review_push_destination`, `force_push_repository`, `publish_branch`, `add_remote`, `set_remote_url`, `remove_remote`, `create_tag` |
| `F17` | `stash_selected`, `stash_hunk`, `stash_hunks`, `review_stash_overlap`, `apply_stash_options`, `apply_stashed_file`, `branch_from_stash`, `stash_checkout`, `stash_changes`, `pop_stash`, `apply_stash`, `pop_stash_entry`, `drop_stash`, `clear_stashes`, `rename_stash` |
| `F13` | `commit_changes` |
| `F62` | `update_head_message`, `edit_commit` |
| `F14`, `F19` | `checkout_branch`, `checkout_remote_branch` |
| `F19a` | `sync_checkout_remote_branch` |
| `F23` | `create_worktree`, `create_worktree_for_branch`, `set_worktree_locked`, `remove_worktree`, `move_worktree`, `repair_worktree`, `worktree_registration_review`, `prune_worktree_registration` |
| `F24` | `submodule_state_review`, `sync_submodule_url`, `set_submodule_tracking_branch`, `checkout_recorded_submodule_commit`, `deinit_submodule`, `remove_submodule`, `add_submodule`, `initialize_submodule`, `initialize_all_submodules`, `update_submodule`, `update_all_submodules` |
| `F26` | `inspect_repository_integrity`, `perform_repository_maintenance`, `collect_repository_objects` |
| `F61` | `checkout_commit`, `cherry_pick_commits`, `revert_commit` |
| `F15`, `N04` | `integrate_branch`, `continue_merge`, `abort_merge`, `prepare_interactive_rebase`, `execute_interactive_rebase`, `compare_rebase_revisions`, `continue_rebase`, `begin_rebase_split`, `prepare_merge_rebase`, `execute_merge_rebase`, `skip_rebase`, `abort_rebase` |
| `F58` | `preview_merge`, `compare_branches` |
| `F27`, `F28`, `F33` | `workspace_gitlab_reviews`, `workspace_github_review_account`, `workspace_github_reviews` |
| `F29d` | `load_hosted_reviewer_page` |
| `F29e` | `load_hosted_pull_commits` |
| `F28a` | `load_ci_job_log` |
| `F28c` | `load_hosted_filtered_pull_page` |
| `F29f` | `load_hosted_pull_templates` |
| `F32a` | `prepare_gitlab_fork_remote`, `execute_gitlab_fork_remote`, `discard_gitlab_fork_remote` |
| `F27c` | `preview_identity_scope`, `apply_identity_scope` |
| `F27b` | `resolve_workspace_layout_path` |
| `N21` | `reveal_working_file` |
| `F24` | `inspect_gitlink_range` |
| `F09` | `inspect_file_history_parents` |
| `F28` | `load_hosting_page`, `load_hosted_issue`, `load_hosted_review`, `load_hosted_inline_comments`, `load_hosted_threads` |
| `F28a` | `list_ci_providers`, `load_ci_runs`, `load_ci_run_details` |
| `F20`, `N05` | `load_branch_workflow`, `prepare_branch_workflow`, `execute_branch_workflow`, `discard_branch_workflow_plan`, `control_branch_workflow_finish` |
| `F30` | `load_hosted_repositories`, `inspect_hosted_repository`, `prepare_hosted_clone`, `execute_hosted_clone`, `discard_hosted_clone_plan` |
| `F29` | `prepare_hosted_write`, `execute_hosted_write`, `discard_hosted_write_plan`, `prepare_issue_edit`, `submit_issue_edit`, `discard_issue_edit` |
| `F29a` | `prepare_local_hosted_suggestion`, `apply_local_hosted_suggestion`, `discard_local_hosted_suggestion` |
| `F31`, `N07` | `load_hosted_forks`, `inspect_hosted_fork`, `prepare_hosted_fork`, `execute_hosted_fork`, `list_hosted_fork_requests`, `load_hosted_fork_request`, `reconcile_hosted_fork`, `prepare_hosted_fork_acknowledgement`, `execute_hosted_fork_acknowledgement`, `discard_hosted_fork_review` |
| `F32` | `prepare_hosted_fork_remote`, `execute_hosted_fork_remote`, `discard_hosted_fork_remote` |
| `F22`, `N18` | `export_diff_patch`, `review_diff_patch`, `import_diff_patch`, `export_revision_patch`, `review_git_bundle_export_range`, `export_git_bundle`, `review_git_bundle`, `import_git_bundle` |
| `F22a`, `N18` | `export_commit_source_zip` |
| `F22b`, `N18` | `review_subtree_split`, `split_subtree` |
| `F21` | `review_mail_patch_export`, `preview_mail_patch_message`, `review_mail_delivery_envelope`, `dry_run_mail_delivery`, `prepare_system_mail_delivery`, `confirm_system_mail_delivery`, `discard_mail_delivery_review`, `compare_mail_patch_revisions`, `check_mail_patch_whitespace`, `check_kernel_mail_patches`, `suggest_kernel_mail_recipients`, `export_mail_patch`, `export_mail_patch_files`, `review_mail_patch_import`, `import_mail_patch`, `control_mail_patch` |
| `F10` | `review_backfill`, `download_promised_objects`, `fetch_repository`, `fetch_branches`, `shallow_history_state`, `sync_repository` |
| `F19` | `pull_repository`, `push_repository` |
| `F25` | `lfs_pull`, `lfs_prune`, `lfs_prune_preview`, `lfs_prune_objects`, `lfs_initialize`, `lfs_track_pattern`, `lfs_tracking_rules`, `lfs_file_attributes`, `lfs_objects`, `lfs_locks`, `lfs_lock_file`, `lfs_unlock_file`, `lfs_fetch_preview`, `lfs_fetch_object`, `lfs_checkout_preview`, `lfs_checkout_object`, `lfs_untrack_pattern` |
| `F51` | `sparse_checkout_set`, `sparse_checkout_reapply`, `sparse_checkout_disable` |
| `F27a` | `set_repository_identity` |
| `N04`, `F61` | `control_history_operation` |
| `F18` | `reset_to_commit`, `preview_reset`, `execute_prepared_reset`, `load_operation_recoveries`, `restore_operation_recovery`, `forget_operation_recovery` |
| `F52` | `start_bisect`, `mark_bisect`, `reset_bisect` |
| `F14` | `move_head` |
| `F07` | `inspect_commit`, `inspect_tag`, `inspect_commit_file`, `inspect_stash`, `inspect_stash_file`, `compare_commits`, `compare_commit_file`, `compare_commit_with_working_tree`, `compare_commit_file_with_working_tree`, `inspect_working_tree_file` |
| `F41` | `inspect_file_media`, `read_raster` |
| `F06` | `working_tree_change_summary` |
| `F57` | `application_update_status`, `set_automatic_application_updates`, `check_application_update`, `download_application_update`, `install_application_update`, `inspect_application_update` |
| `F09` | `inspect_file_history`, `inspect_file_history_page`, `inspect_blame_navigation`, `inspect_file_blame`, `inspect_file_blame_page` |
| `F08` | `search_repository_history`, `locate_history_diff_match`, `inspect_history_commit`, `compare_history_revisions` |
| `F16` | `inspect_conflict`, `inspect_conflict_reuse_settings`, `review_conflict_reuse_change`, `apply_conflict_reuse_change`, `resolve_conflict` |
| `F37`, `N03` | `open_terminal`, `read_terminal_output`, `terminal_working_directory`, `write_terminal`, `resize_terminal`, `close_terminal` |
| `F37`, `N03` | `live_terminal_state`, `open_live_terminal`, `set_live_terminal_pinned`, `end_live_terminal` |
| `F37` | `read_terminal_history`, `enable_terminal_history`, `write_terminal_history`, `clear_terminal_history` |
