#!/usr/bin/env python3
import argparse
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parent
SCI = Path('/media/vdb/beacon-work/sci/src')
WORDS = ('allocator', 'pub fn', 'error.OutOfMemory')
ENV = dict(os.environ, LC_ALL='C')
ENV.pop('RIPGREP_CONFIG_PATH', None)
CORPUS = ROOT / 'corpus'
RG = ['rg', '-F', '--color=never', '--no-heading', '--no-unicode']


def run(cmd, cwd, data=None, **kwargs):
    return subprocess.run(cmd, input=data, cwd=cwd, env=ENV, timeout=30, **kwargs)


def correctness(binaries, scratch):
    (scratch / 'tree/sub').mkdir(parents=True)
    cases = {
        'text': b'needle\nNeEdLe\nnot it\nneedle needle\n\nlast needle',
        'empty': b'',
        'binary': b'needle\x00data\nneedle\n',
        'binary-miss': b'data\x00\n',
        'late-nul': b'needle\n' + b'x' * 200000 + b'\x00needle\n',
        'long': b'x' * 65534 + b'needle' + b'y' * 190000 + b'\nNEEDLE',
        'literal': b'a.b\naxb\n-leading\n',
        'tree/sub/text': b'needle\n',
        'tree/.hidden': b'needle\n',
        'tree/miss': b'not it\n',
    }
    large = b'x' * (2 * 1024 * 1024) + b'needle needle\n'
    cases['large'] = large * 5 + b'last needle'
    cases['large-binary'] = cases['large'] + b'\x00needle'
    for name, data in cases.items():
        (scratch / name).write_bytes(data)
    (scratch / 'tree/link').symlink_to('sub', target_is_directory=True)
    (scratch / 'link-root').symlink_to('tree', target_is_directory=True)
    queries = [
        (['needle', 'text'], None), (['-ni', 'needle', 'text'], None),
        (['-Fnc', 'needle', 'text', 'long', 'empty'], None),
        (['-n', 'needle', 'long'], None), (['-in', 'needle', 'long'], None),
        (['needle', 'empty'], None), (['x', 'text'], None),
        (['a.b', 'literal'], None), (['--', '-leading', 'literal'], None),
        (['needle', 'binary'], None), (['needle', 'binary-miss'], None),
        (['-c', 'needle', 'binary'], None),
        (['-n', 'needle'], cases['text']), (['-inc', 'NEEDLE', '-'], cases['text']),
        (['needle'], cases['binary']), (['needle', 'text', '-'], cases['text']),
        (['-r', 'needle', 'tree'], None), (['-r', 'needle', 'link-root/'], None),
        (['needle', 'absent'], None), (['needle', 'text', 'absent'], None),
        (['needle', 'tree'], None),
    ]
    for binary in binaries:
        for args, data in queries:
            expected = run(['grep', '-F', *args], scratch, data, capture_output=True)
            actual = run([binary, *args], scratch, data, capture_output=True)
            assert actual.returncode == expected.returncode, (binary, args, actual, expected)
            left, right = actual.stdout, expected.stdout
            if '-r' in args:
                left, right = sorted(left.splitlines()), sorted(right.splitlines())
            assert left == right, (binary, args, len(left), len(right))
            stderr = actual.stderr.replace(b'sagrep:', b'grep:', 1)
            if stderr.startswith(b'Binary file ') and stderr.endswith(b' matches\n'):
                name = stderr[len(b'Binary file '):-len(b' matches\n')]
                stderr = b'grep: ' + name + b': binary file matches\n'
            assert stderr == expected.stderr, (binary, args, actual.stderr, expected.stderr)
        for args, data, status, error in [
            (['', 'text'], None, 2, b'empty pattern'),
            (['-q', 'needle'], None, 2, b'unsupported option'),
            ([], None, 2, b'usage:'),
            (['needle', 'late-nul'], None, 0, b'Binary file late-nul matches\n'),
            (['needle'], cases['late-nul'], 0, b'Binary file (standard input) matches\n'),
        ]:
            result = run([binary, *args], scratch, data, capture_output=True)
            assert result.returncode == status and result.stdout in (b"", b"needle\n") and error in result.stderr, (binary, args, result)
        print(f'{binary.name}: {len(queries)} small grep comparisons and 5 specification cases passed', flush=True)
        for options, pattern, paths, data in [
            (['-n'], 'needle', ['text'], None),
            (['-ni'], 'needle', ['text', 'long'], None),
            (['-c'], 'needle', ['text', 'long'], None),
            (['-n'], 'needle', [], cases['text']),
            (['-n'], 'needle', ['empty'], None),
            (['-n'], 'a.b', ['literal'], None),
            (['-n'], '-leading', ['literal'], None),
        ]:
            commands = [[binary], ['grep', '-F'], RG]
            if len(paths) > 1:
                commands[-1] = [*RG, '-j1']
            outputs = [run([*cmd, *options, '--', pattern, *paths], scratch, data, capture_output=True) for cmd in commands]
            assert len({(r.returncode, r.stdout, r.stderr) for r in outputs}) == 1, (binary, options, pattern, paths)
        print(f'{binary.name}: 7 byte-for-byte three-way small comparisons passed', flush=True)
        for word in WORDS:
            base = [[binary, '-Frn'], ['grep', '-Frn'], [*RG, '-n', '--hidden', '--no-ignore', '--with-filename'], [*RG, '-n', '--hidden', '--no-ignore', '--with-filename', '-j1']]
            outputs = [run([*cmd, '--', word, '.'], SCI, capture_output=True, check=True) for cmd in base]
            rows = [sorted(result.stdout.split(b'\n')) for result in outputs]
            assert all(row == rows[0] for row in rows) and all(not result.stderr for result in outputs), (binary, word, [len(row) for row in rows])
            print(f'{binary.name}: {word!r} sci src three-way sorted diff empty ({len(rows[0])-1} lines)', flush=True)
        for cwd, path, word in [(scratch, 'tree', 'needle'), (SCI, '.', 'allocator')]:
            commands = [[binary, '-Frl'], ['grep', '-Frl'], [*RG, '-l', '--hidden', '--no-ignore']]
            outputs = [run([*cmd, '--', word, path], cwd, capture_output=True, check=True) for cmd in commands]
            rows = [sorted(line.removeprefix(b'./') for line in result.stdout.split(b'\n')) for result in outputs]
            assert rows[0] == rows[1] == rows[2], (binary, cwd, '-l')
            commands = [[binary, '--files'], ['rg', '--files', '--hidden', '--no-ignore']]
            outputs = [run([*cmd, '--', path], cwd, capture_output=True, check=True) for cmd in commands]
            rows = [sorted(line.removeprefix(b'./') for line in result.stdout.split(b'\n')) for result in outputs]
            assert rows[0] == rows[1], (binary, cwd, '--files')
        print(f'{binary.name}: -l and --files sorted comparisons passed', flush=True)
        for options in ([], ['-c'], ['-n'], ['-i'], ['-l']):
            args = [*options, '--', 'needle', 'large']
            expected = run(['grep', '-F', *args], scratch, capture_output=True, check=True)
            result = run([binary, *args], scratch, capture_output=True, check=True)
            assert (result.stdout, result.stderr) == (expected.stdout, expected.stderr), (binary, options)
        binary_result = run([binary, '--', 'needle', 'large-binary'], scratch, capture_output=True, check=True)
        gnu_binary = run(['grep', '-F', '--', 'needle', 'large-binary'], scratch, capture_output=True, check=True)
        assert binary_result.stdout == gnu_binary.stdout and binary_result.stderr == b'Binary file large-binary matches\n'
        print(f'{binary.name}: large-file split, match order and late NUL passed', flush=True)


