from hashlib import sha256
import os
from pathlib import Path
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
        paths = [identity.BINARY, *identity.SOURCE_FILES, *identity.CATALOGS,
                 '/usr/share/icons/hicolor/32x32/apps/git-khronos.png']
        for name in paths:
            mode = '-rwxr-xr-x' if name == identity.BINARY else '-rw-r--r--'
            rows.append(f'file\t{name}\t{self.digest}\t{mode}')
        self.query = '\n'.join(rows)

    def verify(self, phase):
        return identity.verify(self.archive, self.digest, phase, self.root)

    def test_digest_checked_before_invoking_rpm(self):
        self.archive.write_bytes(b'other package')
        with patch.object(identity, 'rpm') as query, self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
            self.verify('archive')
        query.assert_not_called()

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

    def test_same_version_different_header_or_payload_is_not_an_installed_match(self):
        for digest in (self.header, self.payload):
            other = self.query.replace(digest, 'c' * 64)
            with patch.object(identity, 'rpm', side_effect=[self.query, other]), \
                    self.assertRaisesRegex(ValueError, 'metadata does not match'):
                self.verify('installed')

    def test_removal_requires_both_database_and_filesystem_absence(self):
        for packages, remains in [('git-khronos\n', False), ('rpm\n', True)]:
            with patch.object(identity, 'rpm', side_effect=[self.query, packages]), \
                    patch('os.path.lexists', return_value=remains), self.assertRaises(ValueError):
                self.verify('removed')
