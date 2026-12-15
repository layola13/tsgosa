#!/usr/bin/env python3
# ftest: GNU -R follow + big-bin 98304 alignment vs GNU grep -F.
import os, shutil, subprocess, sys
ROOT = "/media/vdb/sunny/sagrep-stream/ftest-tree"
BINS = "/media/vdb/sunny/sagrep-stream/ftest-bins"
SA = sys.argv[1] if len(sys.argv) > 1 else "/media/vdb/sunny/sagrep-stream/sagrep-stream"
GNU = "/usr/bin/grep"
shutil.rmtree(ROOT, ignore_errors=True)
shutil.rmtree(BINS, ignore_errors=True)
os.makedirs(BINS)
os.makedirs(ROOT + "/real/sub/deep")
os.makedirs(ROOT + "/outside")
def w(p, data):
    with open(ROOT + "/" + p, "wb") as f: f.write(data)
w("real/a.txt", b"needle-xyz a\nplain\nNEEDLE-XYZ A\n")
w("real/sub/b.txt", b"needle-xyz b\n")
w("real/sub/deep/c.txt", b"nothing\nneedle-xyz c\n")
w("real/miss.txt", b"nothing here\n")
w("outside/out.txt", b"needle-xyz out\n")
os.symlink("a.txt", ROOT + "/real/linkfile")
os.symlink("sub", ROOT + "/real/linkdir")
os.symlink("sub", ROOT + "/real/linkdir2")
os.symlink("../outside", ROOT + "/real/linkext")
os.symlink("no-such-target", ROOT + "/real/broken")
os.symlink("../..", ROOT + "/real/sub/uplink")
os.symlink(".", ROOT + "/real/self")
os.symlink("real", ROOT + "/linkroot")
os.symlink("no-such-root", ROOT + "/brokenroot")
# big-bin files: 84B hit lines
hit = b"needle-xyz " + b"x" * 72 + b"\n"
miss = b"m" * 83 + b"\n"
def pad_to(n, cur):
    out = b""
    while cur + 84 <= n:
        out += miss; cur += 84
    if cur < n:
        out += b"m" * (n - cur - 1) + b"\n"
    return out
bins = {
    "bin-small.bin": hit * 3 + b"\x00\n" + hit * 3,
    "bin-1hit.bin": hit + b"\x00\n" + miss * 10,
    "bin-nulfirst.bin": b"\x00\n" + hit * 5,
    "bin-hitline.bin": b"needle-xyz \x00 tail\n" + hit * 5,
    "bin-100k.bin": hit * 1200 + b"\x00\n" + hit * 100,
    "bin-1m.bin": hit * 12500 + b"\x00\n" + hit * 100,
    "bin-10m.bin": hit * 125000 + b"\x00\n" + hit * 100,
    "bin-latehit.bin": miss * 2000 + b"\x00\n" + hit * 10,
    "bin-miss.bin": miss * 2000 + b"\x00\n" + miss * 10,
    "bin-edgeA.bin": hit * 1170 + pad_to(98304, 98280) + b"\x00\n" + hit * 10,
    "bin-edgeB.bin": hit * 1170 + b"needle-xyz " + b"y" * 88 + b"\n" + b"\x00\n" + hit * 10,
    "bin-edgeC.bin": hit * 1170 + pad_to(98303, 98280) + b"\x00" + hit * 10,
    "bin-edgeD.bin": hit * 1170 + b"needle-xyz " + b"y" * 40 + b"\x00" + b"y" * 40 + b"\n" + hit * 10,
    "bin-edgeE.bin": b"needle-xyz " + b"z" * 250000 + b"\n" + b"\x00\n" + hit * 10,
    "bin-edgeG.bin": hit * 1170 + pad_to(98305, 98280) + b"\x00\n" + hit * 10,
    "bin-nonl.bin": hit * 2000 + b"\x00" + hit * 5,
}
for name, data in bins.items():
    with open(BINS + "/" + name, "wb") as f: f.write(data)
os.makedirs(BINS + "/bintree")
with open(BINS + "/bintree/big.bin", "wb") as f: f.write(bins["bin-1m.bin"])
with open(BINS + "/bintree/small.bin", "wb") as f: f.write(bins["bin-small.bin"])
with open(BINS + "/bintree/plain.txt", "wb") as f: f.write(b"needle-xyz plain\n")

def norm_err(b):
    out = []
    for line in b.decode(errors="replace").splitlines():
        line = line.replace(GNU + ":", "grep:").replace("sagrep:", "grep:")
        if line.startswith("Binary file ") and line.endswith(" matches"):
            line = "grep: " + line[len("Binary file "):-len(" matches")] + ": binary file matches"
        out.append(line)
    return sorted(out)

