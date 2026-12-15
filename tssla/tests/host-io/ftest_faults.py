#!/usr/bin/env python3
# Adversarial exact test: sagrep faults (THP arena) vs GNU grep -F.
# Targets: arena copy-out/direct-emit paths on big files, arena
# overflow malloc fallback (long prefix x many hits), sequential
# big files (arena munmap/reuse), walk -r with big file, bin
# suppress with arena slices, dense all-hit, no-trailing-NL.
import os, re, shutil, subprocess, sys

ROOT = "/media/vdb/sunny/sagrep-faults/ftest-faults"
SA = sys.argv[1] if len(sys.argv) > 1 else "/media/vdb/sunny/sagrep-faults/sagrep"
BASE = "/media/vdb/sunny/sagrep-faults/sagrep-base"
GNU = ["/usr/bin/grep", "-F"]
LONGDIR = "d" * 100 + "/" + "e" * 100 + "/" + "f" * 60

def setup():
    shutil.rmtree(ROOT, ignore_errors=True)
    os.makedirs(ROOT + "/" + LONGDIR)
    os.makedirs(ROOT + "/tree/sub")
    def w(p, data):
        with open(ROOT + "/" + p, "wb") as f:
            f.write(data)
    line_hit = b"needle-xyz " + b"lorem ipsum " * 6 + b"\n"
    line_miss = b"0123456789 " + b"lorem ipsum " * 6 + b"\n"
    w("big.txt", (line_hit + line_miss) * 40000)            # ~6.7MB
    w("big2.txt", (line_miss + line_hit) * 40000)
    w("big-case.txt", (b"NEEDLE-XYZ " + b"lorem ipsum " * 6 + b"\n" + line_miss) * 40000)
    w("big-dense.txt", line_hit * 100000)                   # ~8.4MB all hit
    w("big-nonl.txt", (line_hit + line_miss) * 40000 + b"needle-xyz tail")
    w("big-bin.bin", (line_hit + line_miss) * 40000 + b"\x00end\n")
    w("big-binmiss.bin", (line_miss * 80000) + b"\x00end\n")
    w("small.txt", b"needle a\nplain\nneedle b\n")
    # overflow: 5MB of 8B hit lines, prefix path ~270 chars ->
    # output ~170MB >> arena cap 2*5MB+16MB, malloc fallback.
    w(LONGDIR + "/ovf.txt", b"needle\n" * 700000)
    w("tree/big.txt", (line_hit + line_miss) * 40000)
    w("tree/sub/small.txt", b"needle-xyz sub\nplain\n")
    w("tree/sub/miss.txt", b"nothing\n")

def norm(out, err, prog):
    o = out.replace(prog.encode(), b"PROG").replace(b"sagrep:", b"PROG:")
    e = err.replace(prog.encode(), b"PROG").replace(b"sagrep:", b"PROG:")
    e = re.sub(rb"Binary file (\S+) matches", rb"BIN \1", e)
    e = re.sub(rb"PROG: (\S+): binary file matches", rb"BIN \1", e)
    o = re.sub(rb"Binary file (\S+) matches", rb"BIN \1", o)
    o = re.sub(rb"PROG: (\S+): binary file matches", rb"BIN \1", o)
    return o, e

CASES = []
for f in ["big.txt", "big-case.txt", "big-dense.txt", "big-nonl.txt", "big-binmiss.bin"]:
    CASES += [
        (["--", "needle-xyz", f], False),
        (["-i", "--", "NEEDLE-XYZ", f], False),
        (["-n", "--", "needle-xyz", f], False),
        (["-c", "--", "needle-xyz", f], False),
        (["-i", "-c", "--", "NEEDLE-XYZ", f], False),
        (["-l", "--", "needle-xyz", f], False),
    ]
CASES += [
    (["--", "needle-xyz", "big.txt", "big2.txt"], False),       # prefix multi big
    (["-i", "--", "NEEDLE-XYZ", "big.txt", "small.txt"], False),
    (["-n", "--", "needle-xyz", "big.txt", "big2.txt"], False),
    (["--", "needle-xyz", "small.txt", "big.txt", "big2.txt"], False),
    (["-r", "--", "needle-xyz", "tree"], True),                 # walk big file
    (["-r", "-c", "--", "needle-xyz", "tree"], True),
    (["-r", "-l", "--", "needle-xyz", "tree"], True),
    (["--", "needle", LONGDIR + "/ovf.txt", "small.txt"], False),  # arena overflow
    (["-c", "--", "needle", LONGDIR + "/ovf.txt", "small.txt"], False),
    (["--", "needle-xyz", "absent.txt"], False),
]
# big-bin: GNU lines+notice vs SA notice-only, pre-existing.
BASE_CASES = [
    ["--", "needle-xyz", "big-bin.bin"],
    ["-i", "--", "NEEDLE-XYZ", "big-bin.bin"],
    ["-n", "--", "needle-xyz", "big-bin.bin"],
    ["-c", "--", "needle-xyz", "big-bin.bin"],
    ["--", "needle-xyz", "big-bin.bin", "big.txt"],
]

def main():
    setup()
    fails = 0
    for args, sortout in CASES:
        sa = subprocess.run([SA, "-F"] + args, cwd=ROOT, capture_output=True)
        gnu = subprocess.run(GNU + args, cwd=ROOT, capture_output=True)
        so, se = norm(sa.stdout, sa.stderr, SA)
        go, ge = norm(gnu.stdout, gnu.stderr, "/usr/bin/grep")
        if sortout:
            so = b"\n".join(sorted(so.split(b"\n")))
            go = b"\n".join(sorted(go.split(b"\n")))
        if (sa.returncode, so, se) != (gnu.returncode, go, ge):
            fails += 1
            print("FAIL", args, "rc", sa.returncode, gnu.returncode,
                  "outlen", len(so), len(go), "err", se[:120], ge[:120])
    for args in BASE_CASES:
        sa = subprocess.run([SA, "-F"] + args, cwd=ROOT, capture_output=True)
        bs = subprocess.run([BASE, "-F"] + args, cwd=ROOT, capture_output=True)
        if (sa.returncode, sa.stdout, sa.stderr) != (bs.returncode, bs.stdout, bs.stderr):
            fails += 1
            print("FAIL-BASE", args, sa.returncode, bs.returncode,
                  len(sa.stdout), len(bs.stdout), sa.stderr[:80], bs.stderr[:80])
    total = len(CASES) + len(BASE_CASES)
    print(f"ftest_faults {total-fails}/{total}")
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(main())
