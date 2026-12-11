#!/bin/bash
# usage: run-probes.sh <translator> <tag> [probe-glob]
# Mirrors oracle run-item.sh verdicts; adds ulimit -v on the RUN step only
# so dense-grow wrap probes cannot OOM the box (translator/build uncapped).
set -u
export TSSLA_DATE_TZ=UTC HOME=/media/vdb/sunny/oobwrap/home
mkdir -p "$HOME"
export PATH=/tools/zig:$PATH
SA=/media/vdb/sci/zig-out/bin/sa
export SA_STD_DIR=/media/vdb/sci
X=/media/vdb/sunny/oob-wrap
TR=$1; TAG=$2; GLOB=${3:-*.ts}
OUTD="$X/results-$TAG"; mkdir -p "$OUTD"
cd "$X" || exit 9
for f in $X/probes/$GLOB; do
  id=$(basename $f .ts); GOLDEN=$X/goldens/$id.txt
  START=$(date +%s)
  timeout 900 node "$TR" "$f" "$OUTD/$id.out.sa" > "$OUTD/$id.tr.log" 2>&1; TRC=$?
  SHA="-"; CODE="-"; BRC="-"; RRC="-"; VERDICT="TR-ERROR"
  if [ "$TRC" -ne 0 ]; then
    CODE=$(head -1 "$OUTD/$id.tr.log" | tr '\t' ' ')
    if [ "$TRC" -eq 3 ]; then VERDICT="REJECT"; else VERDICT="TR-ERROR"; fi
  else
    SHA=$(sha256sum "$OUTD/$id.out.sa" | cut -d' ' -f1)
    timeout 120 "$SA" build "$OUTD/$id.out.sa" -o "$OUTD/$id.out" > "$OUTD/$id.build.log" 2>&1; BRC=$?
    if [ "$BRC" -ne 0 ]; then VERDICT="TRAP";
    else
      ( ulimit -v 3145728; timeout 20 "$OUTD/$id.out" > "$OUTD/$id.got.txt" 2> "$OUTD/$id.run.log" ); RRC=$?
      if [ "$RRC" -ne 0 ]; then VERDICT="CRASH";
      elif [ "$(cat "$OUTD/$id.got.txt")" = "$(cat "$GOLDEN")" ]; then VERDICT="OK";
      else VERDICT="SILENT"; fi
    fi
  fi
  ELAPSED=$(( $(date +%s) - START ))
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$id" tsa "$TRC" "$CODE" "$SHA" "$BRC" "$RRC" "$VERDICT" "$ELAPSED" > "$OUTD/$id.result"
  echo "$id $VERDICT tr=$TRC ${ELAPSED}s"
done
echo "== $TAG =="
cat $OUTD/*.result | cut -f8 | sort | uniq -c
cat $OUTD/*.result | awk -F'\t' '{print $1, $8, $4}'
