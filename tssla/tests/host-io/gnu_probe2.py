#!/usr/bin/env python3
import os, shutil, subprocess
ROOT = "/media/vdb/sunny/sagrep-rcorr/gnu-probe2"
GNU = ["/usr/bin/grep", "-F"]
shutil.rmtree(ROOT, ignore_errors=True)
os.makedirs(ROOT + "/real/sub")
def w(p, data):
    with open(ROOT + "/" + p, "wb") as f: f.write(data)
w("real/a.txt", b"needle-xyz a\n")
w("real/sub/b.txt", b"needle-xyz b\n")
os.symlink("sub", ROOT + "/real/linkdir")
os.mkfifo(ROOT + "/real/fifo")
os.symlink("fifo", ROOT + "/real/linkfifo")
def run(args, timeout=5):
    try:
        p = subprocess.run(GNU + args, cwd=ROOT, capture_output=True, timeout=timeout)
        print(args, "rc=", p.returncode, "out=", p.stdout[:200], "err=", p.stderr[:200])
    except subprocess.TimeoutExpired:
        print(args, "TIMEOUT")
run(["-rR", "--", "needle-xyz", "real"])
run(["-Rr", "--", "needle-xyz", "real"])
run(["-r", "-R", "--", "needle-xyz", "real"])
run(["-R", "-r", "--", "needle-xyz", "real"])
# chunk edges: 98304 buffer hypothesis
hit = b"needle-xyz " + b"x" * 72 + b"\n"   # 84B
# NUL exactly at 98304: fill hits then pad miss line to boundary
def pad_to(n, cur):
    # miss lines of 84 + final partial miss line
    out = b""
    while cur + 84 <= n:
        out += b"m" * 83 + b"\n"; cur += 84
    if cur < n:
        out += b"m" * (n - cur - 1) + b"\n"
    return out
cases = {}
# A: hits fill to exactly 98304 (1170 hits=98280, pad 24) then NUL
cases["edgeA.bin"] = hit * 1170 + pad_to(98304, 98280) + b"\x00\n" + hit * 10
# B: hit line crosses boundary: 1170 hits, then long hit line 100B crossing, NUL after
cases["edgeB.bin"] = hit * 1170 + b"needle-xyz " + b"y" * 88 + b"\n" + b"\x00\n" + hit * 10
# C: NUL at 98303 (inside first buffer last byte), hits before
cases["edgeC.bin"] = hit * 1170 + pad_to(98303, 98280) + b"\x00" + hit * 10
# D: pattern before boundary in crossing line, NUL in same crossing line after boundary
cases["edgeD.bin"] = hit * 1170 + b"needle-xyz " + b"y" * 40 + b"\x00" + b"y" * 40 + b"\n" + hit * 10
# E: long line >2 buffers hit, NUL after
cases["edgeE.bin"] = b"needle-xyz " + b"z" * 250000 + b"\n" + b"\x00\n" + hit * 10
# F: hits, NUL, but total < 98304 with -a sanity not needed; G: NUL at 98305
cases["edgeG.bin"] = hit * 1170 + pad_to(98305, 98280) + b"\x00\n" + hit * 10
for name, data in cases.items():
    w(name, data)
    p = subprocess.run(GNU + ["--", "needle-xyz", name], cwd=ROOT, capture_output=True)
    print(name, "size", len(data), "nul@", data.index(b"\x00"), "rc", p.returncode,
          "out_lines", p.stdout.count(b"\n"), "out_bytes", len(p.stdout), "err", p.stderr[:80])
