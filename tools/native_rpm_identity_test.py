from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import native_rpm_identity as identity


class RpmIdentityTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.archive = self.root / 'candidate.rpm'
        self.archive.write_bytes(b'local package')
        self.digest = sha256(self.archive.read_bytes()).hexdigest()
        self.payload = 'a' * 64
        self.header = 'b' * 64
        rows = [f'git-khronos-0:0.2.0-1.x86_64\t8\t{self.payload}\t{self.header}']
        rows.extend(f'require\t{name}\t\t' for name in sorted(identity.REQUIRES))
        for relative in identity.SOURCE_FILES.values():
            path = self.root / relative
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(self.archive.read_bytes())
        self.link = self.root / 'target/release/git-khronos'
        self.link.write_bytes(b'prefix\0__TAURI_BUNDLE_TYPE_VAR_UNK\0suffix')
        bundled = sha256(b'prefix\0__TAURI_BUNDLE_TYPE_VAR_RPM\0suffix').hexdigest()
        self.icons = [f'/usr/share/icons/hicolor/{size}/apps/git-khronos.png'
                      for size in ('32x32', '128x128', '256x256@2')]
        paths = [identity.BINARY, identity.DESKTOP, '/usr/share/licenses/git-khronos/LICENSE',
                 identity.DOC + 'THIRD_PARTY_NOTICES.md', *self.icons,
                 identity.DOC + 'frontend-dependency-notices.txt.gz',
                 identity.DOC + 'rust-dependency-notices.json.gz']
        for name in paths:
            mode = '-rwxr-xr-x' if name == identity.BINARY else '-rw-r--r--'
            digest = bundled if name == identity.BINARY else self.digest
            rows.append(f'file\t{name}\t{digest}\t{mode}')
        self.query = '\n'.join(rows)

    def verify(self, phase):
        return identity.verify(self.archive, self.digest, phase, self.root)

    def test_digest_checked_before_invoking_rpm(self):
        self.archive.write_bytes(b'other package')
        with patch.object(identity, 'rpm') as query, self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
            self.verify('archive')
        query.assert_not_called()

    def test_payload_members_must_match_the_reviewed_files_exactly(self):
        def check(entries):
            stream = BytesIO()
            with tarfile.open(fileobj=stream, mode='w') as archive:
                for name, data in entries:
                    member = tarfile.TarInfo(name)
                    if data is None:
                        member.type = tarfile.SYMTYPE
                        member.linkname = 'other'
                        archive.addfile(member)
                    else:
                        member.size = len(data)
                        archive.addfile(member, BytesIO(data))
            stream.seek(0)
            identity.check_members(stream, {identity.BINARY: self.digest})

        good = ('.' + identity.BINARY, self.archive.read_bytes())
        check([good])
        for rows in ([], [good, good], [(good[0], None)], [(good[0], b'other')],
                     [good, ('./extra', good[1])], [(identity.BINARY, good[1])]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                check(rows)

    def test_bad_payload_digest_stops_before_conversion(self):
        failure = subprocess.CompletedProcess(['rpmkeys'], 1, stdout='bad payload digest')
        with patch.object(identity, 'rpm', return_value=self.query), \
                patch.object(subprocess, 'run', return_value=failure) as run, \
                patch('sys.stderr'), self.assertRaises(subprocess.CalledProcessError):
            self.verify('archive')
        run.assert_called_once()
        self.assertEqual(run.call_args.args[0][:2], ['rpmkeys', '--checksig'])

    def test_launcher_only_applies_to_installed_packages(self):
        for phase in ('archive', 'removed'):
            with self.assertRaisesRegex(ValueError, 'installed phase'):
                identity.verify(self.archive, self.digest, phase, self.root, os.getpid())
        with self.assertRaisesRegex(ValueError, 'positive launcher PID'):
            identity.verify_launcher(0, self.digest)

    @unittest.skipUnless(Path('/proc/self/exe').is_symlink(), 'requires Linux procfs')
    def test_live_launcher_requires_both_installed_path_and_exact_bytes(self):
        executable = Path('/proc/self/exe').readlink()
        digest = sha256(executable.read_bytes()).hexdigest()
        with self.assertRaisesRegex(ValueError, 'does not run'):
            identity.verify_launcher(os.getpid(), digest)
        with patch.object(identity, 'BINARY', str(executable)):
            with self.assertRaisesRegex(ValueError, 'differs from the RPM'):
                identity.verify_launcher(os.getpid(), self.digest)
            self.assertEqual(identity.verify_launcher(os.getpid(), digest),
                             {'pid': os.getpid(), 'executableSha256': digest})

    def test_real_requirement_shape_and_uri_launcher(self):
        record = identity.inspect_header(self.query, self.root)
        self.assertEqual(record['files'][identity.DESKTOP], self.digest)
        self.assertEqual(record['payloadSha256'], self.payload)
        for value in ('git-core >= 2.39', 'git-core', '(git-core >= 2.39 and /usr/bin/git)\t>=\t2.39'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                identity.inspect_header(self.query.replace(identity.GIT, value), self.root)
        (self.root / identity.SOURCE_FILES[identity.DESKTOP]).write_text('different launcher')
        with self.assertRaisesRegex(ValueError, 'differs from source'):
            identity.inspect_header(self.query, self.root)

    def test_missing_notice_and_duplicate_paths_fail(self):
        rows = self.query.splitlines()
        for changed in (rows + [rows[-1]], [row for row in rows if 'rust-dependency-notices' not in row]):
            with self.assertRaises(ValueError):
                identity.inspect_header('\n'.join(changed), self.root)

    def test_require_exact_launcher_icon_set(self):
        for icon in self.icons:
            missing = '\n'.join(row for row in self.query.splitlines() if icon not in row)
            for query in (missing, self.query.replace(icon, '/usr/share/icons/hicolor/16x16/apps/git-khronos.png')):
                with self.subTest(icon=icon), self.assertRaisesRegex(ValueError, 'inventory'):
                    identity.inspect_header(query, self.root)

    def test_only_the_bundle_kind_may_change_in_the_executable(self):
        source = self.link.read_bytes()
        identity.inspect_header(self.query, self.root)
        self.assertEqual(self.link.read_bytes(), source)
        for data in (source + source, source.replace(b'_UNK', b'_RPM'), source + b'__TAURI_BUNDLE_TYPE_VAR_RPM'):
            self.link.write_bytes(data)
            with self.assertRaisesRegex(ValueError, 'bundle marker'):
                identity.inspect_header(self.query, self.root)
        self.link.write_bytes(source + b'other change')
        with self.assertRaisesRegex(ValueError, 'differs from source'):
            identity.inspect_header(self.query, self.root)

    def test_generated_inputs_must_match_this_build(self):
        for path in [*self.icons, identity.DOC + 'frontend-dependency-notices.txt.gz',
                     identity.DOC + 'rust-dependency-notices.json.gz']:
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, 'differs from source'):
                other = self.query.replace(path + '\t' + self.digest, path + '\t' + self.payload)
                identity.inspect_header(other, self.root)

    def test_same_version_different_header_or_payload_is_not_an_installed_match(self):
        for digest in (self.header, self.payload):
            other = self.query.replace(digest, 'c' * 64)
            with patch.object(identity, 'verify_payload'), \
                    patch.object(identity, 'rpm', side_effect=[self.query, other]), \
                    self.assertRaisesRegex(ValueError, 'metadata does not match'):
                self.verify('installed')

    def test_removal_requires_both_database_and_filesystem_absence(self):
        for packages, remains in [('git-khronos\n', False), ('rpm\n', True)]:
            with patch.object(identity, 'verify_payload'), \
                    patch.object(identity, 'rpm', side_effect=[self.query, packages]), \
                    patch('os.path.lexists', return_value=remains), self.assertRaises(ValueError):
                self.verify('removed')
