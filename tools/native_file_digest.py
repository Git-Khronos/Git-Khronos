"""Streaming SHA-256 for native evidence, including Jammy's Python 3.10."""

from hashlib import sha256


def sha256_stream(stream):
    digest = sha256()
    for block in iter(lambda: stream.read(128 * 1024), b""):
        digest.update(block)
    return digest.hexdigest()
