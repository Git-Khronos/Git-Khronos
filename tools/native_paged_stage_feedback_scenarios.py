"""Sample trusted stage/unstage actions amid paged and virtualized Changes."""
import hashlib
import json

from native_interaction_performance import observe_action


FILE_COUNT = 2003
REPEATS = 6
NAMES = [f'file-{index:04d}.txt' for index in range(FILE_COUNT)]
EARLY = (NAMES[1], NAMES[0])
LATE = (NAMES[-2], NAMES[-1])
EVEN = set(NAMES[::2])
ALL = set(NAMES)
UNCHANGED = ('control.txt', '.gitignore', 'untouched.ignored')
PAGER = '.change-loader button'
ACTIVITY = 'button.activity-status'


def parse_z(value):
    return [entry for entry in value.split('\0') if entry]


class PagedIndexFixture:
    def __init__(self, fixtures, suffix):
        self.repo = fixtures.root / f'owned-paged-index-{suffix}'
        self.repo.mkdir()
        self.git = lambda *args, **kwargs: fixtures.git(
            self.repo, '--no-optional-locks', *args, **kwargs)
        self.git('init', '-q', '-b', 'main')
        for path in NAMES:
            (self.repo / path).write_text('recorded contents\n')
        (self.repo / '.gitignore').write_text('untouched.ignored\n')
        (self.repo / 'control.txt').write_text('tracked control\n')
        self.git('add', '--all')
        self.git('commit', '-qm', 'Owned paged fixture')
        self.base = self.index()
        self.head = self.git('rev-parse', 'HEAD')
        self.refs = self.git('show-ref')
        for path in NAMES:
            (self.repo / path).write_text('modified contents\n')
        (self.repo / 'untouched.ignored').write_text('ignored control\n')
        self.dirty = self.git('hash-object', '--stdin', input=b'modified contents\n')
        self.worktree = self.hash_worktree()
        self.reset_stage_pattern()

    def index(self):
        rows = [entry.rsplit('\t', 1) for entry in parse_z(self.git('ls-files', '--stage', '-z'))]
        assert len(rows) == len({path for _, path in rows})
        return {path: tuple(fields.split()) for fields, path in rows}

    def hash_worktree(self):
        digest = hashlib.sha256()
        for path in sorted([*NAMES, *UNCHANGED]):
            digest.update(path.encode() + b'\0')
            digest.update(hashlib.sha256((self.repo / path).read_bytes()).digest())
        return digest.hexdigest()

    def reset_stage_pattern(self):
        self.git('reset', '-q', 'HEAD')
        self.git('add', '--pathspec-from-file=-', '--pathspec-file-nul',
                 input=b''.join(name.encode() + b'\0' for name in sorted(EVEN)))
        self.verify(EVEN)

    def verify(self, staged):
        expected = {path: (mode, self.dirty if path in staged else oid, stage)
                    for path, (mode, oid, stage) in self.base.items()}
        assert self.index() == expected
        assert set(parse_z(self.git('diff', '--cached', '--name-only', '-z', 'HEAD'))) == staged
        assert set(parse_z(self.git('diff', '--name-only', '-z'))) == ALL - staged
        assert self.git('rev-parse', 'HEAD') == self.head and self.git('show-ref') == self.refs
        assert not self.git('ls-files', '--others', '--exclude-standard')
        assert self.hash_worktree() == self.worktree


def counts(driver, staged):
    driver.wait(f"""return document.querySelector('.staged-section .file-section-toggle')
      ?.textContent.trim() === 'Staged Files ({staged})'
      && document.querySelector('.unstaged-section .file-section-toggle')
      ?.textContent.trim() === 'Unstaged Files ({FILE_COUNT - staged})';""")


def admit_all(driver):
    for admitted in (1000, 2000):
        label = f'Show 1,000 more files · {admitted} of {FILE_COUNT}'
        driver.wait(f"""const button = document.querySelector({json.dumps(PAGER)});
          return button?.getAttribute('aria-disabled') !== 'true'
            && button?.textContent.trim() === {json.dumps(label)};""")
        driver.activate_visible_by_key(PAGER, label)
    driver.wait(f'return !document.querySelector({json.dumps(PAGER)})')


