#!/bin/bash
# usage: run_probes.sh <tag>
set -u
TAG=$1
SEG=/media/vdb/sunny/print-inspect
TR=$SEG/repo/tssla/translate.mjs
O=/media/vdb/tssla-phase2/work/oracle
export TSSLA_DATE_TZ=UTC SA_PLUGIN_DEV=1
mkdir -p "$SEG/results-$TAG"
for p in "$SEG"/probes/*.ts; do
  id=$(basename "$p" .ts)
  bash "$O/run-item.sh" "$TR" "$TAG" probe "$id" "$SEG" "$p" "$SEG/goldens/$id.txt"
done
echo "=== $TAG ==="
cat "$SEG/results-$TAG"/*.result | cut -f8 | sort | uniq -c
for r in "$SEG/results-$TAG"/*.result; do
  id=$(basename "$r" .result)
  v=$(cut -f8 "$r")
  if [ "$v" != "OK" ]; then
    echo "--- $id $v code=$(cut -f4 "$r")"
    echo "golden: $(cat "$SEG/goldens/$id.txt" 2>/dev/null | head -3 | tr '\n' '|')"
    echo "got:    $(cat "$SEG/results-$TAG/$id.got.txt" 2>/dev/null | head -3 | tr '\n' '|')"
  fi
done
echo "done $TAG $(date +%H:%M:%S)"
