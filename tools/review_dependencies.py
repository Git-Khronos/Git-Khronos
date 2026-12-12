"""Offline review-dependency prototype. One provider/account snapshot per stdin."""
import json
import re
import sys
from collections import defaultdict

MAX_ITEMS = 256


def identifier(value):
    if type(value) is not int or not 0 < value < 2**64:
        raise ValueError('Missing or invalid provider identity')
    return value


def rows(value):
    if not isinstance(value, list) or len(value) > MAX_ITEMS or not all(isinstance(v, dict) for v in value):
        raise ValueError('Expected a bounded list of records')
    return value


def ref(value):
    name, sha = value['ref'], value['sha']
    if not isinstance(name, str) or not name or not re.fullmatch('[a-f0-9]{40}|[a-f0-9]{64}', sha):
        raise ValueError('Missing ref or full commit identity')
    return identifier(value['repo']['id']), name, sha


def github(snapshot):
    """Only GET /repos/{owner}/{repo}/stacks/{number} declares this membership."""
    repository = identifier(snapshot['repository'])
    stack = snapshot.get('stack')
    if stack is None or snapshot.get('complete') is not True:
        return set(), set(), {'stack unavailable or incomplete'}
    if identifier(stack['number']) != identifier(snapshot['number']) or stack['open'] is not True:
        return set(), set(), {'stack changed or inactive'}
    base = stack['base']['ref']
    heads, bases, identities = {}, {}, set()
    for pull in rows(stack['pull_requests']):
        key = f"{repository}#{identifier(pull['number'])}"
        identity = identifier(pull['id'])
        head, target = ref(pull['head']), ref(pull['base'])
        if (key in bases or identity in identities or head[:2] in heads or target[0] != repository
                or head[0] != repository or head[1] == base or pull['state'] != 'open'):
            return set(), set(), {'ambiguous or unsupported stack membership'}
        heads[head[:2]] = (key, head[2])
        bases[key] = target
        identities.add(identity)

    edges, roots = set(), 0
    for child, target in bases.items():
        if target[1] == base:
            roots += 1
            continue
        parent = heads.get(target[:2])
        if not parent or parent[1] != target[2]:
            return set(bases), set(), {'unresolved or moved stack base'}
        edges.add((child, parent[0]))
    if not bases or roots > 1 or len({parent for _, parent in edges}) != len(edges):
        return set(bases), set(), {'not a single stack chain'}
    return set(bases), edges, set()


def gitlab(snapshot):
    """Read only the explicit blockers returned for each selected target."""
    ids, keys, edges, gaps, queried = {}, {}, set(), set(), set()

    def register(mr):
        key = f"{identifier(mr['project_id'])}!{identifier(mr['iid'])}"
        identity = identifier(mr['id'])
        if ids.setdefault(key, identity) != identity or keys.setdefault(identity, key) != key:
            raise ValueError('Conflicting merge request identities')
        return key

    for page in rows(snapshot['requests']):
        target = register(page['target'])
        if target in queried:
            raise ValueError('Duplicate dependency snapshot')
        queried.add(target)
        if page.get('complete') is not True:
            gaps.add(f'{target}: incomplete blocker list')
            continue
        for record in rows(page['blocks']):
            blocker = record.get('blocking_merge_request')
            if blocker is None:
                gaps.add(f'{target}: unavailable blocker')
            else:
                edges.add((target, register(blocker)))
    for key in ids.keys() - queried:
        gaps.add(f'{key}: blockers not inspected')
    return set(ids), edges, gaps


def discover(snapshot):
    provider = snapshot['provider']
    parser = {'github': github, 'gitlab': gitlab}[provider]
    nodes, edges, gaps = parser(snapshot)
    if max(len(nodes), len(edges)) > MAX_ITEMS:
        raise ValueError('Review graph too large')
    dependencies = defaultdict(set)
    for child, parent in edges:
        dependencies[child].add(parent)

    # A vertex on a cycle can reach itself. No traversal order is a merge order.
    cycles = []
    for node in sorted(nodes):
        pending, seen = list(dependencies[node]), set()
        while pending:
            current = pending.pop()
            if current == node:
                cycles.append(node)
                break
            if current not in seen:
                seen.add(current)
                pending.extend(dependencies[current])
    if cycles:
        gaps.add('cyclic dependencies')
        edges.clear()
    return dict(provider=provider, members=sorted(nodes), dependencies=sorted(edges),
                cycleMembers=cycles, unresolved=sorted(gaps))


if __name__ == '__main__':
    data = sys.stdin.buffer.read(1_048_577)
    try:
        if len(data) > 1_048_576:
            raise ValueError()
        print(json.dumps(discover(json.loads(data)), indent=2))
    except (ValueError, KeyError, TypeError, RecursionError):
        sys.exit('Invalid or conflicting provider snapshot; no dependencies published.')
