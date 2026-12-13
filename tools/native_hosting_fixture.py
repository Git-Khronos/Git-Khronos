"""Owned, offline gh-api fixture for packaged acceptance. Never forwards requests."""
import json
import os
from pathlib import Path
import sys
import time
from urllib.parse import parse_qs, unquote, urlsplit


def discovery_repository(config):
    full_name = config["repository"]
    owner, name = full_name.split("/")
    return {"id": config.get("repositoryId", 9007199254740993), "full_name": full_name,
            "name": name, "owner": {"id": 701, "login": owner},
            "html_url": "https://github.com/" + full_name,
            "clone_url": "https://github.com/" + full_name + ".git",
            "ssh_url": "git@github.com:" + full_name + ".git", "description": "Owned discovery fixture",
            "default_branch": "main", "private": True, "archived": False, "disabled": False,
            "fork": False, "permissions": {"pull": True, "push": False},
            "temp_clone_token": "owned-private-field-not-for-renderer"}


def fork_repository(config):
    owner = config.get("forkOwner", config.get("actor", "owned-author"))
    name = config.get("forkName", "owned-fork")
    repository = discovery_repository(config | {"repository": owner + "/" + name,
                                                "repositoryId": config.get("forkId", 9007199254740995)})
    repository.update(fork=True, owner={"id": config.get("forkOwnerId", 501), "login": owner},
                      parent={"id": config.get("repositoryId", 9007199254740993), "full_name": config["repository"]},
                      source={"id": config.get("repositoryId", 9007199254740993), "full_name": config["repository"]})
    return repository


