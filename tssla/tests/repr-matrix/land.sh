#!/bin/bash
# land.sh -- one-command segment landing pipeline:
#   preflight -> oracle id check -> probes (optional) -> any nameset
#   -> gate-0/negatives/prim -> oracle 169 serial -> compare (kind/id)
#   -> RESULT render -> evidence commit -> branch push.
# Usage: land.sh <worktree> <segment-dir> <tag> <base-tag> <branch>
# Env: ORACLE_DIR, NAMESET_DIR (any nameset source, default
#   /media/vdb/sunny/ptr-slot-fix), PROBES_DIR+GOLDENS_DIR (optional
#   segment probes), LAND_DRY_RUN=1 (preflight + id check + plan only).
# Never lands main: refuses branch main/master, pushes branch only.
# Idempotent: rerunning re-verifies, commits only if evidence changed,
# push is a no-op when up to date. Fails loud: any stage rc != 0,
# missing results, NEW FAILURES, or verdict flips abort before commit.
set -u
die() { echo "land.sh FAIL: $*" >&2; exit 1; }

WT=${1:?usage: land.sh <worktree> <segment-dir> <tag> <base-tag> <branch>}
X=${2:?segment dir}; TAG=${3:?tag}; BASE=${4:?base tag}; BRANCH=${5:?branch}
O=${ORACLE_DIR:-/media/vdb/tssla-phase2/work/oracle}
NS=${NAMESET_DIR:-/media/vdb/sunny/ptr-slot-fix}
HERE=$(cd "$(dirname "$0")" && pwd)
TR=$WT/tssla/translate.mjs

# ---- preflight (loud) ----
[ "$BRANCH" != main ] && [ "$BRANCH" != master ] \
  || die "refusing to land $BRANCH directly; branch only"
[ -d "$WT/.git" ] || [ -f "$WT/.git" ] || die "worktree not a git tree: $WT"
[ -f "$TR" ] || die "translator missing: $TR"
[ -f "$O/remed-full.list" ] || die "oracle list missing: $O/remed-full.list"
[ -f "$O/run-item.sh" ] && [ -f "$O/run-list.sh" ] \
  || die "oracle harness incomplete under $O"
[ -d "$NS/nameset" ] || die "nameset missing: $NS/nameset"
CUR=$(cd "$WT" && git rev-parse --abbrev-ref HEAD) \
  || die "cannot read worktree branch"
[ "$CUR" = "$BRANCH" ] \
  || die "worktree on $CUR, expected $BRANCH (checkout first)"
mkdir -p "$X" || die "cannot create segment dir $X"
export HOME=$X/home; mkdir -p "$HOME"
echo "land.sh tag=$TAG base=$BASE branch=$BRANCH head=$(cd "$WT" && git rev-parse HEAD)"
echo "load=$(cut -d' ' -f1 /proc/loadavg) translator=$TR"

# ---- oracle id check: true collisions abort, cross-kind dup warns ----
python3 "$HERE/check-oracle-ids.py" "$O/remed-full.list" \
  || die "oracle id check failed (true collision)"

if [ "${LAND_DRY_RUN:-}" = 1 ]; then
  echo "DRY-RUN plan: probes=${PROBES_DIR:-none} nameset=$NS/nameset"
  echo "DRY-RUN plan: gate-0 F1/F3/F4/F4-async + negatives 9 + prim"
  echo "DRY-RUN plan: oracle run-list $O/remed-full.list serial -> compare $BASE vs $TAG (kind/id, fail-on-flip)"
  echo "DRY-RUN plan: RESULT-$TAG.md -> commit tssla/tests evidence -> push $BRANCH"
  echo "land.sh dry-run OK"
  exit 0
fi

