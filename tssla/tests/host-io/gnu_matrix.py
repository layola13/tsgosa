#!/usr/bin/env python3
# GNU grep -F semantics matrix: -R follow + big-bin notice.
import os, shutil, subprocess, sys
ROOT = "/media/vdb/sunny/sagrep-rcorr/gnu-matrix"
GNU = ["/usr/bin/grep", "-F"]
SA = "/media/vdb/sunny/sagrep-rcorr/sagrep-base"

def setup():
    shutil.rmtree(ROOT, ignore_errors=True)
    os.makedirs(ROOT + "/real/sub")
    os.makedirs(ROOT + "/outside")
    def w(p, data):
        with open(ROOT + "/" + p, "wb") as f: f.write(data)
    w("real/a.txt", b"needle-xyz a\nplain\n")
    w("real/sub/b.txt", b"needle-xyz b\n")
    w("real/miss.txt", b"nothing\n")
    w("outside/c.txt", b"needle-xyz c\n")
    os.symlink("a.txt", ROOT + "/real/linkfile")
    os.symlink("sub", ROOT + "/real/linkdir")
    os.symlink("sub", ROOT + "/real/linkdir2")
    os.symlink("../outside", ROOT + "/real/linkext")
    os.symlink("nope", ROOT + "/real/broken")
    os.symlink("../..", ROOT + "/real/sub/uplink")
    os.symlink(".", ROOT + "/real/self")
    os.symlink("real", ROOT + "/linkroot")
    os.symlink("nope", ROOT + "/brokenroot")
    # big-bin files: hit line 84B, miss line 84B
    hit = b"needle-xyz " + b"lorem ipsum " * 6 + b"\n"
    miss = b"0123456789 " + b"lorem ipsum " * 6 + b"\n"
    w("bin-small.bin", hit + b"\x00x\n" + hit)
    w("bin-nulfirst.bin", b"\x00" + hit * 10)
    w("bin-1hit.bin", hit + b"\x00\n" + hit * 100)
    w("bin-100k.bin", hit * 1200 + b"\x00\n" + hit * 1200)      # NUL ~100KB
    w("bin-1m.bin", hit * 12500 + b"\x00\n" + hit * 12500)      # NUL ~1MB
    w("bin-10m.bin", hit * 125000 + b"\x00\n" + hit * 1000)     # NUL ~10MB
    w("bin-latehit.bin", miss * 12500 + b"\x00\n" + hit * 10)   # hits only after NUL
    w("bin-miss.bin", miss * 100 + b"\x00\n")
    w("bin-hitline.bin", b"needle-xyz \x00 tail\n" + hit)

def run(cmd, cwd=ROOT, inp=None):
    p = subprocess.run(cmd, cwd=cwd, input=inp, capture_output=True)
    return p.returncode, p.stdout, p.stderr

def show(label, args, inp=None):
    rc, out, err = run(GNU + args, inp=inp)
    lines = out.split(b"\n")
    print(f"== {label} args={args} rc={rc} out_lines={len([l for l in lines if l])} out_bytes={len(out)}")
    for l in lines[:6]:
        if l: print("   OUT", l[:110])
    if len(lines) > 7: print("   OUT ... last:", lines[-2][:110] if len(lines) > 1 else b"")
    for l in err.split(b"\n"):
        if l: print("   ERR", l[:160])

setup()
print("### -R matrix (GNU)")
for args in [
    ["-R", "--", "needle-xyz", "real"],
    ["-r", "--", "needle-xyz", "real"],
    ["-R", "-c", "--", "needle-xyz", "real"],
    ["-R", "-l", "--", "needle-xyz", "real"],
    ["-R", "-n", "--", "needle-xyz", "real"],
    ["-R", "-i", "--", "NEEDLE-XYZ", "real"],
    ["-R", "--", "needle-xyz", "linkroot"],
    ["-R", "--", "needle-xyz", "real/linkfile"],
    ["-R", "--", "needle-xyz", "real/broken"],
    ["-R", "--", "needle-xyz", "brokenroot"],
    ["-R", "--", "needle-xyz", "real/a.txt"],
    ["-R", "--", "needle-xyz", "real", "outside"],
    ["-R", "--", "absent-xyz", "real"],
    ["-R", "--", "needle-xyz", "real/sub"],
    ["-R", "--", "needle-xyz", "-"],
]:
    show("R", args, inp=b"needle-xyz stdin\n" if args[-1] == "-" else None)
# no-operand -R/-r in cwd=real
for args in [["-R", "--", "needle-xyz"], ["-r", "--", "needle-xyz"]]:
    rc, out, err = run(GNU + args, cwd=ROOT + "/real")
    print(f"== no-operand cwd=real args={args} rc={rc}")
    for l in out.split(b"\n")[:8]:
        if l: print("   OUT", l[:110])
    for l in err.split(b"\n"):
        if l: print("   ERR", l[:160])

print("### big-bin matrix (GNU)")
for f in ["bin-small.bin","bin-nulfirst.bin","bin-1hit.bin","bin-100k.bin","bin-1m.bin","bin-10m.bin","bin-latehit.bin","bin-miss.bin","bin-hitline.bin"]:
    show("bin", ["--", "needle-xyz", f])
for args in [
    ["-c", "--", "needle-xyz", "bin-1m.bin"],
    ["-l", "--", "needle-xyz", "bin-1m.bin"],
    ["-n", "--", "needle-xyz", "bin-100k.bin"],
    ["-i", "--", "NEEDLE-XYZ", "bin-100k.bin"],
    ["--", "needle-xyz", "bin-100k.bin", "real/a.txt"],
    ["-r", "--", "needle-xyz", "real"],
]:
    show("bin2", args)
# stdin bin
rc, out, err = run(GNU + ["--", "needle-xyz"], inp=open(ROOT+"/bin-100k.bin","rb").read())
print(f"== bin stdin rc={rc} out_bytes={len(out)} lines={len([l for l in out.split(chr(10).encode()) if l])}")
for l in out.split(b"\n")[:3]:
    if l: print("   OUT", l[:110])
for l in err.split(b"\n"):
    if l: print("   ERR", l[:160])

print("### SA base current behavior (for contrast)")
for args in [["-R","--","needle-xyz","real"],["--","needle-xyz","bin-100k.bin"],["--","needle-xyz","bin-small.bin"]]:
    rc, out, err = run([SA] + args)
    print(f"== SA args={args} rc={rc} out_bytes={len(out)} err={err[:120]!r} first_out={out[:110]!r}")
