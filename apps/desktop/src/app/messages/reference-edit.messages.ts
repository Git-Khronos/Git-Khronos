import type { ReviewTextPart } from '../inline-review-text.component';

export const REFERENCE_EDIT_MESSAGES = {
  tagHeading: (target: string): string => `Create tag at ${target}`,
  tagScope: (oid: string): readonly ReviewTextPart[] => ['Place a tag at commit ', { code: oid }, '.'],
  createTagTitle: 'Create tag',
  tagName: 'Tag name',
  tagType: 'Tag type',
  lightweight: 'Lightweight',
  lightweightHint: 'A simple name pointing to this commit',
  annotated: 'Annotated',
  annotatedHint: 'Store tagger information and a release message',
  tagMessage: 'Tag message',
  tagNotesHint: 'Release notes',
  signTag: 'Sign this tag with the configured Git key',
  cancel: 'Cancel',
  createTag: 'Create Tag',
  upstreamHeading: (branch: string): string => `Set upstream for ${branch}`,
  tracking: 'Branch tracking',
  upstreamHint: 'Choose the remote branch used by Pull, Push, and ahead/behind status.',
  upstreamBranch: 'Upstream branch',
  unset: (upstream: string): string => `Unset ${upstream}`,
  setUpstream: 'Set Upstream',
} as const;
