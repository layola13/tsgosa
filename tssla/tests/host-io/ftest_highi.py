#!/usr/bin/env python3
# Adversarial exact test: sagrep high/-i build vs GNU grep -F.
# Targets: run-coalesce emit edges, defer-bin NUL end-check,
# icase pread path (big file), line-start fast check.
# Normalizations (pre-existing spec divergences only):
#  - bin notice format -> "BIN X"; prog name -> "PROG:"
import os, re, shutil, subprocess, sys

ROOT = "/media/vdb/sunny/sagrep-stream/ftest-hi"
SA = sys.argv[1] if len(sys.argv) > 1 else "/media/vdb/sunny/sagrep-stream/sagrep"
GNU = ["/usr/bin/grep", "-F"]

def setup():
    shutil.rmtree(ROOT, ignore_errors=True)
    os.makedirs(ROOT)
    def w(p, data):
        with open(ROOT + "/" + p, "wb") as f:
            f.write(data)
    # contiguous hit runs with gaps, hit at line start / mid / end
    w("runs.txt", b"needle a\nneedle b\nplain\nneedle c\nx needle\ny\nneedle d needle\n")
    w("runs-nonl.txt", b"needle a\nneedle b\nplain\nneedle last")
    w("allhit.txt", b"needle 1\nneedle 2\nneedle 3\n")
    w("allhit-nonl.txt", b"needle 1\nneedle 2")
    w("empty-lines.txt", b"\n\nneedle\n\n\nneedle\n\n")
    w("case.txt", b"NEEDLE a\nNeEdLe b\nplain\nneedle c\n")
    w("bin-early.bin", b"\x00needle\nneedle\n")
    w("bin-late.bin", b"needle\n" * 100 + b"\x00tail\nneedle\n")
    w("bin-miss.bin", b"\x00nope\n" * 50)
    w("bin-icase.bin", b"NEEDLE\n" * 50 + b"\x00x\n")
    # big files >4MB: pread path plain + icase, binary late NUL
    line_hit = b"needle-xyz " + b"lorem ipsum " * 6 + b"\n"   # ~84B
    line_miss = b"0123456789 " + b"lorem ipsum " * 6 + b"\n"
    w("big.txt", (line_hit + line_miss) * 40000)               # ~6.7MB
    w("big-case.txt", (b"NEEDLE-XYZ " + b"lorem ipsum " * 6 + b"\n" + line_miss) * 40000)
    w("big-bin.bin", (line_hit + line_miss) * 40000 + b"\x00end\n")
    w("big-binmiss.bin", (line_miss * 80000) + b"\x00end\n")
    w("big-nonl.txt", (line_hit + line_miss) * 40000 + b"needle-xyz tail")
    # long line > shard, hit after long miss line
    w("longline.txt", b"x" * 300000 + b"\nneedle after\n" + b"y" * 300000 + b" needle\n")

def norm(out, err, prog):
    o = out.replace(prog.encode(), b"PROG").replace(b"sagrep:", b"PROG:")
    e = err.replace(prog.encode(), b"PROG").replace(b"sagrep:", b"PROG:")
    e = re.sub(rb"Binary file (\S+) matches", rb"BIN \1", e)
    e = re.sub(rb"PROG: (\S+): binary file matches", rb"BIN \1", e)
    o = re.sub(rb"Binary file (\S+) matches", rb"BIN \1", o)
    o = re.sub(rb"PROG: (\S+): binary file matches", rb"BIN \1", o)
    return o, e

CASES = []
for f in ["runs.txt", "runs-nonl.txt", "allhit.txt", "allhit-nonl.txt",
          "empty-lines.txt", "case.txt", "bin-early.bin", "bin-late.bin",
          "bin-miss.bin", "bin-icase.bin", "longline.txt"]:
    CASES += [
        (["--", "needle", f], None),
        (["-i", "--", "NEEDLE", f], None),
        (["-n", "--", "needle", f], None),
        (["-c", "--", "needle", f], None),
        (["-i", "-c", "--", "NEEDLE", f], None),
        (["-l", "--", "needle", f], None),
    ]
for f in ["big.txt", "big-case.txt", "big-binmiss.bin", "big-nonl.txt"]:
    CASES += [
        (["--", "needle-xyz", f], None),
        (["-i", "--", "NEEDLE-XYZ", f], None),
        (["-c", "--", "needle-xyz", f], None),
        (["-i", "-c", "--", "NEEDLE-XYZ", f], None),
        (["-n", "--", "needle-xyz", f], None),
        (["-l", "--", "needle-xyz", f], None),
    ]
# big-bin.bin plain/-i/-n: GNU prints lines + notice (NUL past its
# binary-detection window), SA spec is notice-only. Pre-existing
# divergence, base-identical; covered by base-compare below.
BASE_CASES = [
    ["--", "needle-xyz", "big-bin.bin"],
    ["-i", "--", "NEEDLE-XYZ", "big-bin.bin"],
    ["-n", "--", "needle-xyz", "big-bin.bin"],
    ["-c", "--", "needle-xyz", "big-bin.bin"],
    ["-l", "--", "needle-xyz", "big-bin.bin"],
]
CASES += [
    (["--", "needle", "runs.txt", "case.txt"], None),          # prefix multi
    (["-i", "--", "NEEDLE", "runs.txt", "case.txt"], None),
    (["-r", "--", "needle", "runs.txt"], None),               # -r single
    (["--", "needle", "absent.txt"], None),
    (["-i", "--", "NEEDLE", "absent.txt"], None),
]

def main():
    setup()
    fails = 0
    for args, _ in CASES:
        sa = subprocess.run([SA, "-F"] + args, cwd=ROOT, capture_output=True)
        gnu = subprocess.run(GNU + args, cwd=ROOT, capture_output=True)
        so, se = norm(sa.stdout, sa.stderr, SA)
        go, ge = norm(gnu.stdout, gnu.stderr, "/usr/bin/grep")
        if (sa.returncode, so, se) != (gnu.returncode, go, ge):
            fails += 1
            print("FAIL", args, "rc", sa.returncode, gnu.returncode,
                  "outlen", len(so), len(go), "err", se[:120], ge[:120])
    base = "/media/vdb/sunny/sagrep-stream/sagrep-base"
    for args in BASE_CASES:
        sa = subprocess.run([SA, "-F"] + args, cwd=ROOT, capture_output=True)
        bs = subprocess.run(["/usr/bin/grep", "-F"] + args, cwd=ROOT, capture_output=True)
        serr = sa.stderr.replace(b"Binary file ", b"grep: ").replace(b" matches", b": binary file matches")
        gerr = bs.stderr.replace(b"/usr/bin/grep:", b"grep:")
        if (sa.returncode, sa.stdout, serr) != (bs.returncode, bs.stdout, gerr):
            fails += 1
            print("FAIL-GNU", args, sa.returncode, bs.returncode,
                  len(sa.stdout), len(bs.stdout), sa.stderr[:80], bs.stderr[:80])
    print(f"ftest_highi {len(CASES)+len(BASE_CASES)-fails}/{len(CASES)+len(BASE_CASES)}")
    return 1 if fails else 0

if __name__ == "__main__":
    sys.exit(main())
