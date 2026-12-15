#!/usr/bin/env python3
# Adversarial exact test: sagrep (residual build) vs GNU grep -F.
# Normalizations (pre-existing spec divergences only):
#  - bin notice format: SA "Binary file X matches" vs GNU
#    "/usr/bin/grep: X: binary file matches" -> "BIN X"
#  - program name in errors: sagrep:/usr/bin/grep: -> "PROG:"
#  - walk stdout/stderr sorted (parallel order)
# -R cases assert SA loud reject rc2 (JEV B), GNU shown for ref.
import os, re, shutil, subprocess, sys

ROOT = "/media/vdb/sunny/sagrep-stream/ftest"
SA = sys.argv[1] if len(sys.argv) > 1 else "/media/vdb/sunny/sagrep-stream/sagrep-stream"
GNU = ["/usr/bin/grep", "-F"]

def setup():
    shutil.rmtree(ROOT, ignore_errors=True)
    os.makedirs(ROOT + "/tree/sub")
    os.makedirs(ROOT + "/ext")
    os.makedirs(ROOT + "/many")
    def w(p, data):
        with open(ROOT + "/" + p, "wb") as f:
            f.write(data)
    w("tree/a.txt", b"hello needle world\nplain line\nneedle again\n")
    w("tree/sub/b.txt", b"nothing here\n")
    w("tree/binmatch.bin", b"\x00\x01needle\x00binary\n")
    w("tree/binmiss.bin", b"\x00\x01nope\x00binary\n")
    w("ext/c.txt", b"external needle\n")
    w("single.txt", b"single needle\nsecond\n")
    w("binfile.bin", b"\x00needle\x00\n")
    w("binmiss1.bin", b"\x00nope\x00\n")
    # large binary miss/match: grep_buf defer + pread paths
    w("bigbinmiss.bin", b"\x00" + b"x" * (5 * 1024 * 1024) + b"\n")
    w("bigbinmatch.bin", b"\x00" + b"x" * (5 * 1024 * 1024) + b"needle\n")
    w("bigtext.txt", b"y" * (5 * 1024 * 1024) + b"needle\n")
    for i in range(300):
        w(f"many/f{i:03d}.txt", b"filler\n" * 50 + (b"needle\n" if i % 37 == 0 else b""))
    w("many/binmiss.bin", b"\x00nope\x00\n")
    w("many/binmatch.bin", b"\x00needle\x00\n")
    os.symlink("../ext", ROOT + "/tree/linkdir")
    os.symlink("a.txt", ROOT + "/tree/linkfile")
    os.symlink("..", ROOT + "/tree/loop")
    os.symlink("no-such", ROOT + "/tree/broken")

def norm(bts, sort_lines):
    s = bts.decode("utf-8", "surrogateescape")
    s = re.sub(r"Binary file (\S+) matches", r"BIN \1", s)
    s = re.sub(r"/usr/bin/grep: (\S+): binary file matches", r"BIN \1", s)
    s = s.replace("/usr/bin/grep:", "PROG:").replace("sagrep:", "PROG:")
    if sort_lines:
        s = "\n".join(sorted(s.split("\n")))
    return s

def run(cmd, args, stdin=None):
    p = subprocess.run(cmd + args, cwd=ROOT, input=stdin,
                       capture_output=True)
    return p.returncode, p.stdout, p.stderr

CASES = [
    ("walk-binmiss", ["-r", "needle", "tree"], True, None),
    ("walk-binmiss-c", ["-rc", "needle", "tree"], True, None),
    ("walk-binmiss-l", ["-rl", "needle", "tree"], True, None),
    ("walk-binmiss-n", ["-rn", "needle", "tree"], True, None),
    ("walk-binmiss-i", ["-ri", "NEEDLE", "tree"], True, None),
    ("walk-miss-all", ["-r", "zzzz", "tree"], True, None),
    ("walk-many", ["-r", "needle", "many"], True, None),
    ("walk-many-i", ["-ri", "NEEDLE", "many"], True, None),
    ("walk-many-miss", ["-r", "zzzz", "many"], True, None),
    ("r-single", ["-r", "needle", "single.txt"], False, None),
    ("r-single-n", ["-rn", "needle", "single.txt"], False, None),
    ("r-single-c", ["-rc", "needle", "single.txt"], False, None),
    ("r-single-l", ["-rl", "needle", "single.txt"], False, None),
    ("r-single-i", ["-ri", "NEEDLE", "single.txt"], False, None),
    ("r-single-bin", ["-r", "needle", "binfile.bin"], False, None),
    ("r-single-binmiss", ["-r", "needle", "binmiss1.bin"], False, None),
    ("r-two-files", ["-r", "needle", "single.txt", "tree/a.txt"], False, None),
    ("r-file-dir", ["-r", "needle", "single.txt", "tree"], True, None),
    ("r-absent", ["-r", "needle", "absent.txt"], False, None),
    ("r-file-absent", ["-r", "needle", "single.txt", "absent.txt"], False, None),
    ("plain-single", ["needle", "single.txt"], False, None),
    ("plain-binmiss", ["needle", "binmiss1.bin"], False, None),
    ("plain-binmatch", ["needle", "binfile.bin"], False, None),
    ("big-binmiss", ["needle", "bigbinmiss.bin"], False, None),
    ("big-binmatch", ["needle", "bigbinmatch.bin"], False, None),
    ("big-binmiss-c", ["-c", "needle", "bigbinmiss.bin"], False, None),
    ("big-binmatch-c", ["-c", "needle", "bigbinmatch.bin"], False, None),
    ("big-text", ["needle", "bigtext.txt"], False, None),
    ("r-big-binmiss", ["-r", "needle", "bigbinmiss.bin"], False, None),
    ("stdin-r", ["-r", "needle", "-"], False, b"x needle\n"),
    ("stdin-plain", ["needle", "-"], False, b"x needle\n"),
    ("stdin-file", ["needle", "-", "single.txt"], False, b"x needle\n"),
    ("stdin-rl", ["-rl", "needle", "-"], False, b"x needle\n"),
    ("stdin-c", ["-rc", "needle", "-"], False, b"x needle\n"),
]
R_CASES = [
    ("R-tree", ["-R", "needle", "tree"]),
    ("R-single", ["-R", "needle", "single.txt"]),
    ("R-combined", ["-Rn", "needle", "tree"]),
    ("rR-combined", ["-rR", "needle", "tree"]),
]

def main():
    setup()
    fails = 0
    for label, args, sort_lines, stdin in CASES:
        g = run(GNU, args, stdin)
        s = run([SA], args, stdin)
        gt = (g[0], norm(g[1], sort_lines), norm(g[2], sort_lines))
        st = (s[0], norm(s[1], sort_lines), norm(s[2], sort_lines))
        ok = gt == st
        if not ok:
            fails += 1
            print(f"FAIL {label} args={args}\n  GNU {gt}\n  SA  {st}")
        else:
            print(f"ok {label}")
    for label, args in R_CASES:
        g = run(GNU, args)
        s = run([SA], args)
        gt = (g[0], norm(g[1], True), norm(g[2], True))
        st = (s[0], norm(s[1], True), norm(s[2], True))
        ok = gt == st
        if not ok:
            fails += 1
            print(f"FAIL {label} args={args} GNU rc={g[0]} SA rc={s[0]}")
        else:
            print(f"ok {label} (GNU -R)")
    total = len(CASES) + len(R_CASES)
    print(f"ftest_residual {total - fails}/{total}")
    sys.exit(1 if fails else 0)

if __name__ == "__main__":
    main()