def response(endpoint, config, state=None):
    if endpoint == "user" and (config.get("allowWrites") or config.get("allowDiscovery") or config.get("allowForks") or config.get("allowInline")):
        return {"login": acting_account(config), "id": acting_account_id(config)}
    parsed = urlsplit(endpoint)
    prefix = "repos/" + config["repository"]
    source_prefix = "repos/" + config.get("sourceRepository", config["repository"])
    if not parsed.query and parsed.path in config.get("templateResponses", {}):
        return config["templateResponses"][parsed.path]
    filters = config.get("pullFilterResponses")
    if filters and parsed.path == prefix:
        return {"id": config["repositoryId"], "full_name": config["repository"]}
    if filters and parsed.path == prefix + "/pulls":
        query = parse_qs(parsed.query)
        if query != {"state": ["closed"], "sort": ["created"], "direction": ["desc"], "per_page": ["25"], "page": query.get("page")}:
            raise ValueError("Unowned pull filter query")
        if query.get("page") not in (["1"], ["2"]):
            raise ValueError("Unowned pull filter page")
        return filters[query["page"][0]]
    if config.get("allowForks"):
        if parsed.path == "users/" + config.get("forkOwner", config.get("actor", "owned-author")):
            return {"login": parsed.path.removeprefix("users/"), "id": config.get("forkOwnerId", 501),
                    "type": config.get("forkOwnerType", "User")}
        if parsed.path == prefix:
            return discovery_repository(config) | {"allow_forking": True}
        if parsed.path == prefix + "/forks":
            query = parse_qs(parsed.query)
            if query.get("per_page") != ["50"] or int(query.get("page", ["0"])[0]) < 1:
                raise ValueError("Unbounded owned fork page")
            return [fork_repository(config)] if query["page"] == ["1"] else []
        fork_prefix = "repos/" + fork_repository(config)["full_name"]
        if parsed.path == fork_prefix:
            if not (state or {}).get("forks") or config.get("forkPending"):
                raise PermissionError("Owned fork is pending")
            return fork_repository(config)
        if parsed.path == fork_prefix + "/git/ref/heads/main":
            if not (state or {}).get("forks") or config.get("forkObjectsPending"):
                raise PermissionError("Owned fork objects are pending")
            return {"ref": "refs/heads/main", "object": {"type": "commit", "sha": config["oid"]}}
        if parsed.path == fork_prefix + "/git/commits/" + config["oid"]:
            if not (state or {}).get("forks") or config.get("forkObjectsPending"):
                raise PermissionError("Owned fork objects are pending")
            return {"sha": config["oid"], "tree": {"sha": config.get("treeOid", "b" * 40)}}
    if config.get("workspaceReviews") and endpoint == prefix + "/pulls?state=open&sort=updated&direction=desc&per_page=6&page=1":
        if config.get("unavailable"):
            raise ValueError("Owned provider unavailable")
        return [{"number": 17, "draft": True, "state": "open", "title": "Owned overview review",
                 "base": {"repo": discovery_repository(config), "ref": "main"}, "head": {"ref": "topic"}}]
    if config.get("allowDiscovery"):
        batch = config.get("batchRepositories", [])
        if batch and not parsed.query and parsed.path in {"repos/" + row["repository"] for row in batch}:
            row = next(row for row in batch if parsed.path == "repos/" + row["repository"])
            return discovery_repository(config | row)
        if parsed.path == "user/repos":
            query = parse_qs(parsed.query)
            if query.get("per_page") != ["50"] or int(query.get("page", ["0"])[0]) < 1:
                raise ValueError("Unbounded or invalid owned catalogue page")
            return [discovery_repository(config | row) for row in (batch or [{}])] if query["page"] == ["1"] else []
        if parsed.path == prefix:
            return discovery_repository(config)
    if config.get("allowWrites") and parsed.path.startswith(prefix + "/branches/") and unquote(parsed.path[len(prefix + "/branches/"):]) == config.get("baseBranch", "main"):
        return {"name": config.get("baseBranch", "main"), "commit": {"sha": config.get("baseOid", config["oid"])}}
    if config.get("allowWrites") and parsed.path.startswith(source_prefix + "/branches/"):
        branch = unquote(parsed.path[len(source_prefix + "/branches/"):])
        if branch != config.get("headBranch", "feature"):
            raise ValueError("Unowned source branch")
        if config.get("allowCleanup"):
            return {"name": branch, "protected": False, "commit": {"sha": config["oid"]}}
        return {"name": branch, "commit": {"sha": config["oid"]}}
    if not parsed.path.startswith(prefix + "/"):
        raise ValueError("Unowned repository request")
    route = parsed.path[len(prefix):]
    query = parse_qs(parsed.query)
    page = int(query.get("page", ["1"])[0])
    oid = config["oid"]
    if page < 1:
        raise ValueError("Invalid page")
    if config.get("allowReviewerRequests") and route in ("/collaborators", "/teams"):
        if query != {"per_page": ["30"], "page": ["1"]} or acting_account(config) != config.get("actor", "owned-author"):
            raise ValueError("Unowned reviewer list")
        if route == "/collaborators":
            return [{"id": 606, "login": "owned-reviewer", "permissions": {"push": True}},
                    {"id": 607, "login": "owned-reader", "permissions": {"pull": True}}]
        return [{"id": 810, "slug": "owned-team", "permission": "push"}]
    if config.get("allowReviewerRequests") and route == "/pulls/1/requested_reviewers" and not query:
        return (state or {}).get("requestedReviewers", {"users": [], "teams": []})
    if route == "/issues" and config.get("issueEdit"):
        return [{"number": 1, "node_id": "I_owned", "title": "Original title", "state": "open",
                 "body": "List excerpt", "user": {"login": "owned-author"}}]
    if route in ("/pulls", "/issues"):
        requested = query.get("state", ["open"])[0]
        if config.get("allowPullState") and requested != (state or {}).get("pullState", "open"):
            return []
        state = requested
        return [{"number": page, "title": f"Owned hosted page {page}", "state": state,
                 "head": {"sha": oid, "ref": "feature"}, "user": {"login": "owned-author"}}]
    if route == "/actions/runs":
        branch = query.get("branch", [None])[0]
        if set(query) - {"per_page", "page", "branch"} or branch == "":
            raise ValueError("Unowned workflow run filter")
        title = "Owned workflow" if branch is None else f"Owned workflow on {branch}"
        return {"workflow_runs": [{"id": page, "display_title": title, "status": "completed", "conclusion": "failure", "head_sha": oid, "run_attempt": 2}]}
    if route.startswith("/actions/runs/") and "/attempts/" in route:
        return workflow_attempt(config, route, query, page)
    if route == "/pulls/1":
        record = pull_record(config, 1)
        if config.get("allowPullState"):
            record["state"] = (state or {}).get("pullState", "open")
        if config.get("allowCleanup"):
            record.update(state="closed", merged=True)
            record["head"]["repo"].update(node_id="R_owned", default_branch="main")
        if config.get("allowPullCommitLists") or config.get("allowPullState") or config.get("allowCleanup"):
            record["node_id"] = "PR_owned"
            record["base"]["repo"]["node_id"] = "R_owned"
        return record
    if route == "/pulls/1/files":
        return [{"filename": "owned.txt" if page == 1 else "second.txt", "sha": config.get("fileBlobOid", "d" * 40),
                 "status": "modified", "additions": 1 if page == 1 else 2, "deletions": 1,
                 "patch": "@@ -7 +7 @@\n-old\n+owned" if page == 1 else "@@ -7 +7,2 @@\n-old\n+owned\n+second"}]
    if route == "/pulls/1/reviews":
        if config.get("priorReviewOid"):
            return [
                {"user": {"login": "owned-reviewer"}, "state": "APPROVED", "commit_id": config["priorReviewOid"]},
                {"user": {"login": "owned-reviewer"}, "state": "COMMENTED", "commit_id": oid},
                {"user": {"login": "other-reviewer"}, "state": "COMMENTED"},
            ]
        return [{"user": {"login": "owned-reviewer"}, "state": "APPROVED", "commit_id": oid, "submitted_at": "2026-01-01T00:00:00Z"}]
    if route == "/pulls/comments/31" and config.get("allowInline") and config.get("allowWrites"):
        return {"id": 31, "path": "owned.txt", "body": config.get("parentBody", "<b>owned inline comment</b>"),
                "user": {"login": "owned-reviewer"}, "updated_at": "2026-01-01T00:00:00Z",
                "pull_request_url": f"https://api.github.com/{prefix}/pulls/1"}
    suggestion = {"id": 9007199254740993, "path": "owned.txt", "start_line": 6, "start_side": "RIGHT",
                  "line": 7, "side": "RIGHT", "commit_id": oid, "user": {"login": "owned-reviewer"},
                  "body": config.get("incomingSuggestionBody", "```suggestion\n  first\n\t<b>owned replacement</b>\n```"),
                  "pull_request_url": f"https://api.github.com/{prefix}/pulls/1"}
    if route == "/pulls/comments/9007199254740993" and config.get("incomingSuggestion"):
        return suggestion
    if route == "/pulls/1/comments" and config.get("allowInline"):
        if query != {"sort": ["created"], "direction": ["asc"], "per_page": ["20"], "page": [str(page)]}:
            raise ValueError("Invalid owned inline comment page")
        comments = [
            {"id": 31, "path": "owned.txt", "line": 7, "side": "RIGHT", "commit_id": oid,
             "user": {"login": "owned-reviewer"}, "body": "<b>owned inline comment</b>"},
            {"id": 32, "path": "old.txt", "line": 3, "side": "LEFT", "commit_id": "b" * 40,
             "user": {"login": "owned-reviewer"}, "body": "Owned historical comment", "in_reply_to_id": 31},
        ]
        if config.get("incomingSuggestion"):
            comments.append(suggestion)
        return comments
    if route == f"/commits/{oid}/check-runs":
        if config.get("partial"):
            raise PermissionError("Owned private diagnostic must stay hidden")
        return {"check_runs": [{"name": "owned-test", "head_sha": config.get("checkOid", oid),
                                "status": "completed", "conclusion": "success"}]}
    if route == f"/commits/{oid}/status":
        return {"sha": config.get("statusOid", oid), "state": "failure",
                "statuses": [{"context": "owned-legacy-ci", "state": "failure", "description": "Owned status failure"}]}
    raise ValueError("Unsupported owned fixture endpoint")


