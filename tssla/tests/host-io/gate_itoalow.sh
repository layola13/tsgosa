#!/bin/bash
set -u
X=/media/vdb/sunny/sagrep-itoalow
cd $X
export HOME=$X/home
export TSSLA_DATE_TZ=UTC
echo "gate start $(date +%H:%M:%S) load $(cut -d' ' -f1-3 /proc/loadavg)"
bash ftest_itoalow.sh v4
echo "=== nameset/gate0/neg/prim ==="
O=/media/vdb/tssla-phase2/work/oracle
NS=/media/vdb/sunny/ptr-slot-fix
TR=$X/wt/tssla/translate.mjs
TAG=itoalow
for f in "$NS"/nameset/*.ts; do
  id=$(basename "$f" .ts)
  bash "$O/run-item.sh" "$TR" "$TAG-nameset" tsa "$id" "$X" "$f" \
    "$NS/nameset-goldens/$id.txt" || echo "nameset run-item FAIL: $id"
done
echo "=== nameset ==="
cat "$X/results-$TAG-nameset"/*.result | cut -f8 | sort | uniq -c
cat "$X/results-$TAG-nameset"/*.result | awk -F'\t' '$8!="OK"{print $1,$8,$4}'
G=$X/gate0; mkdir -p "$G"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F1 "$G" "$O/gate0/f1/main.ts" "$O/gate0/f1/golden.out" || echo "gate0 F1 FAIL"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F3 "$G" "$O/gate0/f3/main.ts" "$O/gate0/f3/golden.out" || echo "gate0 F3 FAIL"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F4 "$G" "$O/gate0/f4/main.ts" "$O/gate0/f4/golden.out" || echo "gate0 F4 FAIL"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F4-async "$G" "$O/gate0/f4/async_nodejs_docs.ts" || echo "gate0 F4-async FAIL"
for id in 001 R01 R02 R03 R04 R05 R06 R07 R08; do
  bash "$O/run-item.sh" "$TR" "$TAG" neg "$id" "$G" "$O/gate0/neg/$id/main.ts" || echo "negative $id FAIL"
done
export PATH=/tools/zig:$PATH SA_STD_DIR=/media/vdb/sunny/fifo-land/sci-own
SA=/media/vdb/sunny/fifo-land/sci-own/zig-out/bin/sa
node "$TR" "$O/gate0/f2/vendor-full/graph/prim.ts" "$G/prim.out.sa" > "$G/prim.tr.log" 2>&1; echo "prim tr rc=$?"
env -u SA_PLUGIN_DEV "$SA" build "$G/prim.out.sa" -o "$G/prim.out" > "$G/prim.build.log" 2>&1; echo "prim build rc=$?"
timeout 60 "$G/prim.out" > "$G/prim.got.txt" 2> "$G/prim.run.log"; echo "prim run rc=$?"
echo "prim sha=$(sha256sum "$G/prim.out.sa" | cut -d' ' -f1)"
echo "=== gate0 ==="; cat "$G/results-$TAG"/*.result
echo "=== oracle 169 PAR4 $(date +%H:%M:%S) load $(cut -d' ' -f1-3 /proc/loadavg) ==="
bash "$O/run-list.sh" "$TR" "$TAG" "$O/remed-full.list" 4 > "$X/oracle-run-$TAG.log" 2>&1; echo "oracle run rc=$?"
python3 "$X/compare-oracle.py" cshard "$TAG" --fail-on-flip > "$X/oracle-compare-$TAG.log" 2>&1; echo "oracle compare rc=$?"
cat "$X/oracle-compare-$TAG.log"
echo "=== faults bench vs C base ==="
sed -i 's|sagrep-cshard|sagrep-itoalow|; s|"s256", "cshard"|"base", "itoalow"|g; s|{"s256": \[\], "cshard": \[\]}|{"base": [], "itoalow": []}|' bench_faults.py
grep -n "base\|itoalow" bench_faults.py | head -5
python3 bench_faults.py
df -h /media/vdb | tail -1; cut -d' ' -f1-3 /proc/loadavg
echo GATE_ITOALOW_DONE