def visit_edge(driver, section, path, *, late):
    list_id = f'#{section}-files-list'
    heading = f'.{section}-section .file-section-toggle'
    if not driver.script('return !!document.querySelector(arguments[0])', list_id):
        driver.activate_visible_by_key(heading)
    assert driver.script("""const list = document.querySelector(arguments[0]); list.focus();
      return document.activeElement === list && list.scrollHeight > list.clientHeight;""", list_id)
    driver.key('\ue010' if late else '\ue011')  # End / Home
    selector = f'{list_id} button[data-stage-path="{path}"]'
    boxes = driver.wait(f"""
      const list = document.querySelector({json.dumps(list_id)}), button = document.querySelector({json.dumps(selector)});
      if (!button || document.activeElement !== list) return null;
      const view = list.getBoundingClientRect(), box = button.getBoundingClientRect();
      const hit = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
      return button.contains(hit) ? {{offset: list.scrollTop, total: list.scrollHeight, viewport: list.clientHeight,
        withinList: box.top >= view.top && box.bottom <= view.bottom}} : null;
    """)
    assert boxes['withinList'] and bool(boxes['offset'] > 0) == late, boxes
    return selector, boxes


def sample(driver, selector, confirmation):
    result = f'{ACTIVITY}[aria-label="Open Activity Logs: {confirmation}"]'
    assert not driver.script('return !!document.querySelector(arguments[0])', result)
    return observe_action(driver, event='click', target=selector,
                          feedback=[ACTIVITY + '.running', None], result=[result, None],
                          act=lambda: driver.click_performance_target(selector))


def paged_stage_feedback(driver, fixtures, report):
    from native_acceptance import open_ui

    single = PagedIndexFixture(fixtures, 'single')
    bulk = PagedIndexFixture(fixtures, 'bulk')
    evidence = report['pagedStageFeedback'] = {'dirtyCount': FILE_COUNT, 'single': [], 'bulk': [],
                                               'canonicalParityCounts': [len(EVEN), FILE_COUNT - len(EVEN)]}
    for repeat in range(REPEATS):
        if repeat:
            single.reset_stage_pattern()
        open_ui(driver, single.repo)
        counts(driver, len(EVEN))
        assert not driver.script("return !!document.querySelector('[data-stage-path=\"file-2002.txt\"]')")
        if driver.script('return !!document.querySelector(arguments[0])', PAGER):
            admit_all(driver)
        current = set(EVEN)
        for label, (stage, unstage) in (('home', EARLY), ('end', LATE)):
            for operation, section, path, confirmation in (
                ('stage', 'unstaged', stage, 'File staged'),
                ('unstage', 'staged', unstage, 'File unstaged'),
            ):
                target, geometry = visit_edge(driver, section, path, late=label == 'end')
                timing = sample(driver, target, confirmation)
                (current.add if operation == 'stage' else current.remove)(path)
                counts(driver, len(current))
                single.verify(current)
                evidence['single'].append({'repeat': repeat + 1, 'position': label, 'operation': operation,
                                           'path': path, 'viewport': geometry, 'timing': timing})
        assert len(current) == len(EVEN)
    report['scenarios'].append('native-paged-index-single-stage-and-unstage-at-home-and-end')

    for repeat in range(REPEATS):
        if repeat:
            bulk.reset_stage_pattern()
        bulk_id = open_ui(driver, bulk.repo)
        counts(driver, len(EVEN))
        reviewed = set(EVEN)
        for operation, selector, confirmation, expected in (
            ('stageAll', 'button[aria-label="Stage all changes"]', 'All changes staged', ALL),
            ('unstageAll', '.staged-section .file-section-title > button', 'All changes unstaged', set()),
        ):
            counts(driver, len(reviewed))
            bulk.verify(reviewed)
            label = driver.wait(f"""const b = document.querySelector({json.dumps(PAGER)});
              return b?.textContent.includes('Show 1,000 more files') ? b.textContent.trim() : null;""")
            assert '1000 of 2003' in label, label
            assert not driver.script("return !!document.querySelector('[data-stage-path=\"file-2002.txt\"]')")
            driver.script("document.querySelector(arguments[0])?.scrollIntoView({block:'center'})", selector)
            timing = sample(driver, selector, confirmation)
            counts(driver, len(expected))
            bulk.verify(expected)
            reviewed = expected
            evidence['bulk'].append({'repeat': repeat + 1, 'operation': operation, 'timing': timing,
                                     'preflightLoadedScope': label, 'verifiedChangedCount': FILE_COUNT})
    report['scenarios'].append('native-paged-index-whole-index-stage-and-unstage-includes-unloaded-paths')
    return bulk.repo, bulk_id
