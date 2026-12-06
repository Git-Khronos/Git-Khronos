import { describe, expect, it } from 'vitest';
import { hostedReviewRequestsForRemote, hostedReviewRequestsForRemotes, remoteBrowserUrl } from './remote-hosting';

describe('remote hosting links', () => {
  it.each([
    ['https://user:secret@github.com/team/repo.git?token=private#ref', 'https://github.com/team/repo'],
    ['git@gitlab.com:parent/team/repo.git', 'https://gitlab.com/parent/team/repo'],
    ['ssh://git@bitbucket.org:22/team/repo.git', 'https://bitbucket.org/team/repo'],
    ['ssh://git@github.com:2222/team/repo.git', null],
    ['git@work:team/repo.git', null],
    ['/local/repo.git', null],
  ])('opens only the known fetch repository page for %s', (fetchUrl, expected) => {
    expect(remoteBrowserUrl({ name: 'fork', fetchUrl: fetchUrl!, pushUrl: 'https://github.com/other/fork' })).toBe(expected);
  });

  it.each([
    'git@github.com:khronos/git-khronos.git',
    'ssh://git@github.com/khronos/git-khronos.git',
    'https://github.com/khronos/git-khronos.git',
    'git://github.com/khronos/git-khronos.git',
  ])('derives GitHub pull requests from %s', (fetchUrl) => {
    expect(hostedReviewRequestsForRemote({ name: 'origin', fetchUrl, pushUrl: fetchUrl })).toEqual({
      provider: 'GitHub',
      remoteName: 'origin',
      repositoryUrl: 'https://github.com/khronos/git-khronos',
      reviewRequestsUrl: 'https://github.com/khronos/git-khronos/pulls',
      actionLabel: 'Open pull requests',
      sectionLabel: 'Pull Requests',
    });
  });

  it.each([
    'git@gitlab.com:khronos/platform/git-khronos.git',
    'ssh://git@gitlab.com/khronos/platform/git-khronos.git',
    'https://gitlab.com/khronos/platform/git-khronos.git',
  ])('preserves nested GitLab namespaces for %s', (fetchUrl) => {
    expect(hostedReviewRequestsForRemote({ name: 'origin', fetchUrl, pushUrl: fetchUrl })).toMatchObject({
      provider: 'GitLab',
      repositoryUrl: 'https://gitlab.com/khronos/platform/git-khronos',
      reviewRequestsUrl: 'https://gitlab.com/khronos/platform/git-khronos/-/merge_requests',
      actionLabel: 'Open merge requests',
      sectionLabel: 'Merge Requests',
    });
  });

  it.each([
    'git@bitbucket.org:khronos/git-khronos.git',
    'ssh://git@bitbucket.org/khronos/git-khronos.git',
    'https://maya@bitbucket.org/khronos/git-khronos.git',
  ])('derives Bitbucket pull requests from %s', (fetchUrl) => {
    expect(hostedReviewRequestsForRemote({ name: 'origin', fetchUrl, pushUrl: fetchUrl })).toMatchObject({
      provider: 'Bitbucket',
      repositoryUrl: 'https://bitbucket.org/khronos/git-khronos',
      reviewRequestsUrl: 'https://bitbucket.org/khronos/git-khronos/pull-requests',
      actionLabel: 'Open pull requests',
      sectionLabel: 'Pull Requests',
    });
  });

  it('falls back to a supported push URL and prefers origin over other remotes', () => {
    expect(hostedReviewRequestsForRemotes([
      { name: 'upstream', fetchUrl: 'https://gitlab.com/khronos/upstream.git', pushUrl: 'https://gitlab.com/khronos/upstream.git' },
      { name: 'origin', fetchUrl: 'file:///tmp/git-khronos.git', pushUrl: 'git@github.com:khronos/fork.git' },
    ])?.reviewRequestsUrl).toBe('https://github.com/khronos/fork/pulls');
  });

  it.each([
    'https://example.com/khronos/git-khronos.git',
    'file:///tmp/git-khronos.git',
    'https://github.com/khronos',
    'https://github.com/khronos/git-khronos/issues',
    'https://github.com/khronos/git khronos.git',
    'https://bitbucket.org/khronos/group/git-khronos.git',
  ])('rejects unsupported or malformed remote %s', (fetchUrl) => {
    expect(hostedReviewRequestsForRemote({ name: 'origin', fetchUrl, pushUrl: fetchUrl })).toBeNull();
  });
});
