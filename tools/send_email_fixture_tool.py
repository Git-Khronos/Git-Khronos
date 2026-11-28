"""Locate the system Git mail executable for owned transport tests."""
import os
from pathlib import Path
import shutil
import subprocess


def send_email_tool():
    def executable(candidate):
        return candidate.is_absolute() and candidate.is_file() and os.access(candidate, os.X_OK)

    override = os.environ.get("GIT_KHRONOS_TEST_SEND_EMAIL")
    if override is not None:
        candidate = Path(override)
        if executable(candidate):
            return candidate
        raise SystemExit("GIT_KHRONOS_TEST_SEND_EMAIL must be an absolute git-send-email executable.")

    try:
        git_exec = subprocess.check_output(
            ["git", "--exec-path"], text=True, timeout=5, stderr=subprocess.DEVNULL,
        ).strip()
        candidate = Path(git_exec) / "git-send-email"
        if executable(candidate):
            return candidate
    except (OSError, subprocess.SubprocessError):
        pass
    if located := shutil.which("git-send-email"):
        candidate = Path(located).resolve()
        if executable(candidate):
            return candidate
    raise SystemExit("git-send-email was not found. Install Git's mail tool or set GIT_KHRONOS_TEST_SEND_EMAIL to an extracted executable.")
