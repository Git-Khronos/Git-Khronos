from hashlib import sha256
from io import BytesIO
import unittest

from native_file_digest import sha256_stream


class NativeFileDigestTest(unittest.TestCase):
    def test_hashes_all_bytes_after_the_current_offset(self):
        payload = bytes(range(256)) * 1400
        stream = BytesIO(b"prefix" + payload)
        stream.seek(len(b"prefix"))
        self.assertEqual(sha256_stream(stream), sha256(payload).hexdigest())
        self.assertEqual(sha256_stream(stream), sha256(b"").hexdigest())