def workflow_attempt(config, route, query, page):
    parts = route.split("/")
    run_id, attempt = int(parts[3]), int(parts[5])
    if parts[4] != "attempts" or attempt not in (1, 2) or len(parts) not in (6, 7) or (len(parts) == 7 and parts[6] != "jobs"):
        raise ValueError("Unowned workflow attempt endpoint")
    oid = config["oid"]
    if len(parts) == 6:
        return {"id": run_id, "run_attempt": attempt, "head_sha": oid, "name": "Owned workflow", "status": "completed",
                "conclusion": "cancelled" if attempt == 2 else "failure"}
    if query.get("per_page") != ["50"]:
        raise ValueError("Unbounded owned job page")
    base = f"https://github.com/{config['repository']}/actions/runs/{run_id}/job/"
    if attempt == 2:
        jobs = [{"id": 9001, "name": "owned-lint", "status": "completed", "conclusion": "success", "steps": []},
                {"id": 9002, "name": "owned-renderer", "status": "completed", "conclusion": "failure", "html_url": base + "9002",
                 "steps": [{"number": 1, "name": "owned-setup", "status": "completed", "conclusion": "success"},
                           {"number": 2, "name": "owned-unit-tests", "status": "completed", "conclusion": "failure"}]},
                {"id": 9003, "name": "owned-sibling", "status": "completed", "conclusion": "cancelled", "steps": []}]
    else:
        everything = [{"id": 9101, "name": "owned-first-attempt-job", "status": "completed", "conclusion": "failure", "html_url": base + "9101", "steps": []}]
        everything += [{"id": 9101 + index, "name": f"owned-bulk-{index}", "status": "completed", "conclusion": "success", "steps": []} for index in range(1, 120)]
        jobs = everything[(page - 1) * 50:page * 50]
        return {"total_count": len(everything), "jobs": [job | {"run_id": run_id, "run_attempt": attempt, "head_sha": oid} for job in jobs]}
    return {"total_count": len(jobs), "jobs": [job | {"run_id": run_id, "run_attempt": attempt, "head_sha": oid} for job in jobs]}


