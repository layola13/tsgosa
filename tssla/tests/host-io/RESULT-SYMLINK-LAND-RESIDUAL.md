# RESULT symlink landing + residuals (Sunny, 2026-12-14, muse 53606)
Relay 53606: Sunny落main并打残差. Ack 53610. Hotspots DM 53630.
JEV residual -R route: B_reject_R_loud 0.98, confidence 0.97
(A implement GNU -R 0.02, C keep as -r 0.0), DM 53724/53725
landing report.

## Landing (task-symlink -> main)
Candidate task-symlink 5a2fa2ab vs main 4451cb57 FF_OK (local
fetch merge-base ancestor); diff 7 files = translate.mjs
__ts_host_is_dir HOST_PRELUDE hunk + host-io evidence. Blob sha
translate 4deedea5 / map-tsrs-type 92a495f0 / repr c42bce9e /
bridge b24b34ad verified vs candidate. Minimal worktree + own
oracle copy (SA paths patched) + self-built sa sci a09b0e8e
ReleaseFast 36,979,880 B (shared sa still missing), gate
21:26-22:18 CST, TSSLA_DATE_TZ=UTC, base tag countland.
- nameset 66 = 63 OK + 3 REJECT same-code
- gate0 F1/F3/F4 OK, F4-async REJECT; negatives 9/9 REJECT
- prim sha ab8da104af7953f0b1006c47d6152c1f9173fc31204c1f38feae59b01f094281
- oracle 169 UTC: both 61 REJECT/93 OK/15 TRANSLATED,
  verdict changes 0, sha changes 0, NEW FAILURES []
- sagrep verify.py check ALL PASS + ftest_symlink 61/61
  (translate 4deedea5, binary 709,000 B libc-only)
GATE ALL GREEN. FF main 4451cb57 -> 5a2fa2ab via GitHub API
ref update force=false; ls-remote main == task-symlink.

## Residuals (matrix measured vs GNU grep -F; bgrep -R rc2)
1. walk binary-miss notice: plain/-i walk emitted
   "Binary file X matches" for binary files with no match
   (all-miss walk rc1 + notices); GNU silent. Layer:
   defer-bin decode sites grep_buf L_CWDEC, walk_rec L_RDEC,
   par_worker L_RDEC (rr=-1-cnt, cnt=0 still noticed; other
   3 notice sites already guarded cnt>0). Fix HOST_PRELUDE
   only (patch_residual.py, base 4deedea5 -> 8feac14e):
   cnt==0 skips notice at the 3 sites.
2. -r single file/stdin root prefix: GNU no prefix, SA
   prefixed. Layer sagrep.ts multi = paths.length>1 || optR.
   Fix multi = paths.length > 1 (walk prefix inside
   hostWalk unaffected; two-file/file+dir/stdin+file keep
   prefix, -l unchanged).
3. -R: JEV B loud reject. sagrep.ts no longer maps R->optR;
   -R/-Rn/-rR hit existing unsupported-option rc2 (bgrep
   precedent). GNU -R internal-symlink follow registered
   deferred for a dedicated segment.
Notice format "Binary file X matches" vs GNU
"grep: X: binary file matches" pre-existing spec, untouched.
Binary 708,872 B libc-only no ICU.

## Correctness
- ftest_residual 38/38 exact vs GNU (rc/stdout/stderr, walk
  sorted; bin-notice format + prog-name normalized only):
  walk binmiss plain/-c/-l/-n/-i/miss-all, many-file par
  walk, -r single plain/-n/-c/-l/-i/bin/binmiss, two-file,
  file+dir, absent mixes, big binary miss/match plain/-c/-r
  (5MB pread/defer paths), stdin -r/plain/file/-rl/-rc,
  -R x4 loud reject rc2.
- verify.py check ALL PASS; ftest_symlink 61/61 regression.
- md5 sorted unique=1 x3 (many/tree walk); binmiss silent,
  binmatch notice kept.

## Perf (25027 saturated load1 7.3-9.3, interleaved)
Eight-grid repeats15 x2 (low/-c/5000-r reps31) vs bgrep:
r1 7/8 median win (sci-r 14.85 vs 14.17 lose), r2 7/8
(high 76.89 vs 74.55 lose); low/-c/-i/5000-r/-l/--files
clear wins both rounds. Changes are post-scan branch + ts
parse only; no regression attributable. Low-load final
still pending 25024 recovery.
