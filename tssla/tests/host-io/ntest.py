#!/usr/bin/env python3
# -n targeted: new vs base binary byte+rc+stderr, large files
# (parallel range path), plus interleaved A/B timing.
import os, statistics, subprocess, sys, time
from pathlib import Path

d = Path(__file__).resolve().parent
new, base = d / "sagrep", d / "sagrep-base"
work = d / "ntest-work"; work.mkdir(exist_ok=True)

def make(name, data):
    p = work / name
    if not p.exists() or p.stat().st_size != len(data):
        p.write_bytes(data)
    return p

# 20MB scattered hits, lines ~50B
line = b"x" * 49 + b"\n"
hit = b"needle " + b"y" * 42 + b"\n"
buf = bytearray()
for i in range(400000):
    buf += hit if i % 97 == 0 else line
big = make("big.txt", bytes(buf))
# binary late NUL + hits
buf2 = bytearray(buf); buf2[-1000] = 0
bignul = make("big-nul.bin", bytes(buf2))
# binary early NUL, hits after
buf3 = bytearray(buf); buf3[10] = 0
bignul2 = make("big-nul2.bin", bytes(buf3))
# no trailing newline, hit at end
buf4 = bytes(buf) + b"tail needle"
notrail = make("notrail.txt", buf4)
# dense hits (every line) 8MB
dense = make("dense.txt", hit * 160000)
# miss 20MB
miss = make("miss.txt", line * 400000)

cases = []
for f in (big, bignul, bignul2, notrail, dense, miss):
    for args in (["-n", "needle"], ["-n", "-i", "NEEDLE"],
                 ["-n", "-c", "needle"], ["needle"], ["-c", "needle"]):
        cases.append(args + [str(f)])
cases.append(["-n", "needle", str(big), str(dense)])

fails = 0
for c in cases:
    a = subprocess.run([str(new)] + c, capture_output=True)
    b = subprocess.run([str(base)] + c, capture_output=True)
    ok = (a.returncode, a.stdout, a.stderr) == (b.returncode, b.stdout, b.stderr)
    if not ok:
        fails += 1
        print("DIFF", c, a.returncode, b.returncode, len(a.stdout), len(b.stdout))
print(f"cases={len(cases)} fails={fails}")

# repeat -n 10x md5 stability (barrier race check)
import hashlib
md5s = set()
for _ in range(10):
    r = subprocess.run([str(new), "-n", "needle", str(big)], capture_output=True)
    md5s.add(hashlib.md5(r.stdout).hexdigest())
print("md5_unique_10x=", len(md5s))

# interleaved A/B timing, -n big + dense
for label, args in (("-n big", ["-n", "needle", str(big)]),
                    ("-n dense", ["-n", "needle", str(dense)]),
                    ("plain big", ["needle", str(big)])):
    ta, tb = [], []
    for _ in range(15):
        for exe, acc in ((base, tb), (new, ta)):
            t0 = time.perf_counter()
            subprocess.run([str(exe)] + args, stdout=subprocess.DEVNULL)
            acc.append((time.perf_counter() - t0) * 1000)
    print(f"{label}: base median {statistics.median(tb):.2f}ms "
          f"new median {statistics.median(ta):.2f}ms "
          f"ratio {statistics.median(ta)/statistics.median(tb):.3f}")
print("load", os.getloadavg())