def acting_account(config):
    # This is a dummy fixture token, never a real credential.
    token = os.environ.get("GH_TOKEN", "")
    return token.removeprefix("owned-token-") if token.startswith("owned-token-") else config.get("actor", "owned-author")


def acting_account_id(config):
    actor = acting_account(config)
    return config.get("actorIds", {}).get(actor, 501 if actor == "owned-author" else 502)


def pull_record(config, number):
    author = {"login": config.get("pullAuthor", "owned-request-author"), "id": 503} if number == 1 else {"login": acting_account(config), "id": acting_account_id(config)}
    return {"number": number, "state": "open", "merged": False, "draft": False,
            "mergeable": True, "user": author,
            "head": {"sha": config["oid"], "ref": config.get("headBranch", "feature"),
                     "repo": {"full_name": config.get("sourceRepository", config["repository"])}},
            "base": {"sha": config.get("baseOid", config["oid"]), "ref": config.get("baseBranch", "main"),
                     "repo": {"full_name": config["repository"], "id": config.get("repositoryId", 9007199254740993)}}, "changed_files": 51}


def write_response(method, endpoint, payload, config, state):
    if config.get("allowForks") and method == "POST" and endpoint == "repos/" + config["repository"] + "/forks":
        expected = {"name": config.get("forkName", "owned-fork"),
                    "default_branch_only": config.get("forkDefaultBranchOnly", True)}
        if config.get("forkOwnerType") == "Organization":
            expected["organization"] = config["forkOwner"]
        if payload != expected:
            raise ValueError("Unexpected owned fork request")
        state.setdefault("forks", []).append(payload)
        return fork_repository(config)
    if not config.get("allowWrites"):
        raise ValueError("Writes are disabled for this owned fixture")
    if config.get("denyBeforeWrite"):
        raise PermissionError("Owned private provider refusal before write")
    prefix = "repos/" + config["repository"] + "/pulls"
    if method == "PATCH" and endpoint == prefix + "/1" and config.get("allowPullState"):
        desired = "closed" if state.get("pullState", "open") == "open" else "open"
        if payload != {"state": desired}:
            raise ValueError("Unexpected pull state change")
        state["pullState"] = desired
        return response(endpoint, config, state)
    if method == "POST" and endpoint == prefix + "/1/requested_reviewers" and config.get("allowReviewerRequests"):
        if payload != {"reviewers": ["owned-reviewer"], "team_reviewers": ["owned-team"]}:
            raise ValueError("Only the reviewed fixture user and team are authorized")
        if state.get("requestedReviewers", {}).get("users"):
            raise ValueError("The reviewer request must not be sent twice")
        state["requestedReviewers"] = {"users": [{"id": 606, "login": "owned-reviewer"}], "teams": []}
        return pull_record(config, 1)
    if method == "POST" and endpoint == prefix + "/1/comments" and config.get("allowInline"):
        line_scope = payload.get("subject_type") == "line"
        removed = payload.get("body") == "Owned removed line comment"
        suggested = "```suggestion\n  replacement\n  second line\n```"
        suggestion = payload.get("body") == suggested
        line_range = suggestion or payload.get("body") == "Owned range comment"
        body = suggested if suggestion else "Owned range comment" if line_range else "Owned removed line comment" if removed else "Owned line comment"
        expected = {"body": body if line_scope else "<b>Owned file comment</b>", "path": "second.txt",
                    "commit_id": config["oid"], "subject_type": "line" if line_scope else "file"}
        if line_scope:
            expected.update(line=8 if line_range else 7, side="LEFT" if removed else "RIGHT")
            if line_range:
                expected.update(start_line=7, start_side="RIGHT")
        if payload != expected:
            raise ValueError("Unexpected owned file comment")
        result = {"id": 900 + len(state.get("fileComments", [])), "path": payload["path"], "body": payload["body"],
                  "subject_type": expected["subject_type"], "original_commit_id": config["oid"],
                  "user": {"login": acting_account(config), "id": acting_account_id(config)},
                  "pull_request_url": f"https://api.github.com/{prefix}/1"}
        if line_scope:
            result.update(original_line=expected["line"], line=expected["line"], side=expected["side"])
            if line_range:
                result.update(original_start_line=7, start_line=7, start_side="RIGHT")
        state.setdefault("fileComments", []).append(result)
        return result
    if method == "POST" and endpoint == prefix + "/1/comments/31/replies" and config.get("allowInline"):
        if payload != {"body": "<i>Owned inline reply</i>\nSecond line"}:
            raise ValueError("Unexpected owned inline reply")
        result = {"id": 800 + len(state.get("replies", [])), "in_reply_to_id": 31, "body": payload["body"],
                  "user": {"login": acting_account(config), "id": acting_account_id(config)},
                  "pull_request_url": f"https://api.github.com/{prefix}/1"}
        state.setdefault("replies", []).append(result)
        return result
    if method == "POST" and endpoint == prefix:
        source_owner, source_name = config.get("sourceRepository", config["repository"]).split("/")
        if payload.get("head") != source_owner + ":" + config.get("headBranch", "feature") or payload.get("head_repo") != source_name or payload.get("base") != config.get("baseBranch", "main"):
            raise ValueError("Unexpected owned pull request branches")
        result = pull_record(config, 100 + len(state.get("created", [])))
        result.update(title=payload["title"], body=payload["body"], draft=payload["draft"])
        state.setdefault("created", []).append(result)
        return result
    if method == "POST" and endpoint == prefix + "/1/reviews":
        event = payload.get("event")
        if payload.get("commit_id") != config["oid"] or event not in ("APPROVE", "REQUEST_CHANGES", "COMMENT"):
            raise ValueError("Unexpected owned review head or action")
        result = {"id": 200 + len(state.get("reviews", [])), "user": {"login": acting_account(config), "id": acting_account_id(config)},
                  "commit_id": payload["commit_id"], "body": payload["body"],
                  "state": {"APPROVE": "APPROVED", "REQUEST_CHANGES": "CHANGES_REQUESTED", "COMMENT": "COMMENTED"}[event]}
        state.setdefault("reviews", []).append(result)
        return result
    if method == "PUT" and endpoint == prefix + "/1/merge":
        if payload.get("sha") != config["oid"] or payload.get("merge_method") not in ("merge", "squash", "rebase"):
            raise ValueError("Unexpected owned merge precondition")
        state.setdefault("merges", []).append(payload)
        return {"merged": True, "sha": config.get("mergeOid", "c" * 40)}
    raise ValueError("Unowned write endpoint or method")


