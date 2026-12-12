"""Linux fixture process lifetime, independent of how quickly PID 1 reaps children."""
from pathlib import Path


def process_identity(pid):
    try:
        # Fields following the command begin at field 3 (state).
        fields = Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()
    except (FileNotFoundError, ProcessLookupError):
        return None
    return None if fields[0] in ("Z", "X") else fields[19]