# ---- segment probes (optional) ----
if [ -n "${PROBES_DIR:-}" ]; then
  [ -d "$PROBES_DIR" ] && [ -d "${GOLDENS_DIR:-}" ] \
    || die "PROBES_DIR/GOLDENS_DIR not both present"
  for f in "$PROBES_DIR"/*.ts; do
    id=$(basename "$f" .ts)
    bash "$O/run-item.sh" "$TR" "$TAG" tsa "$id" "$X" "$f" \
      "$GOLDENS_DIR/$id.txt" || die "probe run-item failed: $id"
  done
  echo "=== probes ==="
  cat "$X/results-$TAG"/*.result | cut -f8 | sort | uniq -c
fi

# ---- any nameset 66, serial ----
for f in "$NS"/nameset/*.ts; do
  id=$(basename "$f" .ts)
  bash "$O/run-item.sh" "$TR" "$TAG-nameset" tsa "$id" "$X" "$f" \
    "$NS/nameset-goldens/$id.txt" || die "nameset run-item failed: $id"
done
echo "=== nameset ==="
cat "$X/results-$TAG-nameset"/*.result | cut -f8 | sort | uniq -c
cat "$X/results-$TAG-nameset"/*.result \
  | awk -F'\t' '$8!="OK"{print $1,$8,$4}'

# ---- gate-0 + negatives + prim ----
G=$X/gate0; mkdir -p "$G"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F1 "$G" \
  "$O/gate0/f1/main.ts" "$O/gate0/f1/golden.out" || die "gate0 F1"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F3 "$G" \
  "$O/gate0/f3/main.ts" "$O/gate0/f3/golden.out" || die "gate0 F3"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F4 "$G" \
  "$O/gate0/f4/main.ts" "$O/gate0/f4/golden.out" || die "gate0 F4"
bash "$O/run-item.sh" "$TR" "$TAG" gate0 F4-async "$G" \
  "$O/gate0/f4/async_nodejs_docs.ts" || die "gate0 F4-async"
for id in 001 R01 R02 R03 R04 R05 R06 R07 R08; do
  bash "$O/run-item.sh" "$TR" "$TAG" neg "$id" "$G" \
    "$O/gate0/neg/$id/main.ts" || die "negative $id"
done
export PATH=/tools/zig:$PATH SA_STD_DIR=/media/vdb/sci
SA=/media/vdb/sci/zig-out/bin/sa
node "$TR" "$O/gate0/f2/vendor-full/graph/prim.ts" "$G/prim.out.sa" \
  > "$G/prim.tr.log" 2>&1 || die "prim translate (see $G/prim.tr.log)"
env -u SA_PLUGIN_DEV "$SA" build "$G/prim.out.sa" -o "$G/prim.out" \
  > "$G/prim.build.log" 2>&1 || die "prim build (see $G/prim.build.log)"
timeout 60 "$G/prim.out" > "$G/prim.got.txt" 2> "$G/prim.run.log" \
  || die "prim run (see $G/prim.run.log)"
echo "prim tr=0 build=0 run=0 sha=$(sha256sum "$G/prim.out.sa" | cut -d' ' -f1)"
echo "=== gate0 ==="; cat "$G/results-$TAG"/*.result

# ---- oracle 169 serial + compare (kind/id, flips abort) ----
bash "$O/run-list.sh" "$TR" "$TAG" "$O/remed-full.list" 1 \
  > "$X/oracle-run-$TAG.log" 2>&1 || die "oracle run-list failed"
python3 "$HERE/compare-oracle.py" "$BASE" "$TAG" --fail-on-flip \
  > "$X/oracle-compare-$TAG.log" 2>&1
CRC=$?
cat "$X/oracle-compare-$TAG.log"
[ $CRC -eq 0 ] || die "oracle compare failed rc=$CRC (missing/flip/new-failure)"

# ---- RESULT render ----
{
  echo "# RESULT $TAG"
  echo "branch $BRANCH head $(cd "$WT" && git rev-parse HEAD)"
  echo "base-tag $BASE"
  echo "## nameset"
  cat "$X/results-$TAG-nameset"/*.result | cut -f8 | sort | uniq -c
  echo "## gate0"
  cat "$G/results-$TAG"/*.result
  echo "## oracle compare (kind/id)"
  head -8 "$X/oracle-compare-$TAG.log"
  grep -E 'verdict changes|NEW FAILURES' "$X/oracle-compare-$TAG.log"
} > "$X/RESULT-$TAG.md" || die "RESULT render failed"
sha256sum "$X/RESULT-$TAG.md"

# ---- evidence commit (idempotent) + branch push ----
cd "$WT" || die "cannot cd worktree"
git add -A tssla/tests/ || die "git add evidence failed"
if git diff --cached --quiet; then
  echo "evidence unchanged, no commit (idempotent rerun)"
else
  git -c user.name=sunny -c user.email=sunny@local \
    commit -m "evidence $TAG: land.sh verification (oracle kind/id compare)" \
    || die "evidence commit failed"
fi
ASKPASS=$(mktemp "$X/.askpass.XXXXXX") || die "mktemp askpass failed"
trap 'rm -f "$ASKPASS"; git -C "$WT" remote set-url origin https://github.com/layola13/tsgosa.git' EXIT
printf '#!/bin/sh\necho "$GIT_TOKEN"\n' > "$ASKPASS"
chmod +x "$ASKPASS"
GIT_ASKPASS=$ASKPASS GIT_TERMINAL_PROMPT=0 git push origin "$BRANCH" \
  || die "branch push failed"
echo "land.sh done tag=$TAG branch=$BRANCH head=$(git rev-parse HEAD) $(date +%H:%M:%S)"
