# HOTSPOTS low/-c remaining wall (Sunny, 2026-12-13, muse group 51420)

Baseline task-lowc 076437be: low 20.52ms 1.212x,
high/-c 25.21ms 1.244x vs bgrep (load ~9.5).
Startup sagrep 1.55 vs bgrep 2.26 already ahead, so
scan-side gap ~4.3ms low / ~5.7ms -c.

C probe on box (load 6.2, fresh mmap per rep, j8,
best/med ms): touch-only (faults) low 1.98/2.69;
low cur memchr-z+NUL 6.13/8.32; z-only 4.77/6.62
(NUL pass ~1.4-1.7ms); strcspn-z fused-NUL
6.76/10.08 WORSE (glibc strcspn slower than memchr);
pread par 18.9/26.7 dead; seqread+scan 27.7 dead;
j16 low cur 5.18/7.54 better med.
High -c: cur z+NL 6.69/10.90; strcspn z+NL
8.24/12.49 worse; memmem+NL 14.7/17.8 dead;
j16 6.28/7.73 much better med.

Key: pure C scan 6-11ms vs sagrep wall 20-25ms
(startup 1.55). Remaining wall is NOT memchr
bandwidth: candidates (a) load-window difference
(bench load 9.5 vs probe 6.2, bgrep same-window
still ahead), (b) SA-layer overhead: spawn/barrier/
join, obuf malloc seglen+1MB per worker (mmap
threshold churn), per-hit SA loop (-c 625k hits:
memchr+memcmp+NL memchr calls from SA code),
segment setup/flush/write path, (c) thread cap 8
on 8-CPU loaded box - j16 hides fault/sched
latency in probe medians both grids.

Plan: instrument first (env-gated phase timers in
prelude: spawn/scan/flush per worker), thread cap
sweep 8/12/16, obuf malloc size trim, -c per-hit
call trim (SWAR NL scan / skip memcmp fast path).
Dead ends registered: strcspn fusion, pread,
seqread (re-confirmed), MAP_POPULATE/madvise
(prev segment).
