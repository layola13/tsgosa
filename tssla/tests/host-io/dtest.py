#!/usr/bin/env python3
# dense targeted: new vs base binary byte+rc+stderr, dense
# emit shapes (long lines, hit at line end, no trailing NL,
# multi-file prefix, -n/-i), plus interleaved A/B timing.
import hashlib, statistics, subprocess, time
from pathlib import Path

d = Path(__file__).resolve().parent
new, base = d / "sagrep", d / "sagrep-base"
work = d / "dtest-work"; work.mkdir(exist_ok=True)

def make(name, data):
    p = work / name
    if not p.exists() or p.stat().st_size != len(data):
        p.write_bytes(data)
    return p

# dense every-line hit, long lines ~200B, hit at end (back-scan worst)
dline = b"x" * 190 + b" needle\n"
dense_long = make("dense-long.txt", dline * 60000)          # ~12MB
# dense hit at line start
dline2 = b"needle " + b"y" * 190 + b"\n"
dense_start = make("dense-start.txt", dline2 * 60000)
# dense short lines
dense_short = make("dense-short.txt", b"a needle b\n" * 800000)
# dense no trailing newline
dense_notrail = make("dense-notrail.txt", dline * 60000 + b"tail needle")
# dense binary late NUL
buf = bytearray(dline * 60000); buf[-500] = 0
dense_bin = make("dense-bin.bin", bytes(buf))
# mixed sparse
line = b"x" * 49 + b"\n"; hit = b"needle " + b"y" * 42 + b"\n"
buf2 = bytearray()
for i in range(400000):
    buf2 += hit if i % 97 == 0 else line
big = make("big.txt", bytes(buf2))

cases = []
for f in (dense_long, dense_start, dense_short, dense_notrail, dense_bin, big):
    for args in (["needle"], ["-n", "needle"], ["-i", "NEEDLE"],
                 ["-n", "-i", "NEEDLE"], ["-c", "needle"], ["-l", "needle"]):
        cases.append(args + [str(f)])
cases.append(["needle", str(dense_long), str(dense_short)])
cases.append(["-n", "needle", str(dense_long), str(big)])

fails = 0
for c in cases:
    a = subprocess.run([str(new)] + c, capture_output=True)
    b = subprocess.run([str(base)] + c, capture_output=True)
    ok = (a.returncode, a.stdout, a.stderr) == (b.returncode, b.stdout, b.stderr)
    if not ok:
        fails += 1
        print("FAIL", c, a.returncode, b.returncode, len(a.stdout), len(b.stdout))
print(f"cases={len(cases)} fails={fails}")

md5s = set()
for _ in range(10):
    r = subprocess.run([str(new), "-n", "needle", str(dense_long)], capture_output=True)
    md5s.add(hashlib.md5(r.stdout).hexdigest())
print("md5 unique", len(md5s))

def ab(args, label, rounds=15):
    tn, tb = [], []
    for i in range(rounds):
        for exe, acc in ((new, tn), (base, tb)) if i % 2 == 0 else ((base, tb), (new, tn)):
            t0 = time.perf_counter()
            subprocess.run([str(exe)] + args, stdout=subprocess.DEVNULL)
            acc.append(time.perf_counter() - t0)
    mn, mb = statistics.median(tn) * 1000, statistics.median(tb) * 1000
    print(f"A/B {label}: new {mn:.1f}ms base {mb:.1f}ms ratio {mn/mb:.3f}")

ab(["needle", str(dense_long)], "dense-long plain")
ab(["-n", "needle", str(dense_long)], "dense-long -n")
ab(["-i", "NEEDLE", str(dense_long)], "dense-long -i")
ab(["needle", str(dense_short)], "dense-short plain")
ab(["needle", str(big)], "sparse big plain")
