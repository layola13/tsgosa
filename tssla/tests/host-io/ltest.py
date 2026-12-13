#!/usr/bin/env python3
# low/-c targeted: new vs base byte+rc+stderr; binary
# semantics (NUL in hitless segment + hit elsewhere),
# count shapes (dense hits, same-line multi-hit, pattern
# dense-fail fallback), interleaved A/B low/-c absolutes.
import hashlib, statistics, subprocess, time
from pathlib import Path

d = Path(__file__).resolve().parent
new, base = d / "sagrep", d / "sagrep-base"
work = d / "ltest-work"; work.mkdir(exist_ok=True)

def make(name, data):
    p = work / name
    if not p.exists() or p.stat().st_size != len(data):
        p.write_bytes(data)
    return p

miss = b"0123456789 lorem ipsum dolor sit amet, consectetur adipiscing elit. 1234567890"[:79].ljust(79) + b"\n"
hit = b"needle-xyz" + miss[10:]
low = make("low.txt", (hit + miss * 9999) * 125)          # 100MB bench shape
high = make("high.txt", (hit + miss) * 625000)            # 100MB bench shape
# NUL late, hits early (binary notice, parallel range)
buf = bytearray(low.read_bytes()[:20_000_000]); buf[-100] = 0
binlate = make("binlate.bin", bytes(buf))
# NUL in first segment only, hits only later
buf = bytearray(miss * 200000); buf[1000] = 0
buf += hit * 1000
binseg = make("binseg.bin", bytes(buf))
# no hits at all, with NUL (no notice, rc1)
buf = bytearray(miss * 200000); buf[5000] = 0
binnone = make("binnone.bin", bytes(buf))
# same-line multi-hit count
multi = make("multi.txt", b"needle-xyz needle-xyz needle-xyz\n" * 300000)
# dense-fail pattern: rare byte frequent, hits rare
densefail = make("densefail.txt", b"the the the the the the the the\n" * 400000 + b"the needle-xyz\n")
# eeee dense
eeee = make("eeee.txt", b"eeee eeee eeee\n" * 500000)
notrail = make("notrail.txt", high.read_bytes()[:10_000_000] + b"tail needle-xyz")

cases = []
for f in (low, high, binlate, binseg, binnone, multi, densefail, eeee, notrail):
    for args in (["needle-xyz"], ["-c", "needle-xyz"], ["-n", "needle-xyz"],
                 ["-i", "NEEDLE-XYZ"], ["-l", "needle-xyz"]):
        cases.append(args + [str(f)])
cases.append(["-c", "the", str(densefail)])
cases.append(["-c", "eeee", str(eeee)])
cases.append(["eeee", str(eeee)])
cases.append(["needle-xyz", str(low), str(high)])

fails = 0
for c in cases:
    a = subprocess.run([str(new), "-F"] + c, capture_output=True)
    b = subprocess.run([str(base), "-F"] + c, capture_output=True)
    if (a.returncode, a.stdout, a.stderr) != (b.returncode, b.stdout, b.stderr):
        fails += 1
        print("FAIL", c, a.returncode, b.returncode, len(a.stdout), len(b.stdout), a.stderr[:80], b.stderr[:80])
print(f"cases={len(cases)} fails={fails}")

md5s = set()
for _ in range(10):
    r = subprocess.run([str(new), "-F", "needle-xyz", str(low)], capture_output=True)
    md5s.add(hashlib.md5(r.stdout).hexdigest())
print("md5 unique", len(md5s))

def ab(label, args, rounds=15):
    ts = {str(new): [], str(base): []}
    for i in range(rounds + 2):
        for exe in (new, base) if i % 2 == 0 else (base, new):
            t0 = time.perf_counter_ns()
            subprocess.run([str(exe), "-F"] + args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if i >= 2:
                ts[str(exe)].append((time.perf_counter_ns() - t0) / 1e6)
    mn, mb = statistics.median(ts[str(new)]), statistics.median(ts[str(base)])
    print(f"{label}: new {mn:.2f}ms base {mb:.2f}ms ratio {mn/mb:.3f}")

ab("low plain", ["needle-xyz", str(low)])
ab("high -c", ["-c", "needle-xyz", str(high)])
ab("high plain", ["needle-xyz", str(high)])
