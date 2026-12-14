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
    # Jammy builders also run this with Python 3.10.
    result = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(block)
    return result.hexdigest()


def launcher_inputs(directory, report, root, args, output, rows):
    """Bind the unassigned ranges to direct rustc inputs, not inferred authors."""
    messages = directory / 'artifacts.jsonl'
    original = directory / 'final.map'
    if digest(messages) != report['messagesSha256'] or digest(original) != report['mapSha256']:
        raise ValueError('Changed Cargo or map evidence')
    records = map(json.loads, messages.read_bytes().splitlines())
    target, = [r for r in records if r.get('target', {}).get('kind') == ['bin']]
    binary = Path(target['executable'])
    if (target['fresh'] or binary.name.replace('-', '_') != output
            or binary.parent.name != 'release' or digest(binary) != report['executableSha256']):
        raise ValueError('Unexpected launcher output')

    # LLD rewrites absolute input paths relative to the reproduction root.
    # Compare both maps before the second (unstripped) invocation replaces it.
    source = original.read_text().splitlines()
    replayed = (root / 'final.map').read_text().splitlines()
    objects = {}
    for row in rows:
        index = row['line'] - 1
        start, lma, size, align, item = source[index].split(maxsplit=4)
        path, section = item.split(':(', 1)
        obj = Path(path)
        if (not obj.is_absolute() or '..' in obj.parts or obj.name != row['object']
                or not obj.name.startswith(output + '.') or not obj.name.endswith('.rcgu.o')
                or not section.startswith('.text') or not section.endswith(')')
                or int(start, 16) != row['start'] or int(size, 16) != row['size']):
            raise ValueError('Unexpected launcher map input')
        name = obj.relative_to('/').as_posix()
        if replayed[index].split(maxsplit=4) != [start, lma, size, align, name + ':(' + section]:
            raise ValueError('Launcher map replay mismatch')
        if name not in objects:
            unit = obj.parent
            if (unit.name != 'out' or not re.fullmatch('[a-f0-9]{16}', unit.parent.name)
                    or unit.parents[2] != binary.parent / 'build'
                    or not (unit / output).samefile(binary)
                    or args.count(name) != 1 or not (root / name).is_file()):
                raise ValueError('Unverified launcher compilation unit')
            objects[name] = dict(inputSha256=digest(root / name), ranges=0, size=0,
                                 rangesWithoutLines=0, bytesInRangesWithoutLines=0)
        row['input'] = objects[name]
        objects[name]['ranges'] += 1
        objects[name]['size'] += row['size']
    return list(objects.values())


def replay(directory, report, temp, rows):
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
    inputs = launcher_inputs(directory, report, root, args, output, rows)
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
    return binary, inputs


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
            row['input']['rangesWithoutLines'] += 1
            row['input']['bytesInRangesWithoutLines'] += row['size']
    if line or not files:
        raise ValueError('Unexpected address or no Rust line evidence')
    return dict(bytes=counts, rangesWithoutLines=missing), files


def collect(directory):
    report = json.loads((directory / 'report.json').read_bytes())
    rows = remaining(report)
    if sum(row['size'] for row in rows) > 2 * 1024 * 1024:
        raise ValueError('Review expanded launcher coverage before replay')
    with tempfile.TemporaryDirectory(dir=directory) as work:
        binary, inputs = replay(directory, report, Path(work), rows)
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
    return dict(**summary, inputs=inputs, files=sorted(files), reportSha256=digest(directory / 'report.json'))


if __name__ == '__main__':
    print(json.dumps(collect(Path(sys.argv[1]).resolve())))
