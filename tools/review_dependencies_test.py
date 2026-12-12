import unittest

from review_dependencies import discover


def pull(number, source, target, repo=8):
    def branch(name):
        return dict(ref=name, repo=dict(id=repo), sha=name[0] * 40)

    return dict(id=100 + number, number=number, head=branch(source),
                base=branch(target), state='open')


def stack(*pulls):
    return dict(provider='github', repository=8, number=3, complete=True, stack=dict(
        number=3, open=True, base=dict(ref='default'), pull_requests=list(pulls)))


def page(target, *blockers):
    return dict(target=target, complete=True, blocks=[
        dict(blocking_merge_request=blocker) if blocker else {} for blocker in blockers])


def graph(*pages):
    return discover(dict(provider='gitlab', requests=list(pages)))


class StackTests(unittest.TestCase):
    def test_only_declared_membership_gives_links_in_either_order(self):
        bottom, top = pull(31, 'alpha', 'default'), pull(12, 'beta', 'alpha')
        for pair in [(top, bottom), (bottom, top)]:
            data = stack(*pair)
            self.assertEqual(discover(data)['dependencies'], [('8#12', '8#31')])
            data['stack'] = None
            data['pull_requests'] = list(pair)
            self.assertFalse(discover(data)['dependencies'])

    def test_unstable_and_ambiguous_stacks_have_no_links(self):
        bottom, top = pull(31, 'alpha', 'default'), pull(12, 'beta', 'alpha')
        snapshot = stack(bottom, top)
        for data in [snapshot | dict(complete=False), snapshot | dict(repository=9),
                     snapshot | dict(number=4), stack(top), stack(bottom, top, top),
                     stack(bottom, top, pull(5, 'alpha', 'beta')),
                     stack(bottom, top, pull(5, 'charlie', 'alpha', 99))]:
            result = discover(data)
            self.assertFalse(result['dependencies'])
            self.assertTrue(result['unresolved'])
        top['base']['sha'] = 'f' * 40
        self.assertFalse(discover(snapshot)['dependencies'])

    def test_cyclic_stack_never_yields_a_chain(self):
        result = discover(stack(pull(1, 'alpha', 'beta'), pull(2, 'beta', 'alpha')))
        self.assertEqual(result['cycleMembers'], ['8#1', '8#2'])
        self.assertFalse(result['dependencies'])


class BlockTests(unittest.TestCase):
    a = dict(project_id=3, iid=7, id=9007199254740993)
    b = dict(project_id=4, iid=7, id=9007199254740994)
    c = dict(project_id=3, iid=8, id=9007199254740995)

    def test_cross_project_multiple_dependencies_not_transitive_links(self):
        result = graph(page(self.a, self.b, self.b, self.c), page(self.b, self.c), page(self.c))
        self.assertEqual(result['dependencies'], [('3!7', '3!8'), ('3!7', '4!7'), ('4!7', '3!8')])
        self.assertFalse(result['unresolved'])
        result = graph(page(self.a, self.b), page(self.b, self.c))
        self.assertNotIn(('3!7', '3!8'), result['dependencies'])
        self.assertIn('3!8: blockers not inspected', result['unresolved'])

    def test_hidden_and_incomplete_are_not_absence(self):
        data = page(self.a, self.b, None)
        result = graph(data)
        self.assertIn('3!7: unavailable blocker', result['unresolved'])
        self.assertEqual(result['dependencies'], [('3!7', '4!7')])
        self.assertFalse(graph(data | dict(complete=False))['dependencies'])
        self.assertFalse(graph(page(self.a))['unresolved'])

    def test_conflicting_target_or_identity_refused(self):
        for changed in [self.a | dict(id=45), self.a | dict(iid=8), self.a | dict(iid=True)]:
            with self.assertRaises(ValueError):
                graph(page(self.a, changed))

    def test_cycles_and_self_loops_distinguish_noncyclic_dependents(self):
        result = graph(page(self.a, self.b), page(self.b, self.c), page(self.c, self.b))
        self.assertEqual(result['cycleMembers'], ['3!8', '4!7'])
        self.assertFalse(result['dependencies'])
        self.assertEqual(graph(page(self.a, self.a))['cycleMembers'], ['3!7'])


if __name__ == '__main__':
    unittest.main()
