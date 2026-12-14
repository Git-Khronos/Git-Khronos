"""Publish bounded diagnostics from known native harness output files only."""

import argparse
import json
from pathlib import Path

MAX_RUNS = 32
MAX_TOTAL = 32 * 1024 * 1024
MAX_TEXT = 1024 * 1024
MAX_IMAGE = 4 * 1024 * 1024
DIAGNOSTICS = (
    "report.json", "progress.json", "failure.png", "driver.log", "desktop.png",
)
RUNTIME = ("abi-runtime.json", "installed-launch.log", "removal.log", "renderer-recovery.log")
TRUNCATION = b"\n--- native CI diagnostic clipped ---\n"


def stage(source, destination, runtime=None):
    if source.is_symlink() or (not source.is_dir() and (source.exists() or runtime is None)):
        raise ValueError("Expected the native diagnostic root directory")
    destination.mkdir(parents=True, exist_ok=False)
    candidates = []
    directories = sorted(
        (path for path in (source.iterdir() if source.is_dir() else ()) if path.is_dir() and not path.is_symlink()
         and path.name.rsplit("-", 1)[-1].isascii() and path.name.rsplit("-", 1)[-1].isdigit()),
        key=lambda path: int(path.name.rsplit("-", 1)[-1]), reverse=True,
    )
    if runtime is not None and runtime.is_dir() and not runtime.is_symlink():
        candidates.extend((runtime / name, Path("runtime") / name) for name in RUNTIME)
    candidates.extend((run / name, Path(run.name) / name) for run in directories[:MAX_RUNS] for name in DIAGNOSTICS)

    files = []
    remaining = MAX_TOTAL
    for path, relative in candidates:
        if not path.is_file() or path.is_symlink():
            continue
        entry = {"file": str(relative)}
        with path.open("rb") as stream:
            size = stream.seek(0, 2)
            entry["originalBytes"] = size
            image = path.suffix == ".png"
            limit = min(MAX_IMAGE if image else MAX_TEXT, remaining)
            if (image and size > limit) or limit < len(TRUNCATION) + 2:
                files.append({**entry, "stagedBytes": 0, "disposition": "budget"})
                continue
            stream.seek(0)
            target = destination / relative
            if size > limit:
                capacity = limit - len(TRUNCATION)
                head = stream.read(capacity // 3)
                stream.seek(size - (capacity - len(head)))
                data = head + TRUNCATION + stream.read(capacity - len(head))
                # A clipped report is not valid JSON; it must not be consumed as a report.
                target = target.with_name(target.name + ".clipped.txt")
                disposition = "clipped"
            else:
                data = stream.read(size)
                disposition = "complete"
        target.parent.mkdir(exist_ok=True)
        target.write_bytes(data)
        remaining -= len(data)
        files.append({**entry, "stagedBytes": len(data), "disposition": disposition})
    if not any(item["stagedBytes"] for item in files):
        raise ValueError("No native diagnostics were staged")
    manifest = {
        "payloadBytes": MAX_TOTAL - remaining,
        "maxPayloadBytes": MAX_TOTAL,
        "skippedRunDirectories": max(len(directories) - MAX_RUNS, 0),
        "files": files,
    }
    (destination / "diagnostics.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--runtime-dir", type=Path)
    args = parser.parse_args()
    stage(args.source, args.destination, args.runtime_dir)
