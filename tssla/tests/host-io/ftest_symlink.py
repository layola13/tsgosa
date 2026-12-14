#!/usr/bin/env python3
# Adversarial symlink tests: new sagrep vs GNU grep -F exact rc/stderr,
# stdout sorted for walk cases (parallel order), exact otherwise.
# Known pre-existing divergence (registered, not this segment):
#   -r single file root: sagrep prefixes filename, GNU does not.
import os, subprocess, sys, hashlib, shutil
ROOT = "/media/vdb/sunny/sagrep-symlink"
NEW = sys.argv[1] if len(sys.argv) > 1 else ROOT + "/sagrep"
BASE = ROOT + "/sagrep-base"
W = ROOT + "/ftest-tree"
shutil.rmtree(W, ignore_errors=True)
os.makedirs(W + "/real/sub"); os.makedirs(W + "/ext")
open(W + "/real/a.txt", "w").write("needle one\nplain\nNeedle caps\n")
open(W + "/real/sub/b.txt", "w").write("needle two\n")
open(W + "/real/sub/c.bin", "wb").write(b"needle bin\x00x\nneedle after\n")
open(W + "/ext/e.txt", "w").write("needle ext\n")
os.symlink("real", W + "/linkroot")
os.symlink("linkroot", W + "/linkchain")
os.symlink(os.path.join(W, "real"), W + "/linkabs")
os.symlink("a.txt", W + "/real/linkfile.txt")
os.symlink("sub", W + "/real/linkdir")
os.symlink("../ext", W + "/real/linkext")
os.symlink("/nonexistent-xyz", W + "/real/broken.txt")
os.symlink("..", W + "/real/sub/loop")
os.symlink("real/a.txt", W + "/linkfile-root.txt")
os.symlink("/nonexistent-xyz", W + "/brokenroot")
os.symlink("real/sub", W + "/linksub")

ENV = dict(os.environ, LC_ALL="C")
def run(cmd, cwd=W):
    r = subprocess.run(cmd, capture_output=True, env=ENV, cwd=cwd, timeout=30)
    return r.returncode, r.stdout, r.stderr

# (args, walk_sorted, gnu_args_or_None) ; gnu None => compare vs BASE only
CASES = []
for root in ["linkroot", "linkroot/", "linkchain", "linkabs", "linksub", "real"]:
    for flags in [["-r"], ["-r", "-c"], ["-r", "-l"], ["-r", "-n"], ["-r", "-i"], ["-r", "-n", "-i"]]:
        CASES.append((flags + ["-F", "--", "needle", root], True, None))
    CASES.append((["-F", "--", "needle", root], False, None))          # Is a directory rc2
    CASES.append((["--files", root], True, "files"))                   # vs rg-style: use BASE-expected below
for flags in [[], ["-c"], ["-l"], ["-n"], ["-i"]]:
    CASES.append((flags + ["-F", "--", "needle", "linkfile-root.txt"], False, None))
CASES.append((["-F", "--", "needle", "brokenroot"], False, None))
CASES.append((["-F", "-r", "--", "needle", "brokenroot"], False, None))
CASES.append((["--files", "brokenroot"], False, "files-broken"))
CASES.append((["--files", "linkfile-root.txt"], False, "files-file"))
CASES.append((["-F", "-r", "--", "needle", "linkroot", "real"], True, None))
CASES.append((["-F", "-r", "--", "needle", "linkroot", "absent"], True, None))
CASES.append((["-F", "-r", "--", "needle", "absent", "linkroot"], True, None))
CASES.append((["-F", "-r", "-c", "--", "zzqqxx", "linkroot"], True, None))
# known pre-existing divergence (base identical): walk binary-miss emits
# bin notice; GNU silent. Checked vs base on real root below, not vs GNU.

ok = 0; total = 0
for args, walk_sorted, kind in CASES:
    total += 1
    rc, out, err = run([NEW] + args)
    if kind and kind.startswith("files"):
        # expected: walk listing of real tree through the root name;
        # broken root: sagrep prints root itself (pre-existing, vs base)
        if kind == "files":
            root = args[1].rstrip("/")
            exp = sorted((root + "/" + p).encode() for p in
                         ["a.txt", "sub/b.txt", "sub/c.bin"]) if root != "linksub" else \
                  sorted((root + "/" + p).encode() for p in ["b.txt", "c.bin"])
            if root == "real":
                exp = sorted((root + "/" + p).encode() for p in ["a.txt", "sub/b.txt", "sub/c.bin"])
            good = (rc == 0 and sorted(out.splitlines()) == exp and err == b"")
        else:
            brc, bout, berr = run([BASE] + args)
            good = (rc, out, err) == (brc, bout, berr)
        if not good:
            print("DIFF", args, "rc", rc, "out", out[:120], "err", err[:80])
        ok += good
        continue
    grc, gout, gerr = run(["grep", "-F"] + [a for a in args if a != "-F"])
    # stderr: sagrep: -> grep: ; binary notice wording normalized like verify.py
    lines = []
    for ln in err.splitlines():
        if ln.startswith(b"Binary file ") and ln.endswith(b" matches"):
            ln = b"grep: " + ln[len(b"Binary file "):-len(b" matches")] + b": binary file matches"
        lines.append(ln.replace(b"sagrep:", b"grep:", 1))
    nerr = b"\n".join(lines) + (b"\n" if err.endswith(b"\n") else b"")
    # GNU -r binary notice: "grep: path: binary file matches"; sagrep same after norm
    same_out = sorted(out.splitlines()) == sorted(gout.splitlines()) if walk_sorted else out == gout
    good = (rc == grc and same_out and nerr == gerr)
    if not good:
        print("DIFF", args, f"rc {rc}/{grc}", "out", out[:160], "gnu", gout[:160],
              "err", err[:100], "gnuerr", gerr[:100])
    ok += good
print(f"ftest_symlink {ok}/{total} exact vs GNU (walk stdout sorted)")

# md5 unique on walk + plain
for args in [["-F", "-r", "--", "needle", "linkroot"],
             ["-F", "-r", "-c", "--", "needle", "linkroot"],
             ["--files", "linkroot"]]:
    md5s = set()
    for _ in range(10):
        _, out, _ = run([NEW] + args)
        md5s.add(hashlib.md5(b"\n".join(sorted(out.splitlines()))).hexdigest())
    print(args, "md5 sorted unique", len(md5s))

# known-divergence check: new == base on walk binary-miss notice
for args in [["-F", "-r", "--", "zzqqxx", "real"], ["-F", "-r", "--", "zzqqxx", "linkroot"]]:
    a = run([NEW] + args)
    b = run([BASE] + [x.replace("linkroot", "real") for x in args])
    print("known-divergence base-parity", args, a[0] == b[0] and
          a[2].replace(b"linkroot", b"real") == b[2])
