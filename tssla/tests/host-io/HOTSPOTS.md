# HOTSPOTS sci/-r vs bgrep (Sunny, 2026-12-13, muse DM 51689)
Base task-lowrl 057278f9 (main e9609690). 25024
a2fc277fcc51 load ~0.5-0.8, sci 547 files/10.7MB,
allocator hits 13532 lines / 1.34MB output.
Lowrl eight-grid sci/-r 0.993/1.004/1.016 parity.

Measured (hot.py reps25 devnull, med/min ms):
sci/-r j1 11.28 j2 7.72 j3 6.31 j4 5.31 j5 5.18
j6 5.42 j8 5.48 default(cap4) 5.37; bgrep 6.36/5.08
(high variance); -l j4 4.72 j6 4.50 j8 4.31;
--files 1.37; -rc j4 5.19; miss j4 4.89 vs bgrep
5.36; startup 0.91. Emit share ~0.4ms at j4
(hit-miss), scan+walk miss floor 4.89.

C probe collect+expand mimic: top=80 dirs=28,
expanded=404 shards (13 dirs/391 files, max shard
runtime/sa_std 1105KB, next file 507KB); serial
collect 0.03-0.06ms, expand calloc 0.23-0.33ms,
malloc 0.24-0.29ms, parallel4 expand 0.32-0.42ms
(spawn cost > saving). Collect/expand
parallelization is a dead end at this scale;
serial phase is ~5% and mostly opendir/readdir.

Real walls:
1. Emit: 13532 hits x 2 out() calls (prefix,
   line+NL), each load/grow-check/memcpy/store;
   walk flush threshold 64K vs 256K obuf ->
   ~5 mutex write flushes/worker for 1.34MB.
   Fuse plain emit into one reserve+memcpy-parts
   call; raise walk flush threshold toward obuf.
2. Balance/cap: cap4 default but j5 best (-0.14ms);
   lvl3 expand -> 539 shards, max 507KB single
   file, better balance for cap5/6. -l prefers j8
   (already winning; cap by flags possible).
3. Shard/arr alloc zeroing in collect/expand
   (404 shards): malloc switch ~0.05ms.

Plan: HOST_PRELUDE only: fused plain emit +
flush threshold + cap5 (256<=count<768) + second
expand pass + malloc shards; verify+targeted+
eight-grid repeats15 vs bgrep on 25024, watch
5000/-r (count100, cap/expand excluded) and -l.