fails = []
total = 0
def check(name, args, stdin=None, sort_out=True, cwd=ROOT):
    global total
    total += 1
    sa = subprocess.run([SA, "-F"] + args, cwd=cwd, input=stdin, capture_output=True)
    gnu = subprocess.run([GNU, "-F"] + args, cwd=cwd, input=stdin, capture_output=True)
    so = sorted(sa.stdout.splitlines()) if sort_out else sa.stdout
    go = sorted(gnu.stdout.splitlines()) if sort_out else gnu.stdout
    ok = sa.returncode == gnu.returncode and so == go and norm_err(sa.stderr) == norm_err(gnu.stderr)
    if not ok:
        fails.append(name)
        print(f"FAIL {name} args={args} sa_rc={sa.returncode} gnu_rc={gnu.returncode} "
              f"sa_out={len(sa.stdout)} gnu_out={len(gnu.stdout)} "
              f"sa_err={norm_err(sa.stderr)[:4]} gnu_err={norm_err(gnu.stderr)[:4]}")
    return ok

P = "needle-xyz"
for opts in [[], ["-c"], ["-l"], ["-n"], ["-i"], ["-n", "-i"]]:
    check(f"R-real{opts}", ["-R"] + opts + ["--", P, "real"])
    check(f"R-linkroot{opts}", ["-R"] + opts + ["--", P, "linkroot"])
    check(f"r-real{opts}", ["-r"] + opts + ["--", P, "real"])
check("R-absent", ["-R", "--", "absent-qq", "real"])
check("R-linkfile", ["-R", "--", P, "real/linkfile"], sort_out=False)
check("R-broken-operand", ["-R", "--", P, "real/broken"])
check("R-brokenroot", ["-R", "--", P, "brokenroot"])
check("R-file", ["-R", "--", P, "real/a.txt"], sort_out=False)
check("R-dirlink-operand", ["-R", "--", P, "real/linkdir"])
check("R-multi", ["-R", "--", P, "real/sub", "linkroot"])
check("R-multi-file-dir", ["-R", "--", P, "real/a.txt", "real/sub"])
check("R-stdin", ["-R", "--", P, "-"], stdin=b"needle-xyz s\nno\n", sort_out=False)
check("Rr-sticky", ["-Rr", "--", P, "real"])
check("rR-sticky", ["-rR", "--", P, "real"])
check("R-r-sticky", ["-R", "-r", "--", P, "real"])
check("R-nooperand", ["-R", "--", P], cwd=ROOT + "/real/sub")
check("r-nooperand", ["-r", "--", P], cwd=ROOT + "/real/sub")
check("R-nooperand-c", ["-R", "-c", "--", P], cwd=ROOT + "/real/sub")
check("R-nooperand-absent", ["-R", "--", "absent-qq"], cwd=ROOT + "/real/sub")
# --files -R: GNU has no --files; compare SA against expected follow set
total += 1
sa = subprocess.run([SA, "-R", "--files", "real"], cwd=ROOT, capture_output=True)
gnu = subprocess.run([GNU, "-F", "-R", "-l", "--", "", "real"], cwd=ROOT, capture_output=True)
# empty pattern matches all lines; -l lists files with any line (miss.txt has line)
if sorted(sa.stdout.splitlines()) != sorted(gnu.stdout.splitlines()):
    fails.append("files-R")
    print("FAIL files-R", sorted(sa.stdout.splitlines()), sorted(gnu.stdout.splitlines()),
          sa.returncode, sa.stderr[:200])
# big-bin single file, exact stdout
for name in bins:
    path = BINS + "/" + name
    for opts in [[], ["-c"], ["-l"], ["-n"], ["-i"]]:
        check(f"{name}{opts}", opts + ["--", P, path], sort_out=False)
    check(f"{name}-multi", ["--", P, path, "real/a.txt"], sort_out=False)
    if len(bins[name]) < 65536:
        check(f"{name}-stdin", ["--", P, "-"], stdin=bins[name], sort_out=False)
    else:
        # GNU stdin pipe buffering depends on producer chunking;
        # exact line count not alignable. Check rc + notice only.
        total += 1
        sa = subprocess.run([SA, "-F", "--", P, "-"], cwd=ROOT, input=bins[name], capture_output=True)
        gnu = subprocess.run([GNU, "-F", "--", P, "-"], cwd=ROOT, input=bins[name], capture_output=True)
        if sa.returncode != gnu.returncode or norm_err(sa.stderr) != norm_err(gnu.stderr):
            fails.append(f"{name}-stdin-rc")
            print(f"FAIL {name}-stdin-rc sa={sa.returncode} gnu={gnu.returncode}")
check("bintree-r", ["-r", "--", P, BINS + "/bintree"])
check("bintree-R", ["-R", "--", P, BINS + "/bintree"])
check("bintree-r-c", ["-r", "-c", "--", P, BINS + "/bintree"])
check("bintree-r-n", ["-r", "-n", "--", P, BINS + "/bintree"])
print(f"ftest_rcorr {total - len(fails)}/{total} pass" + (f" FAILS={fails}" if fails else ""))
sys.exit(1 if fails else 0)
