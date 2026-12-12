#!/usr/bin/env python3
"""Compare Debian envelopes, tar payload manifests and embedded ELF sections."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

ELF_PATH = "usr/bin/git-khronos"
SECTION = re.compile(
    r"^\s*\[\s*([1-9][0-9]*)\]\s+(\S+)\s+(\S+)\s+[0-9a-fA-F]+\s+"
    r"([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+", re.MULTILINE,
)


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def command(args):
    return subprocess.check_output(args)


def compressed_members(package):
    members = {}
    with package.open("rb") as file:
        if file.read(8) != b"!<arch>\n":
            raise ValueError("Invalid Debian ar container")
        archive_size = package.stat().st_size
        while header := file.read(60):
            if len(header) != 60 or header[-2:] != b"`\n":
                raise ValueError("Invalid Debian ar member header")
            member = header[:16].decode("ascii").strip().removesuffix("/")
            if not member or member in members:
                raise ValueError(f"Invalid or duplicate Debian archive member: {member!r}")
            fields = {
                "mtime": int(header[16:28]), "uid": int(header[28:34]),
                "gid": int(header[34:40]), "mode": int(header[40:48], 8),
                "size": int(header[48:58]),
            }
            length = fields["size"]
            if length < 0 or file.tell() + length + (length % 2) > archive_size:
                raise ValueError(f"Truncated Debian archive member: {member}")
            content = hashlib.sha256()
            remaining = length
            while remaining:
                chunk = file.read(min(remaining, 1024 * 1024))
                content.update(chunk)
                remaining -= len(chunk)
            fields["sha256"] = content.hexdigest()
            members[member] = fields
            if length % 2 and file.read(1) != b"\n":
                raise ValueError(f"Invalid Debian archive padding: {member}")
    if not members:
        raise ValueError("Empty Debian archive")
    return members


def tar_manifest(package, section, elf=None):
    if section not in ("--ctrl-tarfile", "--fsys-tarfile"):
        raise ValueError("Invalid archive section")
    entries = {}
    order = []
    with subprocess.Popen(["dpkg-deb", section, package], stdout=subprocess.PIPE) as proc:
        with tarfile.open(fileobj=proc.stdout, mode="r|*") as archive:
            for info in archive:
                name = info.name.removeprefix("./")
                if name in entries:
                    raise ValueError(f"Duplicate tar entry: {name}")
                fields = {
                    "type": info.type.decode("ascii"), "mode": info.mode, "uid": info.uid,
                    "gid": info.gid, "user": info.uname, "group": info.gname,
                    "mtime": info.mtime, "size": info.size, "linkTarget": info.linkname,
                    "pax": info.pax_headers, "device": [info.devmajor, info.devminor],
                }
                if info.isfile():
                    content = archive.extractfile(info)
                    if elf is not None and name == ELF_PATH:
                        # Write only the one known regular-file payload to a
                        # fixed private path; never extract package pathnames.
                        with elf.open("xb") as binary:
                            while chunk := content.read(1024 * 1024):
                                binary.write(chunk)
                        fields["sha256"] = digest(elf)
                    else:
                        fields["sha256"] = hashlib.file_digest(content, "sha256").hexdigest()
                entries[name] = fields
                order.append(name)
        # Read through the tar padding so dpkg-deb can finish cleanly.
        while proc.stdout.read(1024 * 1024):
            pass
        if proc.wait() != 0:
            raise ValueError(f"Could not read {section} from {package}")
    return {"entries": entries, "order": order}


def elf_manifest(binary):
    if not binary.is_file():
        raise ValueError(f"Debian package does not contain {ELF_PATH}")
    size = binary.stat().st_size
    headers = command(["readelf", "--wide", "--section-headers", binary]).decode("ascii", "replace")
    sections = {}
    with binary.open("rb") as raw:
        for index, name, kind, offset, length in SECTION.findall(headers):
            offset, length = int(offset, 16), int(length, 16)
            section_digest = None
            if kind != "NOBITS":
                if offset + length > size:
                    raise ValueError(f"Section {name} extends past executable")
                raw.seek(offset)
                section_digest = hashlib.sha256(raw.read(length)).hexdigest()
            sections[f"{index}:{name}"] = {"type": kind, "offset": offset, "size": length, "sha256": section_digest}
    if not sections:
        raise ValueError("Could not read ELF sections")
    build_id = re.search(rb"Build ID: ([0-9a-f]+)", command(["readelf", "-n", binary]))
    return {"sha256": digest(binary), "size": size,
            "buildId": build_id[1].decode("ascii") if build_id else None, "sections": sections}



def manifest(package):
    package = package.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="gk-deb-compare-") as directory:
        elf = Path(directory) / "elf"
        envelope = compressed_members(package)
        control = tar_manifest(package, "--ctrl-tarfile")
        data = tar_manifest(package, "--fsys-tarfile", elf)
        sections = elf_manifest(elf)
    return {
        "path": str(package), "sha256": digest(package), "size": package.stat().st_size,
        "envelope": envelope, "control": control, "data": data, "elf": sections,
    }


def fields_differ(left, right):
    changed = {}
    for name in sorted(left.keys() | right.keys()):
        if left.get(name) == right.get(name):
            continue
        if name not in left or name not in right:
            changed[name] = {"present": [name in left, name in right]}
        else:
            changed[name] = {key: [left[name].get(key), right[name].get(key)] for key in
                             sorted(left[name].keys() | right[name].keys())
                             if left[name].get(key) != right[name].get(key)}
    return changed


def compare(left, right):
    result = {
        "archivesIdentical": left["sha256"] == right["sha256"],
        "compressedMembers": fields_differ(left["envelope"], right["envelope"]),
        "elfIdentical": left["elf"]["sha256"] == right["elf"]["sha256"],
        "elfBuildIds": [left["elf"]["buildId"], right["elf"]["buildId"]],
        "elfSections": fields_differ(left["elf"]["sections"], right["elf"]["sections"]),
    }
    for section in ("control", "data"):
        result[section] = {
            "tarOrderIdentical": left[section]["order"] == right[section]["order"],
            "entries": fields_differ(left[section]["entries"], right[section]["entries"]),
        }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    left, right = manifest(args.first), manifest(args.second)
    result = {"builds": [left, right], "comparison": compare(left, right)}
    with args.output.open("x", encoding="utf-8") as file:
        json.dump(result, file, indent=2)
        file.write("\n")


if __name__ == "__main__":
    main()