def review_thread_node(thread_id, config, state):
    resolved = state.get("threads", {}).get(thread_id, thread_id == "PRRT_old")
    permitted = config.get("threadPermission", True)
    return {"id": thread_id, "path": "owned.txt", "line": 7, "isResolved": resolved,
            "isOutdated": thread_id == "PRRT_old",
            "viewerCanResolve": permitted and not resolved, "viewerCanUnresolve": permitted and resolved,
            "comments": {"nodes": [{"fullDatabaseId": "9007199254740993", "author": {"login": "owned-reviewer"}}]}}


def review_threads(payload, config, state):
    owner, name = config["repository"].split("/")
    document = payload["query"].lstrip()
    variables = payload["variables"]
    if not os.environ.get("GH_TOKEN", "").startswith("owned-token-"):
        raise ValueError("Unpinned conversation request")
    viewer = {"id": f"U_{acting_account_id(config)}", "login": acting_account(config)}
    if document.startswith("query KhronosReviewThread("):
        thread_id = variables.get("id")
        if thread_id not in ("PRRT_open", "PRRT_old") or variables != {"id": thread_id}:
            raise ValueError("Unowned conversation target")
        node = review_thread_node(thread_id, config, state)
        node["pullRequest"] = {"number": 1, "headRefOid": config["oid"], "baseRefOid": config["oid"],
                               "baseRefName": "main", "repository": {"nameWithOwner": config["repository"]}}
        return {"data": {"viewer": viewer, "node": node}}
    cursor = variables.get("after")
    if (not document.startswith("query KhronosReviewThreads(")
            or variables != {"owner": owner, "name": name, "number": 1, "first": 20, "after": cursor}
            or cursor not in (None, "owned-next")):
        raise ValueError("Unowned conversation query")
    thread = review_thread_node("PRRT_open" if cursor is None else "PRRT_old", config, state)
    return {"data": {"viewer": viewer,
                     "repository": {"nameWithOwner": config["repository"], "pullRequest": {
                         "number": 1, "headRefOid": config["oid"], "reviewThreads": {
                             "pageInfo": {"hasNextPage": cursor is None, "endCursor": "owned-next" if cursor is None else None},
                             "nodes": [thread]}}}}}


