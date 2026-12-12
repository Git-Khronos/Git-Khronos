# Read-only discovery of stacked reviews

This is an offline prototype for [#101](https://github.com/Git-Khronos/Git-Khronos/issues/101),
not a new provider permission or a merge planner. A pair `[A, B]` means
**A directly depends on B** in this snapshot. It says nothing about whether
B is ready, approved, already merged or safe to merge. Never turn dependency
order into automatic checkout, rebase, branch cleanup or merge instructions.

## Evidence and scope

Process one provider, instance, account and capture at a time. Never combine
output across captures. The adapter that supplies a snapshot must bind its
numeric identities to the exact reviewed repository/project and verify the
account before and after the reads. Mark `complete` true only for successful,
complete reads, including all pages. Discard stale pages on a change of visit,
account, project or review. No such network adapter is enabled here.

* **GitHub.** A [stack resource](https://docs.github.com/en/rest/pulls/stacks#get-a-pull-request-stack)
  for the selected repository and stack number establishes membership.
  Matching branches alone can lead to a [recommendation to create a stack](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-stacked-pull-requests);
  they are not membership. Given the open stack's complete `pull_requests`,
  match each non-root base to exactly one member head by repository ID, exact
  ref and full SHA. Require an open same-repository chain with a single root
  at the declared base ref. Never guess from array order, PR numbers, titles,
  shared commits or a fork's similarly named branch. Duplicate heads, changed
  tips, divergent chains, closed entries or missing data prevent publishing
  a chain. A known stack without a confirmed chain can still have members.
* **GitLab.** For each target in the capture, use only its
  [merge request dependencies](https://docs.gitlab.com/api/merge_requests/#retrieve-merge-request-dependencies)
  response. The outer record ID is **not** an MR ID. An explicit nested
  `blocking_merge_request` identifies a direct blocker by project ID, local
  IID and global MR ID. Cross-project blockers are valid. Collapse repeated
  edges, not distinct blockers; the result can branch. A hidden blocker
  produces a gap, never a placeholder link. Incomplete pages contribute no
  edges for their target. A visible blocker not inspected in turn remains
  an unresolved boundary, not a proven root. Conflicting identities reject
  the capture. A complete empty response establishes only that no blockers
  were returned for that target.

## Run controlled examples

From the repository root, run `python3 -B tools/review_dependencies_test.py -v`.
The tests construct both provider response shapes, including identical IIDs
in distinct projects, missing permissions, changed heads, reversed listing
order and a cycle with an acyclic dependent. To inspect an example:

```sh
python3 -B tools/review_dependencies.py <<'JSON'
{"provider":"gitlab","requests":[
  {"target":{"project_id":2,"iid":9,"id":501},"complete":true,
   "blocks":[{"id":91,"blocking_merge_request":{"project_id":3,"iid":9,"id":502}},{"id":92}]},
  {"target":{"project_id":3,"iid":9,"id":502},"complete":true,"blocks":[]}
]}
JSON
```

Expect only `["2!9", "3!9"]` and an unavailable-blocker warning for
`2!9`. The GitHub envelope uses `provider: "github"`, numeric `repository`
and `number`, `complete` and the GET response as `stack`. Output scopes
`repository#number` and `project!iid` to this single capture. Only direct
edges are reported. A cycle or self-loop suppresses the entire edge list;
`cycleMembers` names only vertices reachable from themselves. Empty edges
with `unresolved` are not evidence of independence.

The tool consumes up to one MiB of JSON on stdin and prints JSON to stdout.
It caps lists, distinct members and edges at 256, fails closed on malformed
identities and never opens a network connection or reads a checkout. No
tokens, URLs, author details or private project text are needed. This does
not qualify live API availability, UI presentation or any write flow.
