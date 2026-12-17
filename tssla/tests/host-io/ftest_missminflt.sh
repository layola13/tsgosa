#!/bin/bash
set -u
V=${1:-v1}
X=/media/vdb/sunny/sagrep-missminflt
cd $X
export HOME=$X/home
export SA_STD_DIR=/media/vdb/sunny/fifo-land/sci-own/sa_std
export PATH=/tools/zig:$PATH
python3 - <<'PYEOF'
import pathlib
X = "/media/vdb/sunny/sagrep-missminflt"
def patch(name, pairs):
    p = pathlib.Path(X + "/" + name); s = p.read_text()
    for a, b in pairs:
        if a in s: s = s.replace(a, b)
    p.write_text(s)
for name in ("ftest_fifo.py","ftest_rcorr.py","ftest_symlink.py","ftest_residual.py","ftest_highi.py","ftest_nf.py","ftest_stream.py"):
    patch(name, [("/media/vdb/sunny/sagrep-stream", X), ("/media/vdb/sunny/sagrep-s256", X),
                 ("/media/vdb/sunny/sagrep-nfaults", X), ("/media/vdb/sunny/sagrep-cshard", X),
                 ("/media/vdb/sunny/sagrep-itoalow", X), ("/media/vdb/sunny/sagrep-lowfutex", X),
                 ("/media/vdb/sunny/sagrep-highresid", X), ("/media/vdb/sunny/sagrep-lowresid", X), ("/media/vdb/sunny/sagrep-hitminflt", X), ("/media/vdb/sunny/sagrep-missminflt", X)])
patch("bincheck.py", [('os.chdir("/media/vdb/sunny/sagrep-nfaults")', f'os.chdir("{X}")'),
                      ('os.chdir("/media/vdb/sunny/sagrep-s256")', f'os.chdir("{X}")'),
                      ('os.chdir("/media/vdb/sunny/sagrep-cshard")', f'os.chdir("{X}")'),
                      ('"./sagrep-nf"', '"./sagrep-missminflt"'),
                      ('"./sagrep-s256"', '"./sagrep-missminflt"'),
                      ('"./sagrep-cshard"', '"./sagrep-missminflt"'),
                      ('os.chdir("/media/vdb/sunny/sagrep-itoalow")', f'os.chdir("{X}")'),
                      ('"./sagrep-itoalow"', '"./sagrep-missminflt"'),
                      ('os.chdir("/media/vdb/sunny/sagrep-lowfutex")', f'os.chdir("{X}")'),
                      ('"./sagrep-lowfutex"', '"./sagrep-missminflt"'),
                      ('os.chdir("/media/vdb/sunny/sagrep-highresid")', f'os.chdir("{X}")'),
                      ('"./sagrep-highresid"', '"./sagrep-missminflt"'),
                      ('os.chdir("/media/vdb/sunny/sagrep-lowresid")', f'os.chdir("{X}")'),
                      ('"./sagrep-lowresid"', '"./sagrep-missminflt"'),
                      ('os.chdir("/media/vdb/sunny/sagrep-hitminflt")', f'os.chdir("{X}")'),
                      ('"./sagrep-hitminflt"', '"./sagrep-missminflt"'),
                      ('os.chdir("/media/vdb/sunny/sagrep-missminflt")', f'os.chdir("{X}")'),
                      ('"./sagrep-missminflt"', '"./sagrep-missminflt"')])
print("patched ok")
PYEOF
echo "=== build v1 ==="
python3 patch_missminflt.py v1
cp translate-v1.mjs translate.mjs
cp translate-v1.mjs wt/tssla/translate.mjs
node $X/wt/tssla/translate.mjs sagrep.ts sagrep-missminflt.sa && env -u SA_PLUGIN_DEV /media/vdb/sunny/fifo-land/sci-own/zig-out/bin/sa build sagrep-missminflt.sa -o sagrep-missminflt
echo "build rc=$?"; ls -la sagrep-missminflt; ldd sagrep-missminflt; cp sagrep-missminflt sagrep
echo "=== verify check ==="; python3 verify.py check $X/sagrep-missminflt; echo "verify rc=$?"
echo "=== ftest_nf ==="; python3 ftest_nf.py $X/sagrep-missminflt 2>&1 | tail -6
echo "=== ftest_stream ==="; timeout 900 python3 ftest_stream.py $X/sagrep-missminflt 2>&1 | tail -6; echo "stream rc=$?"
echo "=== bincheck ==="; timeout 900 python3 bincheck.py; echo "bincheck rc=$?"
for t in fifo rcorr symlink residual highi; do echo "=== ftest_$t ==="; timeout 900 python3 ftest_$t.py $X/sagrep-missminflt 2>&1 | tail -5; done
echo "=== md5 sorted unique ==="
for i in 1 2 3; do ./sagrep-missminflt -r needle-xyz corpus/tree 2>/dev/null | sort | md5sum; done
echo "=== md5 -n x3 ==="
for i in 1 2 3; do ./sagrep-missminflt -n -F needle-xyz corpus/high.txt 2>/dev/null | md5sum; done
echo "=== md5 vs hitminflt base ==="
for args in "-n -F needle-xyz corpus/high.txt" "-F needle-xyz corpus/high.txt" "-i -F NEEDLE-XYZ corpus/high.txt" "-c -F needle-xyz corpus/high.txt" "-F needle-xyz low.txt" "-n -F needle-xyz low.txt"; do
  echo "args: $args"; ./sagrep-base $args 2>/dev/null | md5sum; ./sagrep-missminflt $args 2>/dev/null | md5sum
done
df -h /media/vdb | tail -1; cut -d' ' -f1-3 /proc/loadavg
echo FTEST_SCIRRESID_DONE
