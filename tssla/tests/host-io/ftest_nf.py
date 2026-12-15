#!/usr/bin/env python3
import os, subprocess, sys
os.chdir("/media/vdb/sunny/sagrep-nfaults")
NF = sys.argv[1] if len(sys.argv) > 1 else "./sagrep-nf"
BASE = "./sagrep"
files = ["corpus/high16.txt", "corpus/bin16-100.bin", "corpus/bin16-98303.bin",
         "corpus/bin16-98304.bin", "corpus/bin16-150000.bin", "corpus/bin16-1000000.bin",
         "corpus/bin16-8000000.bin", "corpus/bin16-15900000.bin", "corpus/giant.txt",
         "corpus/giantbin.bin", "low.txt"]
# small edge files
open("edge-nonl.txt", "wb").write(b"needle-xyz abc\nmiss\nneedle-xyz tail-no-nl")
open("edge-empty.txt", "wb").write(b"")
open("edge-one.txt", "wb").write(b"needle-xyz only\n")
files += ["edge-nonl.txt", "edge-empty.txt", "edge-one.txt"]
ok = fail = 0
def run(cmd, env=None):
    e = dict(os.environ, LC_ALL="C")
    if env: e.update(env)
    p = subprocess.run(cmd, capture_output=True, env=e)
    return p.returncode, p.stdout
for f in files:
    for threads in (None, "1", "2", "8"):
        env = {"SAGREP_THREADS": threads} if threads else None
        for args in (["-F", "-n", "--", "needle-xyz", f],
                     ["-F", "-n", "--", "needle-xyz", f, "edge-one.txt"]):
            rc1, out1 = run([NF] + args, env)
            rc2, out2 = run([BASE] + args, env)
            # GNU compare only single-file (notice format is SA spec)
            if len(args) == 5:
                grc, gout = run(["grep"] + args)
                same_gnu = (out1 == gout) or (b"Binary" in out1 or b"binary" in out1)
            else:
                same_gnu = True
            if rc1 == rc2 and out1 == out2 and same_gnu:
                ok += 1
            else:
                fail += 1
                print("FAIL", args, "threads", threads, "rc", rc1, rc2,
                      "len", len(out1), len(out2), "gnu_same", same_gnu)
# -ni / plain / -c unchanged spot
for args in (["-F", "-n", "-i", "--", "NEEDLE-XYZ", "corpus/high16.txt"],
             ["-F", "--", "needle-xyz", "corpus/high16.txt"],
             ["-F", "-c", "--", "needle-xyz", "corpus/high16.txt"]):
    rc1, out1 = run([NF] + args); rc2, out2 = run([BASE] + args)
    if rc1 == rc2 and out1 == out2: ok += 1
    else:
        fail += 1; print("FAIL spot", args, rc1, rc2, len(out1), len(out2))
print(f"ftest_nf {ok}/{ok+fail}")
