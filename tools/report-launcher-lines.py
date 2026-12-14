"""Builder only: replay the current trusted LLD invocation, never a downloaded artifact.

Line tables are observations, not proof of authorship. Never attribute a
whole object to one crate or use missing line records to exclude notices.
"""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def replay(directory, report, temp):
    # LLD response files control the linker. Only run this on our own
    # freshly produced --reproduce archive, in the isolated build job.
    with tarfile.open(directory / 'link.tar', 'r:') as archive:
        names = set()
        for member in archive:
            if (not member.isfile() or not member.name.startswith('link/')
                    or '..' in Path(member.name).parts or member.name in names):
                raise ValueError('Unexpected LLD reproduction member')
            names.add(member.name)
        archive.extractall(temp, filter='data')
    root = temp / 'link'
    args = (root / 'response.txt').read_text().splitlines()
    output, = [line[3:] for line in args if line.startswith('-o ')]
    if not re.fullmatch(r'\w+', output) or args.count('--strip-all') != 1:
        raise ValueError('Unexpected LLD output or strip mode')
    sysroot = subprocess.check_output(['rustc', '--print', 'sysroot'], text=True).strip()
    linker = Path(sysroot) / 'lib/rustlib/x86_64-unknown-linux-gnu/bin/gcc-ld/ld.lld'
    subprocess.run([linker, '@response.txt'], cwd=root, check=True)
    binary = root / output
    if digest(binary) != report['executableSha256']:
        raise ValueError('LLD replay did not reproduce the original executable')
    args.remove('--strip-all')
    (root / 'lines.rsp').write_text('\n'.join(args) + '\n')
    binary.unlink()
    subprocess.run([linker, '@lines.rsp'], cwd=root, check=True)
    headers = subprocess.check_output(['readelf', '-SW', binary], text=True)
    match = re.search(r'\]\s+\.text\s+PROGBITS\s+(\w+)\s+(\w+)\s+(\w+)', headers)
    start, offset, size = (int(field, 16) for field in match.groups())
    text = binary.read_bytes()[offset:offset + size]
    section = report['section']
    if (start != section['start'] or size != section['size']
            or hashlib.sha256(text).hexdigest() != section['sha256']):
        raise ValueError('Line table replay changed executable text')
    return binary


def remaining(report):
    known = {line for kind in ('toolchain', 'startup') for row in report[kind] for line in row['lines']}
    return [row for row in report['ranges'] if row['packageId'] is None and row['line'] not in known]


def addresses(rows):
    for row in rows:
        for address in range(row['start'], row['start'] + row['size']):
            yield address


def summarize(rows, lines):
    counts = dict(single=0, inline=0, unknown=0)
    missing = 0
    files = set()
    line = next(lines, '')
    for row in rows:
        before = counts['unknown']
        for address in addresses([row]):
            if not line.startswith('0x') or int(line, 16) != address:
                raise ValueError('Missing or reordered address')
            depth = 0
            line = next(lines, '')
            while line and not line.startswith('0x'):
                # Ignore line zero, object names, and file-only guesses.
                match = re.fullmatch(r'(.+\.rs):[1-9]\d*(?: \(discriminator \d+\))?', line.strip())
                if match:
                    files.add(match[1])
                    depth += 1
                line = next(lines, '')
            counts['unknown' if not depth else 'single' if depth == 1 else 'inline'] += 1
        if counts['unknown'] - before == row['size']:
            missing += 1
    if line or not files:
        raise ValueError('Unexpected address or no Rust line evidence')
    return dict(bytes=counts, rangesWithoutLines=missing), files


def collect(directory):
    report = json.loads((directory / 'report.json').read_bytes())
    rows = remaining(report)
    if sum(row['size'] for row in rows) > 2 * 1024 * 1024:
        raise ValueError('Review expanded launcher coverage before replay')
    with tempfile.TemporaryDirectory(dir=directory) as work:
        binary = replay(directory, report, Path(work))
        with tempfile.TemporaryFile(mode='w+') as queries:
            queries.writelines(f'{address:x}\n' for address in addresses(rows))
            queries.seek(0)
            with subprocess.Popen(['addr2line', '-ia', '-e', binary], stdin=queries,
                                  stdout=subprocess.PIPE, text=True) as process:
                try:
                    summary, files = summarize(rows, process.stdout)
                except BaseException:
                    process.kill()
                    raise
                if process.wait():
                    raise ValueError('Failed to read launcher line tables')
    # Never publish this private file. The inventory checker resolves paths
    # against the build's Cargo identities and emits only sanitized fields.
    return dict(**summary, files=sorted(files), reportSha256=digest(directory / 'report.json'))


if __name__ == '__main__':
    print(json.dumps(collect(Path(sys.argv[1]).resolve())))
