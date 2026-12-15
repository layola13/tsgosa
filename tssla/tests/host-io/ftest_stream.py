#!/usr/bin/env python3
# Exact comparison vs GNU grep -F: stdout bytes, rc; stderr normalized
# (prog name + binary notice format differ by design, SA spec).
import os, subprocess, sys
os.chdir(os.path.dirname(os.path.abspath(__file__)))
BINS = sys.argv[1:] or ["./sagrep-base", "./sagrep-s0", "./sagrep-s1"]
ENV = dict(os.environ, LC_ALL="C")

def run(cmd, inp=None):
    p = subprocess.run(cmd, input=inp, capture_output=True, env=ENV, timeout=120)
    return p.returncode, p.stdout, p.stderr

def norm_err(e, prog):
    e = e.replace(prog.encode(), b"PROG")
    # binary notice: GNU "grep: FILE: binary file matches" vs SA spec format
    lines = []
    for ln in e.split(b"\n"):
        if b"binary" in ln.lower():
            lines.append(b"BINARY-NOTICE")
        else:
            lines.append(ln)
    return b"\n".join(lines)

cases = []
binfiles = ["bin16-100.bin", "bin16-98303.bin", "bin16-98304.bin",
            "bin16-150000.bin", "bin16-1000000.bin", "bin16-8000000.bin",
            "bin16-15900000.bin", "bin-longline.bin"]
for f in binfiles:
    for flags in ([], ["-i"], ["-c"], ["-n"], ["-l"]):
        pat = "NEEDLE-XYZ" if "-i" in flags else "needle-xyz"
        cases.append((flags + ["--", pat, f"corpus/{f}"], None))
for f in ("giant.txt", "giantbin.bin"):
    for flags in ([], ["-i"], ["-c"], ["-n"], ["-l"]):
        pat = "NEEDLE-XYZ" if "-i" in flags else "needle-xyz"
        cases.append((flags + ["--", pat, f"corpus/{f}"], None))
cases.append((["--", "needle-xyz", "corpus/high16.txt"], None))
cases.append((["-i", "--", "NEEDLE-XYZ", "corpus/high16.txt"], None))
cases.append((["-c", "--", "needle-xyz", "corpus/high16.txt"], None))
cases.append((["-n", "--", "needle-xyz", "corpus/high16.txt"], None))
# multi-file: bin + text, text + bin
cases.append((["--", "needle-xyz", "corpus/bin16-1000000.bin", "corpus/high16.txt"], None))
cases.append((["--", "needle-xyz", "corpus/high16.txt", "corpus/bin16-1000000.bin"], None))
cases.append((["-c", "--", "needle-xyz", "corpus/bin16-1000000.bin", "corpus/high16.txt"], None))
# walk tree (stdout order may differ: sort lines)
cases.append((["-r", "--", "needle-xyz", "corpus/tree"], "sort"))
cases.append((["-r", "-c", "--", "needle-xyz", "corpus/tree"], "sort"))
# stdin: small bin + big bin pipe
small = open("corpus/bin16-150000.bin", "rb").read()[:300000]
cases.append((["--", "needle-xyz"], small))
big = open("corpus/bin16-1000000.bin", "rb").read()
cases.append((["--", "needle-xyz"], big))

for b in BINS:
    ok = fail = 0
    fails = []
    for args, inp in cases:
        sort = inp == "sort"
        data = None if sort else inp
        grc, gout, gerr = run(["grep", "-F"] + args, data)
        src, sout, serr = run([b, "-F"] + args, data)
        go, so = (b"\n".join(sorted(gout.split(b"\n"))),
                  b"\n".join(sorted(sout.split(b"\n")))) if sort else (gout, sout)
        if grc == src and go == so and norm_err(gerr, "grep") == norm_err(serr, os.path.basename(b)):
            ok += 1
        else:
            fail += 1
            gl, sl = gout.count(b"\n"), sout.count(b"\n")
            fails.append(f"{args} rc {src}/{grc} lines {sl}/{gl} dlines {sl-gl} "
                         f"outbytes {len(sout)}/{len(gout)} errmatch "
                         f"{norm_err(gerr,'grep')==norm_err(serr,os.path.basename(b))}")
    print(f"{b}: {ok}/{ok+fail} exact vs GNU")
    for f in fails:
        print("  FAIL", f)
