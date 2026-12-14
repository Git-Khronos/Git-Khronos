"""Read-only Fedora x86-64 checks for a trusted Git Khronos RPM in an owned guest."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile


PACKAGE = 'git-khronos'
BINARY = '/usr/bin/git-khronos'
DESKTOP = '/usr/share/applications/Git Khronos.desktop'
DOC = '/usr/share/doc/git-khronos/'
ICONS = '/usr/share/icons/hicolor/'
SOURCE_FILES = {
    BINARY: 'target/release/git-khronos',
    DESKTOP: 'packaging/linux/git-khronos.desktop.hbs',
    '/usr/share/licenses/git-khronos/LICENSE': 'LICENSE',
    DOC + 'THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
    DOC + 'frontend-dependency-notices.txt.gz': 'target/package-assets/frontend-dependency-notices.txt.gz',
    DOC + 'rust-dependency-notices.json.gz': 'target/package-assets/rust-dependency-notices.json.gz',
    ICONS + '32x32/apps/git-khronos.png': 'apps/desktop/src-tauri/icons/32x32.png',
    ICONS + '128x128/apps/git-khronos.png': 'apps/desktop/src-tauri/icons/128x128.png',
    ICONS + '256x256@2/apps/git-khronos.png': 'apps/desktop/src-tauri/icons/128x128@2x.png',
}
GIT = '(git-core >= 2.39 and /usr/bin/git)'
REQUIRES = {GIT, 'libssl.so.3()(64bit)', 'libcrypto.so.3()(64bit)',
            'libgtk-3.so.0()(64bit)', 'libwebkit2gtk-4.1.so.0()(64bit)'}
QUERY = (r'%{NEVRA}\t%{FILEDIGESTALGO}\t%{PAYLOADSHA256}\t%{SHA256HEADER}\n'
         r'[require\t%{REQUIRENAME}\t%{REQUIREFLAGS:depflags}\t%{REQUIREVERSION}\n]'
         r'[file\t%{FILENAMES}\t%{FILEDIGESTS}\t%{FILEMODES:perms}\n]')


def rpm(*args):
    result = subprocess.check_output(['rpm', *args], text=True, env={**os.environ, 'LC_ALL': 'C'})
    # Some RPM query-format errors print a diagnostic but exit successfully.
    if not result.strip():
        raise ValueError('RPM query returned no records')
    return result


def inspect_header(text, source):
    identity, *rows = text.splitlines()
    nevra, algorithm, payload, header = identity.split('\t')
    if not re.fullmatch(r'git-khronos-0:[0-9]+\.[0-9]+\.[0-9]+-[0-9]+\.x86_64', nevra):
        raise ValueError(f'Unexpected package identity: {nevra}')
    if algorithm != '8' or not all(re.fullmatch('[a-f0-9]{64}', digest) for digest in (payload, header)):
        raise ValueError('Expected SHA-256 file, header and payload digests')
    files = {}
    requirements = []
    for row in rows:
        kind, name, value, detail = row.split('\t')
        if kind == 'require':
            if re.match(r'git-core\s', name):
                raise ValueError('Literal versioned Git requirement instead of a rich dependency')
            requirements.append((name, value, detail))
        elif kind == 'file':
            if name in files or not re.fullmatch('[a-f0-9]{64}', value):
                raise ValueError(f'Duplicate path or invalid file digest: {name}')
            if detail != ('-rwxr-xr-x' if name == BINARY else '-rw-r--r--'):
                raise ValueError(f'Unexpected file mode: {name}')
            files[name] = value
        else:
            raise ValueError('Unexpected RPM query row')
    missing = REQUIRES - {name for name, flags, version in requirements if not flags and not version}
    if missing:
        raise ValueError(f'Missing RPM requirements: {sorted(missing)}')
    if files.keys() != SOURCE_FILES.keys():
        raise ValueError('Unexpected RPM file inventory')
    for name, relative in SOURCE_FILES.items():
        data = (source / relative).read_bytes()
        if name == BINARY:
            # Tauri changes only the bundle kind between the release link
            # and the RPM. Never rewrite the retained build output.
            marker = b'__TAURI_BUNDLE_TYPE_VAR_UNK'
            bundled = b'__TAURI_BUNDLE_TYPE_VAR_RPM'
            if data.count(marker) != 1 or bundled in data:
                raise ValueError('Expected a single unpatched bundle marker in the release executable')
            data = data.replace(marker, bundled, 1)
        if sha256(data).hexdigest() != files[name]:
            raise ValueError(f'RPM differs from source: {name}')
    return dict(nevra=nevra, headerSha256=header, payloadSha256=payload, requirements=sorted(requirements), files=files)


def check_members(stream, files):
    remaining = {'.' + name: digest for name, digest in files.items()}
    with tarfile.open(fileobj=stream, mode='r:') as payload:
        for member in payload:
            if member.name not in remaining or not member.isfile():
                raise ValueError(f'Unexpected RPM payload member: {member.name}')
            with payload.extractfile(member) as content:
                digest = sha256()
                while chunk := content.read(1024 * 1024):
                    digest.update(chunk)
                if digest.hexdigest() != remaining.pop(member.name):
                    raise ValueError(f'RPM payload file differs from header: {member.name}')
    if remaining:
        raise ValueError(f'Missing RPM payload files: {sorted(remaining)}')


def verify_payload(archive, files):
    # A successful header query alone does not prove that the payload is intact.
    # Keep diagnostics out of the JSON receipt and never install or extract paths.
    result = subprocess.run(['rpmkeys', '--checksig', '--verbose', archive], stdout=subprocess.PIPE, text=True)
    if result.returncode:
        print(result.stdout, file=sys.stderr)
        result.check_returncode()
    with archive.open('rb') as source, tempfile.TemporaryFile() as stream:
        subprocess.run(['rpm2archive', '-n', '-'], stdin=source, stdout=stream, check=True)
        stream.seek(0)
        check_members(stream, files)


def verify_launcher(pid, expected):
    """Check the mapped window's process, not just the file left on disk."""
    if pid <= 0:
        raise ValueError('Expected a positive launcher PID')
    exe = Path('/proc') / str(pid) / 'exe'
    if exe.readlink() != Path(BINARY):
        raise ValueError('Launcher PID does not run the installed application')
    with exe.open('rb') as binary:
        digest = sha256(binary.read()).hexdigest()
        observed = os.fstat(binary.fileno())
        if not all(os.path.samestat(observed, path.stat()) for path in (Path(BINARY), exe)):
            raise ValueError('Launcher executable changed during verification')
    if digest != expected:
        raise ValueError('Launcher executable differs from the RPM')
    return {'pid': pid, 'executableSha256': digest}


