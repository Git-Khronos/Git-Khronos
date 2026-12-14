"""Hash the data members of a trusted Debian build without extracting or running it."""

import hashlib
import json
import sys
import tarfile


def payload_hashes(stream):
    files = {}
    with tarfile.open(fileobj=stream, mode="r|") as archive:
        for entry in archive:
            if entry.isdir():
                continue
            if (not entry.isfile() or not entry.name.startswith("./") or entry.name[1:] in files
                    or not 0 < entry.size <= 128 * 1024 * 1024 or len(files) >= 128):
                raise ValueError("Unexpected Debian payload member")
            digest = hashlib.sha256()
            with archive.extractfile(entry) as member:
                while chunk := member.read(1024 * 1024):
                    digest.update(chunk)
            files[entry.name[1:]] = {"bytes": str(entry.size), "sha256": digest.hexdigest()}
    return files


if __name__ == "__main__":
    print(json.dumps(payload_hashes(sys.stdin.buffer)))
