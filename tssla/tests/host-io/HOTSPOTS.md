# sagrep parallel walk hotspots (muse DM 49437)

Baseline bench15 (sagrep-low): 5000/-r 46.1ms 1.81x vs rg-j8 (beats rg-j1/grep;
余差 = rg 8 线程并行), sci/-r 17.6ms 1.21x, sci/-l 12.7ms 1.13x,
sci/--files 6.2ms 0.91x. Single-file grids (low/high/-c/-i) unaffected by walk.

Corpus shape: 5000 = 100 top dirs x 50 files; sci/src = 27 top dirs + ~46 top
files, 73 top entries. Box nproc=8. Top-level sharding gives 100/73 shards,
enough for 8 workers with atomic/mutex counter load balancing; deeper
imbalance (one huge subtree) remains a registered risk.

Probe PASS (sagrep-low): vtable const + ffi_wrapper assume_safe +
pthread_spawn/sa_pthread_join in HOST_PRELUDE, no translator surface.

Risks: SA alloc thread-safety under concurrent grep_fd grow / walk_slow
fallback; per-worker disp/state/readbuf required; output order unspecified
(verify compares -r/--files sorted; rg -r order also unspecified); binary-file
stderr writes may interleave; error/match totals must sum per worker with the
-1e9-per-error encoding preserved.