def change_thread(payload, config, state):
    document = payload["query"].lstrip()
    resolve = document.startswith("mutation KhronosResolveThread(")
    action = "resolveReviewThread" if resolve else "unresolveReviewThread"
    thread_id = payload["variables"].get("id")
    if (not (resolve or document.startswith("mutation KhronosReopenThread("))
            or f"{action}(input: {{threadId: $id}})" not in document
            or payload["variables"] != {"id": thread_id} or thread_id not in ("PRRT_open", "PRRT_old")
            or not os.environ.get("GH_TOKEN", "").startswith("owned-token-")):
        raise ValueError("Unowned conversation mutation")
    current = review_thread_node(thread_id, config, state)
    if not current["viewerCanResolve" if resolve else "viewerCanUnresolve"]:
        raise ValueError("Conversation permission or starting state does not match")
    state.setdefault("threads", {})[thread_id] = resolve
    return {"data": {action: {"thread": {"id": thread_id, "isResolved": resolve}}}}


def pull_commits(payload, config):
    owner, name = config["repository"].split("/")
    variables = payload["variables"]
    cursor = variables.get("after")
    if (not payload["query"].lstrip().startswith("query KhronosPullCommits(")
            or variables != {"owner": owner, "name": name, "number": 1, "first": 25, "after": cursor}
            or cursor not in (None, "owned-commit-cursor")
            or not os.environ.get("GH_TOKEN", "").startswith("owned-token-")):
        raise ValueError("Unowned commit connection query")
    second = cursor is not None
    oid = config["oid"] if second else config["firstCommit"]
    return {"data": {"viewer": {"id": "U_owned", "login": acting_account(config)},
        "repository": {"id": "R_owned", "nameWithOwner": config["repository"],
        "pullRequest": {"id": "PR_owned", "number": 1, "baseRefOid": config["baseOid"],
            "headRefOid": config.get("movedHead", config["oid"]), "commits": {
                "totalCount": 2, "pageInfo": {"hasNextPage": not second, "endCursor": "owned-last" if second else "owned-commit-cursor"},
                "nodes": [{"commit": {"oid": oid, "messageHeadline": "Owned second commit" if second else "Owned first commit",
                    "committedDate": "2026-01-02T03:04:05Z", "author": {"name": "Fixture"}}}],
            }}}}}


