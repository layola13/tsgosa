# HOTSPOTS symlink-land + residuals (Sunny, 2026-12-14, muse 53606)
Relay 53606: Sunny落main并打残差. Ack 53610 already sent.

## Land
Candidate task-symlink 5a2fa2ab vs main 4451cb57: FF_OK (local
fetch merge-base ancestor), diff 7 files = translate.mjs
__ts_host_is_dir HOST_PRELUDE hunk + host-io evidence. Blob sha
translate 4deedea5 / map-tsrs-type 92a495f0 / repr c42bce9e /
bridge b24b34ad == box sagrep-symlink files. Minimal worktree +
own oracle copy + self-built sa sci a09b0e8e, land-own.sh gate
(nameset/gate0/neg/prim/oracle169 UTC vs countland base) then
FF main via GitHub API force=false + ls-remote readback.

## Residual matrix (GNU -F spec; bgrep -R unrecognized rc2)
1. walk binary-miss notice: SA plain/-i walk emits
   "Binary file X matches" for binary files with NO match
   (also all-miss walk rc1 with notices); GNU silent, notice
   only on binary match. -n/-c/-l walk already correct.
   Layer: defer-bin decode sites grep_buf L_CWDEC (26611),
   walk_rec L_RDEC (27758), par_worker L_RDEC (28136):
   rr=-1-cnt, cnt=0 miss still falls into bin_notice.
   Other 3 sites (pread_par/grep_buf_par/buf_core final)
   already guard cnt>0. Fix: cnt==0 skip notice at 3 sites,
   HOST_PRELUDE only, hot path untouched (post-scan branch).
2. -r single file root prefix: GNU no prefix (plain/-n/-c),
   SA prefixes; two files / file+dir / dir walk prefix both.
   Layer: sagrep.ts `multi = paths.length > 1 || optR`.
   Fix: multi = paths.length > 1 (ts layer; walk prefix is
   inside hostWalk, unaffected). Check stdin/-l edges vs GNU.
3. -R: GNU follows internal symlinks (file+dir), broken ->
   stderr No such file, loop -> warning recursive directory
   loop, rc2; SA treats -R as -r (ts ch r||R -> optR).
   bgrep rejects -R rc2 unrecognized. Options:
   A implement -R follow in walk_rec/collect/par (dt=10
     follow, ancestor dev+ino loop stack, broken err+rc2,
     flags bit from ts) - full GNU compat, walk hot path
     branch + parallel collect complexity, loop/perf risk.
   B reject -R loud rc2 unsupported option (existing ts
     mechanism, bgrep precedent), register -R follow as
     deferred; honest failure instead of silent -r semantics.
   C keep -R as -r, document only.
Notice format "Binary file X matches" vs GNU
"grep: X: binary file matches" is pre-existing everywhere
(verify.py spec), out of scope.
