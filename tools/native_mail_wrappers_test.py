"""Guard the isolated mail wrappers before creating fixtures or launching Bubblewrap."""

from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


@unittest.skipUnless(
    sys.platform == "linux" and shutil.which("bash") and shutil.which("realpath"),
    "requires Linux, Bash and realpath",
)
class PackagedMailWrapperTests(unittest.TestCase):
    wrappers = ("test-packaged-smtp.sh", "test-packaged-system-sendmail.sh")

    def test_bad_inputs_fail_before_launching_the_harness(self):
        tools = Path(__file__).resolve().parent
        with tempfile.TemporaryDirectory(prefix="gk-mail-wrapper-") as temp:
            root = Path(temp)
            archive = root / "candidate.deb"
            archive.touch()
            helper = root / "git-send-email"
            helper.touch(mode=0o700)
            good_shape = "1" * 64
            cases = (
                (archive, "not-a-sha", root, helper, "Expected a 64-digit SHA-256"),
                (root, good_shape, root, helper, "Expected a regular Debian archive"),
                (archive, good_shape, archive, helper, "Expected a writable evidence directory"),
                (archive, good_shape, root, root, "Expected a regular executable named git-send-email"),
                (archive, good_shape, root, helper, "Use an owned evidence directory"),
            )
            for wrapper in self.wrappers:
                for candidate, checksum, evidence, executable, expected in cases:
                    with self.subTest(wrapper=wrapper, expected=expected):
                        result = subprocess.run(
                            ["bash", str(tools / wrapper), str(candidate), checksum, str(evidence), str(executable)],
                            capture_output=True, text=True, timeout=10, check=False,
                        )
                        self.assertEqual(result.returncode, 2, result.stderr)
                        self.assertIn(expected, result.stderr)
                        self.assertCountEqual(root.iterdir(), [archive, helper])
