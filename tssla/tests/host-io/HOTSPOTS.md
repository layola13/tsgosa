# HOTSPOTS sagrep -n barrier 单 spawn (Sunny, 2026-12-13, muse DM 51075)

Baseline: tsgosa task-hostcmdline 24e94a6d (main 3f902aa8 +
hostCmdline); HOST_PRELUDE __ts_host_grep_buf_par /
__ts_host_range_worker / __ts_host_range_run.

Hotspot (code-read, measurement pending sa build): parallel
range grep (>=4MB, nw>1) with -n and not -c (flags&3==1)
runs TWO spawn rounds: phase0 __ts_host_range_run (spawn
nw-1, main works, join nw-1) for per-segment NUL + newline
count, then phase1 __ts_host_range_run again (spawn nw-1,
join) for emit with lno_base prefix sums. Non-n emit is
already single-phase (singlephase segment), -c skips phase0
(cwalk), so only -n emit pays 2x pthread_spawn+join rounds
plus worker stack/alloc churn. Eight-grid has no -n cell;
-n large-file is the target cell (custom bench).

Fix shape: one spawn round; each worker does phase0 (if
-n), barrier-waits for all segments' nl/bin results, then
phase1 emit. Saves one spawn+join round (~nw thread
creates) per large -n file; semantics unchanged (same
results array, same prefix-sum lno_base, same bin discard).

Candidates:
A pthread_barrier: extern pthread_barrier_init/wait/destroy
  (glibc barrier_t 32B in shared+176; mutex at shared+128,
  wid counter shared+104). Worker: phase0 -> barrier_wait
  -> phase1 in one invocation; par drops second range_run
  for -n, phase field retired. Risk: new extern ABI
  (attr ptr null, count u32), barrier destroy after join.
B spin_barrier: mutex counter + generation flag in shared,
  sched_yield extern spin. No new struct ABI, but burns CPU
  while slowest segment counts newlines; oversubscription
  on saturated box makes spin costly.
C condvar: pthread_cond_init/wait/broadcast + mutex.
  More moving parts than barrier for same effect.

Blocker note: box has no own sa (segment caches cleared);
fresh sci clone at /media/vdb/sunny/sagrep-nbarrier/sci
(main c0391a63) triggered execution-risk check on clone
result 06:24 CST — not built/run inside it, awaiting muse
release (precedents DM 50670/50743). 25024 unreachable
(connection reset all entries). Local patch + JEV proceed;
verify/bench wait for release + sa build.
