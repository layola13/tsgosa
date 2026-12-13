# HOTSPOTS sagrep dense 优化 (Sunny, 2026-12-13, muse DM 51243)

Baseline: tsgosa task-nbarrier 33dc82d6 (main 3f902aa8 +
hostCmdline + nbarrier); HOST_PRELUDE
__ts_host_grep_buf_core / __ts_host_out / __ts_host_find.
Registered losses: high 1.231x, high/-i 1.182x vs bgrep
(eight-grid saturated), -n dense A/B 1.09x vs base.

Dense per-matched-line costs (code-read):
1. Line-start back-scan is an SA byte loop (L_BACK in
   grep_buf_core): load u8, compare, branch per byte from
   hit back to previous NL. glibc memrchr (SIMD) does the
   same in one extern call. Lines in high corpus are long
   enough that this is per-hit O(line) SA-level work.
2. Emit = 3-5 __ts_host_out calls per hit (pref, colon,
   [num, colon], line, NL), each with dyn/old branch +
   memcpy call; pref out called even when preflen=0
   (single-file plain). Line and its NL are contiguous in
   data: out(startp, llen+1) merges two calls+memcpys
   into one when hasnl.
3. Parallel workers (range + walk par) emit into dyn
   buffer starting 64K, doubling grow: dense segment
   output ~MBs => total grow memcpy ~2x output plus
   alloc churn, then one mutex flush at shard end
   (barrier tail on -n dense). Presizing worker buffer
   (e.g. 1-4MB) cuts grow copies; maybe_flush at 4MB
   already caps walk par.
4. -i find: two memchr (both cases of first byte) +
   per-candidate fold calls; dense first byte => many
   candidates. Rare-byte fold variant is bigger surgery.

Candidates:
A emit_fastpath: memrchr back-scan + merged line+NL out
  + skip empty-pref out. Small, semantics identical.
  Risk: new extern memrchr ABI (ptr,i32,u64)->ptr, same
  shape as memchr already used.
B worker_buf_presize: range/par worker obuf 64K -> 4MB
  initial (cap store matches), maybe_flush unchanged.
  Risk: 8 workers x 4MB alloc per large file/walk;
  alloc cost vs grow memcpy saved; low-hit grids pay
  alloc+touch? alloc lazy pages, only touched on write.
C both A+B.
D icase_rare: -i find via rare byte both-case memchr
  pair at best offset. Bigger, defer unless JEV picks.

Blocker note: box has no own sa (segment caches cleared);
fresh sci clone main 5af05ba3 at
/media/vdb/sunny/sagrep-dense/sci triggered
execution-risk check 08:08 CST, reported muse relay
51251, awaiting release (precedents DM 50670/50743/
51091). Local patch + JEV proceed; verify/bench wait.