def main(argv):
    gate = Path(os.environ["KHRONOS_NATIVE_HOSTING_GATE"])
    config = json.loads((gate / "config.json").read_text())
    if argv == ["auth", "token", "--hostname", "github.com"]:
        if not (config.get("allowWrites") or config.get("allowDiscovery") or config.get("allowForks")
                or config.get("allowThreads") or config.get("incomingSuggestion") or config.get("allowPullCommitLists") or config.get("issueEdit")):
            raise ValueError("Fixture authentication is disabled")
        print("owned-token-" + config.get("actor", "owned-author"))
        return
    include = len(argv) == 9 and argv[4] == "GET" and argv[-1] == "--include"
    if include:
        argv = argv[:-1]
    if len(argv) not in (8, 10) or argv[:4] != ["api", "--hostname", "github.com", "--method"] or argv[5:7] != ["-H", "Accept: application/vnd.github+json"]:
        raise ValueError("Only an explicit owned API request is allowed")
    method, endpoint = argv[4], argv[7]
    with_input = len(argv) == 10 and argv[8:] == ["--input", "-"]
    graphql = method == "POST" and endpoint == "graphql" and with_input and (config.get("allowThreads") or config.get("allowPullCommitLists") or config.get("issueEdit"))
    writing = (method in ("POST", "PUT") or (method == "PATCH" and config.get("allowPullState"))) and endpoint != "graphql" and with_input and (config.get("allowWrites") or config.get("allowForks"))
    if not (writing or graphql) and (method != "GET" or len(argv) != 8):
        raise ValueError("Unowned write request")
    payload = None
    if writing or graphql:
        raw = sys.stdin.buffer.read(1024 * 1024 + 1)
        if len(raw) > 1024 * 1024:
            raise ValueError("Owned fixture payload limit exceeded")
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise ValueError("Owned fixture requires an object body")
    with (gate / "requests.jsonl").open("a") as output:
        output.write(json.dumps({"endpoint": endpoint, "cwd": os.getcwd(), "method": method,
                                 "payload": payload, "actor": acting_account(config), "pid": os.getpid()}) + "\n")
    if include and endpoint.startswith("repos/") and config.get("readFailure") in ("sso", "limit"):
        if config["readFailure"] == "sso":
            print("HTTP/2.0 403 Forbidden\nX-GitHub-SSO: required; url=owned-private-link\n")
        else:
            print("HTTP/2.0 429 Too Many Requests\nRetry-After: 120\n")
        print("owned-private-body")
        raise SystemExit(1)
    (gate / "started").write_text(str(os.getpid()))
    while (gate / "hold").exists() and (writing or not config.get("holdWritesOnly")):
        time.sleep(.02)
    if graphql:
        state_path = gate / "write-state.json"
        state = json.loads(state_path.read_text()) if state_path.exists() else {}
        if config.get("issueEdit"):
            issue = {"title": "Original title", "body": "Full description", "viewerCanUpdate": True,
                     "id": "I_owned", "number": 1, "updatedAt": "2026-01-02T03:04:05Z",
                     "repository": {"id": "R_owned", "nameWithOwner": config["repository"]}} | state
            if payload["query"].lstrip().startswith("query KhronosIssueDraft(") and payload["variables"] == {"id": "I_owned"}:
                result = {"data": {"viewer": {"id": "U_owned", "login": acting_account(config)}, "node": issue}}
            elif payload["query"].lstrip().startswith("mutation KhronosEditIssue("):
                fields = payload["variables"]["input"]
                if fields.get("id") != "I_owned" or set(fields) not in ({"id", "title"}, {"id", "body"}):
                    raise ValueError("Only a reviewed one-field edit is expected")
                issue.update(fields)
                state_path.write_text(json.dumps(issue))
                if config.get("loseIssueReply"):
                    raise OSError("Owned acknowledgment lost after issue edit")
                result = {"data": {"updateIssue": {"issue": issue}}}
            else:
                raise ValueError("Unexpected issue operation")
        elif config.get("allowPullCommitLists") and payload["query"].lstrip().startswith("query KhronosPullCommits("):
            result = pull_commits(payload, config)
        elif payload["query"].lstrip().startswith("mutation "):
            if not config.get("allowThreadWrites"):
                raise ValueError("Fixture conversation writes are disabled")
            result = change_thread(payload, config, state)
            state_path.write_text(json.dumps(state))
        else:
            result = review_threads(payload, config, state)
    elif writing:
        state_path = gate / "write-state.json"
        state = json.loads(state_path.read_text()) if state_path.exists() else {}
        result = write_response(method, endpoint, payload, config, state)
        state_path.write_text(json.dumps(state))
        if config.get("uncertainAfterWrite"):
            raise OSError("Owned private diagnostic after applied write")
    else:
        state_path = gate / "write-state.json"
        state = json.loads(state_path.read_text()) if state_path.exists() else {}
        result = response(endpoint, config, state)
        if config.get("flipActorAfterBaseRead") and endpoint.endswith("/branches/" + config.get("baseBranch", "main")):
            config["actor"] = "owned-other-account"
            config.pop("flipActorAfterBaseRead")
            (gate / "config.json").write_text(json.dumps(config))
    if include:
        print("HTTP/2.0 200 OK\nContent-Type: application/json\n")
    print(json.dumps(result))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except (ValueError, KeyError, OSError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