def verify(archive, expected, phase, source, launcher_pid=None):
    if launcher_pid is not None and phase != 'installed':
        raise ValueError('Launcher PID requires the installed phase')
    data = archive.read_bytes()
    if sha256(data).hexdigest() != expected:
        raise ValueError('RPM SHA-256 mismatch')
    # Query only the bytes just hashed. No installation or scriptlet execution.
    with tempfile.TemporaryDirectory() as work:
        copy = Path(work) / 'candidate.rpm'
        copy.write_bytes(data)
        header = inspect_header(rpm('-qp', '--qf', QUERY, str(copy)), source)
        verify_payload(copy, header['files'])
    if phase == 'installed':
        if inspect_header(rpm('-q', '--qf', QUERY, PACKAGE), source) != header:
            raise ValueError('Installed RPM metadata does not match the candidate')
        subprocess.run(['rpm', '-V', '--noscripts', PACKAGE], check=True, stdout=sys.stderr)
        for name, digest in header['files'].items():
            if sha256(Path(name).read_bytes()).hexdigest() != digest:
                raise ValueError(f'Installed file mismatch: {name}')
        if launcher_pid is not None:
            header['launcher'] = verify_launcher(launcher_pid, header['files'][BINARY])
    elif phase == 'removed':
        if PACKAGE in rpm('-qa', '--qf', r'%{NAME}\n').splitlines():
            raise ValueError('Git Khronos is still installed')
        for name in header['files']:
            if os.path.lexists(name):
                raise ValueError(f'File remains after removal: {name}')
    elif phase != 'archive':
        raise ValueError('Unknown verification phase')
    return dict(archiveSha256=expected, phase=phase, **header)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('sha256')
    parser.add_argument('phase', choices=['archive', 'installed', 'removed'])
    parser.add_argument('--build-root', type=Path, default=Path(__file__).resolve().parents[1],
                        help='Source tree with the generated icons and notice catalogs for this exact RPM')
    parser.add_argument('--launcher-pid', type=int, help='PID of the mapped desktop window (installed phase only)')
    args = parser.parse_args()
    print(json.dumps(verify(args.archive, args.sha256, args.phase, args.build_root, args.launcher_pid), indent=2))
