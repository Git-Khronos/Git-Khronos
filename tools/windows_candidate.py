"""Private Windows NSIS handoff from the fixed project workflow on main."""
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
from project_signing import VERSION, package_signature

REPO = "Git-Khronos/Git-Khronos"
WORKFLOW = "windows-package-preflight.yml"
BASE = f"repos/{REPO}/actions"
MAX_SIZE = 128 * 1024**2
CACHE = Path("target/local-review/windows-signing")


def run(*args, data=None, timeout=120):
    return subprocess.check_output(args, input=data, timeout=timeout,
                                   stderr=subprocess.PIPE if args[:2] == ("openssl", "req") else None)


def github_read(path):
    # Keep the one-time recipient alive across transient network failures.
    # Never retry dispatch, decrypt, or sign. Validate the final response as usual.
    for delay in (2, 5, 10, 20, 40, 60, None):
        try:
            return run("gh", "api", "--hostname", "github.com", "--allow-escape-sequences", path)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if delay is None:
                raise
            print(f"GitHub read interrupted; retrying in {delay}s", file=sys.stderr, flush=True)
            time.sleep(delay)


def api(path):
    return json.loads(github_read(f"{BASE}/{path}"))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(path):
    require(not path.is_symlink() and path.is_file() and 0 < path.stat().st_size <= MAX_SIZE,
            f"Missing or invalid {path.name}")
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(chunk)
    return sha.hexdigest()


def dispatch(work):
    # This short-lived transport key never leaves the private temporary directory.
    cert = run("openssl", "req", "-x509", "-newkey", "rsa:3072", "-nodes",
               "-subj", "/CN=Git Khronos delivery", "-days", "1", "-outform", "DER",
               "-keyout", work / "delivery.key")
    inputs = {"install_rehearsal": "true", "delivery_certificate": base64.b64encode(cert).decode()}
    url = run("gh", "workflow", "run", WORKFLOW, "--ref", "main", "-R", f"github.com/{REPO}",
              "--json", data=json.dumps(inputs).encode()).decode().strip()
    match = re.fullmatch(rf"https://github.com/{REPO}/actions/runs/([1-9][0-9]+)", url)
    require(match, "No unique run URL returned; check gh version and workflow permissions")
    print(f"Waiting for Windows build: {url}", flush=True)
    return int(match[1])


def checked_run(run_id, source, wait):
    deadline = time.monotonic() + 4500
    while True:
        job = api(f"runs/{run_id}")
        require(job["id"] == run_id and job["repository"]["full_name"] == REPO and
                job["head_repository"]["full_name"] == REPO and job["head_sha"] == source and
                job["head_branch"] == "main" and job["event"] == "workflow_dispatch" and
                job["path"] == f".github/workflows/{WORKFLOW}" and job["run_attempt"] == 1,
                "Unexpected repository, workflow, source or attempt")
        if job["status"] == "completed":
            require(job["conclusion"] == "success", "Windows build or inspection failed")
            return
        require(wait and time.monotonic() < deadline, "Windows inspection has not completed")
        time.sleep(30)


def artifact_info(run_id):
    artifacts = api(f"runs/{run_id}/artifacts")
    require(artifacts["total_count"] == 1, "Expected a single Windows review artifact")
    item, = artifacts["artifacts"]
    require(item["name"] == f"windows-review-{run_id}-1" and not item["expired"] and
            type(item["id"]) is int and 0 < item["size_in_bytes"] <= MAX_SIZE and
            re.fullmatch("sha256:[0-9a-f]{64}", item["digest"]), "Invalid or expired Windows artifact")
    return item


def inspect(archive, item, source, run_id, filename):
    require("sha256:" + digest(archive) == item["digest"], "GitHub artifact checksum mismatch")
    with zipfile.ZipFile(archive) as bundle:
        require(sorted(bundle.namelist()) == ["inspection.json", "windows.cms"] and
                0 < bundle.getinfo("inspection.json").file_size <= 65536 and
                0 < bundle.getinfo("windows.cms").file_size <= MAX_SIZE, "Unexpected Windows review contents")
        record = json.loads(bundle.read("inspection.json"))
    require(record["source"] == source and record["run"] == str(run_id) and record["attempt"] == "1"
            and record["installer"] == filename and re.fullmatch("[0-9A-F]{64}", record["sha256"])
            and record["inputs"]["git-khronos.exe"] == record["applicationInputSha256"],
            "Inspection identity mismatch")
    installed = record.get("installedWorkflow")
    require(isinstance(installed, dict)
            and installed.get("check") == "shortcut-open-selective-stage-uninstall-v1"
            and installed.get("installerSha256") == record["sha256"]
            and installed.get("executableSha256") == record["applicationInputSha256"]
            and re.fullmatch("[0-9A-F]{64}", installed.get("launchReceiptSha256", "")),
            "Installed workflow evidence missing or mismatched")
    run("node", "tools/check-windows-bundle.mjs", data=json.dumps(record).encode())
    return record["sha256"].lower()


def candidate():
    source = run("git", "rev-parse", "HEAD").decode().strip()
    require(re.fullmatch("[a-f0-9]{40}", source) and
            not run("git", "status", "--porcelain", "--untracked-files=normal").strip(),
            "Use a clean checkout of the reviewed main commit")
    version = json.loads(Path("apps/desktop/src-tauri/tauri.conf.json").read_text())["version"]
    require(re.fullmatch(VERSION, version), "Expected a stable version")
    filename = f"Git Khronos_{version}_x64-setup.exe"
    parent = CACHE
    parent.mkdir(parents=True, mode=0o700, exist_ok=True)
    folder = parent / source
    require(not folder.is_symlink(), "Unexpected linked signing directory")
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        work = Path(tmp)
        fresh = not folder.exists()
        if fresh:
            require(json.loads(github_read(f"repos/{REPO}/commits/main"))["sha"] == source,
                    "Checkout must match GitHub main before requesting a Windows build")
            run_id = dispatch(work)
            staged = work / "candidate"
            staged.mkdir(mode=0o700)
            (staged / "run").write_text(str(run_id))
        else:
            staged = folder
            run_id = int((folder / "run").read_text())
        checked_run(run_id, source, fresh)
        item = artifact_info(run_id)
        archive = staged / "delivery.zip"
        if fresh:
            archive.write_bytes(github_read(f"{BASE}/artifacts/{item['id']}/zip"))
        expected = inspect(archive, item, source, run_id, filename)
        package = staged / filename
        if fresh:
            with zipfile.ZipFile(archive) as bundle:
                run("openssl", "cms", "-decrypt", "-binary", "-inform", "DER", "-inkey",
                    work / "delivery.key", "-out", package, data=bundle.read("windows.cms"))
        require(digest(package) == expected, "Installer differs from the inspected build")
        require(run("git", "rev-parse", "HEAD").decode().strip() == source and
                not run("git", "status", "--porcelain").strip(), "Checkout changed during preparation")
        if fresh:
            staged.rename(folder)
    print(f"Verified Windows build {run_id} at {source}: {folder / filename}", flush=True)
    return folder / filename, expected


if __name__ == "__main__":
    try:
        require(sys.argv[1:] in (["prepare"], ["sign"]), "Expected prepare or sign")
        if sys.argv[1] == "sign":
            require(sys.stdin.isatty(), "Run task sign -- windows in a terminal")
        package, approved = candidate()
        if sys.argv[1] == "sign":
            package_signature("windows", package, approved)
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError, zipfile.BadZipFile) as error:
        sys.exit(f"Windows handoff stopped: {error}")
