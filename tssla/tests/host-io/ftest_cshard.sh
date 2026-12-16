#!/bin/bash
set -u
X=/media/vdb/sunny/sagrep-cshard
cd $X
export HOME=$X/home
export SA_STD_DIR=/media/vdb/sunny/fifo-land/sci-own/sa_std
export PATH=/tools/zig:$PATH
python3 - <<'PYEOF'
import pathlib
X = "/media/vdb/sunny/sagrep-cshard"
def patch(name, pairs):
    p = pathlib.Path(X + "/" + name); s = p.read_text()
    for a, b in pairs:
        if a in s: s = s.replace(a, b)
    p.write_text(s)
for name in ("ftest_fifo.py","ftest_rcorr.py","ftest_symlink.py","ftest_residual.py","ftest_highi.py"):
    patch(name, [("/media/vdb/sunny/sagrep-stream", X), ("/media/vdb/sunny/sagrep-s256", X)])
patch("ftest_nf.py", [("/media/vdb/sunny/sagrep-nfaults", X), ("/media/vdb/sunny/sagrep-s256", X)])
patch("ftest_stream.py", [("/media/vdb/sunny/sagrep-stream", X), ("/media/vdb/sunny/sagrep-s256", X)])
patch("bincheck.py", [('os.chdir("/media/vdb/sunny/sagrep-nfaults")', f'os.chdir("{X}")'),
                      ('os.chdir("/media/vdb/sunny/sagrep-s256")', f'os.chdir("{X}")'),
                      ('"./sagrep-nf"', '"./sagrep-cshard"'),
                      ('"./sagrep-s256"', '"./sagrep-cshard"')])
print("patched ok")
PYEOF
echo "=== build ==="
python3 patch_cshard.py v4
cp translate-v4.mjs translate.mjs
cp translate-v4.mjs wt/tssla/translate.mjs
node $X/wt/tssla/translate.mjs sagrep.ts sagrep-cshard.sa && env -u SA_PLUGIN_DEV /media/vdb/sunny/fifo-land/sci-own/zig-out/bin/sa build sagrep-cshard.sa -o sagrep-cshard
echo "build rc=$?"; ls -la sagrep-cshard; ldd sagrep-cshard; cp sagrep-cshard sagrep
echo "=== verify check ==="; python3 verify.py check $X/sagrep-cshard; echo "verify rc=$?"
echo "=== ftest_nf ==="; python3 ftest_nf.py $X/sagrep-cshard 2>&1 | tail -6
echo "=== ftest_stream ==="; timeout 600 python3 ftest_stream.py $X/sagrep-cshard 2>&1 | tail -6; echo "stream rc=$?"
echo "=== bincheck ==="; timeout 600 python3 bincheck.py; echo "bincheck rc=$?"
for t in fifo rcorr symlink residual highi; do echo "=== ftest_$t ==="; timeout 600 python3 ftest_$t.py $X/sagrep-cshard 2>&1 | tail -5; done
echo "=== md5 sorted unique ==="
for i in 1 2 3; do ./sagrep-cshard -r needle-xyz corpus/tree 2>/dev/null | sort | md5sum; done
echo "=== md5 -n x3 ==="
for i in 1 2 3; do ./sagrep-cshard -n -F needle-xyz corpus/high.txt 2>/dev/null | md5sum; done
echo "=== md5 plain/-i/-c/low vs s256 base ==="
for args in "-F needle-xyz corpus/high.txt" "-i -F NEEDLE-XYZ corpus/high.txt" "-c -F needle-xyz corpus/high.txt" "-F needle-xyz low.txt"; do
  echo "args: $args"; ./sagrep-s256 $args 2>/dev/null | md5sum; ./sagrep-cshard $args 2>/dev/null | md5sum
done
df -h /media/vdb | tail -1; cut -d' ' -f1-3 /proc/loadavg
echo FTEST_CSHARD_DONE