def bench(binaries, scratch, repeats, bgrep=None):
    tools = {binary.name: [binary, '-F'] for binary in binaries}
    tools['grep'] = ['grep', '-F']
    if shutil.which('rg'):
        tools['rg'] = RG
    if bgrep:
        version = run([bgrep, '--version'], ROOT, capture_output=True, check=True).stdout.decode().strip()
        if version.split()[:2] != ['bgrep', '0.1.7']:
            raise ValueError(f'expected bgrep 0.1.7, got {version!r}')
        print(version, flush=True)
        tools['bgrep'] = [bgrep, '-F', '--no-config', '--no-unicode', '--color=never', '--no-heading']
    for tool in ('grep', 'rg'):
        if tool in tools:
            print(run([tool, '--version'], ROOT, capture_output=True, check=True).stdout.decode().splitlines()[0], flush=True)
    cpu = next(line.split(':', 1)[1].strip() for line in Path('/proc/cpuinfo').read_text().splitlines() if line.startswith('model name'))
    print(f'{platform.machine()} {cpu}, {os.cpu_count()} logical CPUs, affinity {len(os.sched_getaffinity(0))}', flush=True)
    print(f'load before: {os.getloadavg()}', flush=True)
    print('| Corpus | Tool | Median wall (ms) | MB/s | wall / rg |', flush=True)
    print('|---|---|---:|---:|---:|', flush=True)

    def measure(label, size, cwd, arguments, file_list=False):
        commands = {name: [*(cmd[:1] if file_list else cmd), *arguments(name)]
                    for name, cmd in tools.items() if not (file_list and name == 'grep')}
        if label.startswith(('sci', '5000')) and 'rg' in tools:
            commands['rg -j1'] = [*(['rg'] if file_list else RG), '-j1', *arguments('rg -j1')]
        if not file_list:
            for binary in binaries:
                commands[f'{binary.name} -j1'] = ['env', 'SAGREP_THREADS=1', *commands[binary.name]]
        if bgrep:
            reference = run(commands[binaries[0].name], cwd, capture_output=True, check=True)
            candidate = run(commands['bgrep'], cwd, capture_output=True, check=True)
            if label.startswith(('sci', '5000')):
                def sorted_paths(output):
                    return sorted(line.removeprefix(b'./') for line in output.split(b'\n'))
                equal = sorted_paths(reference.stdout) == sorted_paths(candidate.stdout)
            else:
                equal = reference.stdout == candidate.stdout
            if not equal or reference.stderr != candidate.stderr:
                raise ValueError(f'{label}: bgrep and sagrep disagree on benchmark output')
        timings = {name: [] for name in commands}
        names = list(commands)
        for round_no in range(-1, repeats):
            offset = round_no % len(names)
            for name in names[offset:] + names[:offset]:
                start = time.perf_counter_ns()
                if timings[name] is None:
                    continue
                try:
                    result = run(commands[name], cwd, stdout=sink, stderr=subprocess.PIPE)
                except subprocess.TimeoutExpired:
                    print(f'{label} / {name}: timeout', flush=True)
                    timings[name] = None
                    continue
                elapsed = (time.perf_counter_ns() - start) / 1e9
                if result.returncode != 0:
                    print(f'{label} / {name}: exit {result.returncode} {result.stderr[:120]!r}', flush=True)
                    timings[name] = None
                    continue
                if round_no >= 0:
                    timings[name].append(elapsed)
        rg_time = statistics.median(timings['rg']) if timings.get('rg') else None
        for name in names:
            if not timings[name]:
                print(f'| {label} | {name} | — | — | — |', flush=True)
                continue
            median = statistics.median(timings[name])
            ratio = f'{median / rg_time:.2f}×' if rg_time else '—'
            throughput = f'{size / 1e6 / median:.1f}' if size else '—'
            print(f'| {label} | {name} | {median * 1000:.3f} | {throughput} | {ratio} |', flush=True)
        if bgrep and timings['bgrep'] and timings[binaries[0].name]:
            ratio = statistics.median(timings[binaries[0].name]) / statistics.median(timings['bgrep'])
            print(f'{label}: sagrep wall / bgrep = {ratio:.3f}×', flush=True)

    pattern = b'needle-xyz'
    miss = b'0123456789 lorem ipsum dolor sit amet, consectetur adipiscing elit. 1234567890'[:79].ljust(79) + b'\n'
    hit = pattern + miss[len(pattern):]
    files = [p for p in SCI.rglob('*') if not p.is_symlink() and p.is_file()]
    size = sum(p.stat().st_size for p in files)
    def recursive(tool):
        opts = ['--hidden', '--no-ignore', '--with-filename'] if tool in ('rg', 'rg -j1', 'bgrep') else ['-r']
        if tool in ('rg', 'bgrep'):
            opts.extend(['-j', '8'])
        return [*opts, '--', 'allocator', '.']

    tree = scratch / 'small-tree'
    line = b'static const struct allocator *shared_allocator;\n'
    small_size = 0
    for directory in range(100):
        folder = tree / f'dir-{directory:03d}'
        folder.mkdir(parents=True)
        for index in range(50):
            text = (line if index % 5 == 0 else miss) + miss * (index % 19 + 2)
            (folder / f'unit-{index:02d}.c').write_bytes(text)
            small_size += len(text)
    # A pipe drains all matches. GNU grep can optimize direct /dev/null output.
    with subprocess.Popen(['dd', 'of=/dev/null', 'bs=1M', 'status=none'], stdin=subprocess.PIPE) as drain:
        sink = drain.stdin
        try:
            filename = scratch / 'input.txt'
            for label, interval in [('100 MB low', 10000), ('100 MB high', 2)]:
                with filename.open('wb') as stream:
                    block = (hit + miss * (interval - 1)) * (10000 // interval)
                    for _ in range(125):
                        stream.write(block)
                assert filename.stat().st_size == 100_000_000
                measure(label, 100_000_000, scratch, lambda _: ['--', pattern.decode(), filename.name])
            measure('100 MB high / -c', 100_000_000, scratch, lambda _: ['-c', '--', pattern.decode(), filename.name])
            measure('100 MB high / -i', 100_000_000, scratch, lambda _: ['-i', '--', pattern.decode().upper(), filename.name])
            measure('sci src / -r', size, SCI, recursive)
            measure('5000 small files / -r', small_size, tree, recursive)
            measure('sci src / -l', 0, SCI, lambda tool: ['-l', *recursive(tool)])
            measure('sci src / --files', 0, SCI, lambda tool: [
                '--files', *(['--hidden', '--no-ignore'] if tool.startswith('rg') or tool == 'bgrep' else []),
                *(['-j8'] if tool in ('rg', 'bgrep') else []), '--', '.'], file_list=True)
        finally:
            sink.close()
        assert drain.wait() == 0
    print(f'sci src: {len(files)} files, {size} bytes', flush=True)
    print(f'load after: {os.getloadavg()}', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['check', 'bench', 'build-times'])
    parser.add_argument('binaries', type=Path, nargs='*', default=[ROOT / 'sagrep'])
    parser.add_argument('--repeats', type=int, default=7)
    parser.add_argument('--bgrep', type=lambda path: Path(path).resolve(), help='path to bgrep 0.1.7')
    args = parser.parse_args()
    if args.repeats < 5:
        parser.error('--repeats must be at least 5')
    if args.mode == 'build-times':
        for backend in ('llvm', 'asm'):
            timings = []
            for index in range(args.repeats + 1):
                start = time.perf_counter_ns()
                run(['sh', 'build.sh', backend], ROOT, capture_output=True, check=True)
                if index:
                    timings.append((time.perf_counter_ns() - start) / 1e6)
            print(f'{backend}: {statistics.median(timings):.2f} ms median', flush=True)
        return
    binaries = [p.resolve() for p in args.binaries]
    CORPUS.mkdir(exist_ok=True)
    if args.mode == 'check':
        with tempfile.TemporaryDirectory(prefix='check-', dir=CORPUS) as tmp:
            correctness(binaries, Path(tmp))
    else:
        with tempfile.TemporaryDirectory(prefix='bench-', dir=CORPUS) as tmp:
            bench(binaries, Path(tmp), args.repeats, args.bgrep)


if __name__ == '__main__':
    main()
