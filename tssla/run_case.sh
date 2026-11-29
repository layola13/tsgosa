#!/bin/bash
# TSSLA acceptance driver (batch 2, durable in-repo version of /tmp run1.sh).
# usage: run_case.sh <case-dir-name> [layer]
#   e.g. run_case.sh 002_array_tuple        /   run_case.sh R01_eval layer3
# Pipeline per case: translate -> audit_sa.py -> sa build -> run -> byte-diff
# against the census golden. A case dir may carry ambient.sa with host
# definitions for `declare const` ambient values; it is appended to out.sa
# before the build (missing definitions fail the build loudly).
CASE="$1"
LAYER="${2:-layer1}"
export TSSLA_TOOLS=/media/vdb/tssla/tools
export SA_STD_DIR=/content/sa_all/sci
export PATH=/tools/zig:$PATH
SA=/content/sa_all/sci/zig-out/bin/sa
TR=/media/vdb/tssla-work/tsgosa/tssla/translate.mjs
AUDIT=/media/vdb/tssla-work/tsgosa/tssla/audit_sa.py
W=/tmp/tssla-run2/$CASE
mkdir -p "$W"
cd "$W" || exit 9
if [ "$LAYER" = "layer3" ]; then
  ENTRY=/media/vdb/tssla/corpus/layer3_reject/$CASE/main.ts
  EXPECT=$(cat /media/vdb/tssla/corpus/layer3_reject/$CASE/expected_reject.txt)
  OUT=$(node $TR "$ENTRY" "$W/out.sa" 2>&1)
  RC=$?
  if [ $RC -eq 3 ]; then
    CODE=$(echo "$OUT" | sed -n 's/^REJECT \([A-Z_0-9]*\).*/\1/p')
    if [ "$CODE" = "$EXPECT" ]; then echo "PASS-REJECT $CASE ($CODE)"; else echo "WRONG-REJECT $CASE got=$CODE want=$EXPECT"; fi
  elif [ $RC -eq 0 ]; then echo "NOT-REJECTED $CASE (translated ok)"
  else echo "TERR $CASE rc=$RC: $(echo "$OUT" | head -2)"; fi
  exit 0
fi
ENTRY=/media/vdb/tssla/corpus/layer1/$CASE/main.ts
GOLD=/media/vdb/tssla/golden/$CASE.out
OUT=$(node $TR "$ENTRY" "$W/out.sa" 2>&1)
RC=$?
if [ $RC -eq 3 ]; then echo "REJECT $CASE: $(echo "$OUT" | head -1)"; exit 0; fi
if [ $RC -ne 0 ]; then echo "TERR $CASE rc=$RC: $(echo "$OUT" | head -3)"; exit 0; fi
if [ -f /media/vdb/tssla/corpus/layer1/$CASE/ambient.sa ]; then
  cat /media/vdb/tssla/corpus/layer1/$CASE/ambient.sa >> "$W/out.sa"
fi
AUD=$(python3 $AUDIT "$W/out.sa" 2>&1 | tail -1)
BOUT=$($SA build out.sa 2>&1)
if [ ! -f ./out ]; then echo "BUILDFAIL $CASE [$AUD]: $(echo "$BOUT" | head -4)"; exit 0; fi
./out > got.txt 2>err.txt
RRC=$?
if [ $RRC -ne 0 ]; then echo "RUNFAIL $CASE rc=$RRC: $(head -2 err.txt)"; exit 0; fi
if cmp -s got.txt "$GOLD"; then echo "PASS $CASE"
else echo "DIFF $CASE:"; diff <(cat "$GOLD") got.txt | head -6; fi
