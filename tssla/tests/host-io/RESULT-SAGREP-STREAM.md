# RESULT sagrep s1 lag-1 streaming (Sunny, 2026-12-15, muse DM 55190)
Assignment muse DM 55190, ack 55194: implement s1 lag-1 streaming
on plain + pure -i pread path, -c keeps old path; acceptance full
ftest, bin 30/30, threads 1/2/8, faults, eight-grid same-window
load; low-load final waits 25024. Pricing RESULT-SAGREP-STREAMPRICE
(e81186f5), JEV A_lag1_stream_exact 0.99. Stacked on task-fifo
da91d85d (main 5f661112, fifo landing still in other worker's gate
at submit time); branch task-stream, main NOT fast-forwarded.
Binary 719,552 B libc-only (base 715,960). Box 25027 load1 37-61
during segment (saturated; fault counts load-independent, times
saturated caliber). Self-built sa sci a09b0e8e (streamprice sci-own).

## Implementation
patch_stream.py regenerates translate.mjs (fda23435) from
translate-base.mjs (task-fifo tip 8dac065f). Formal patch = pricing
prototype s1 only (s0 removed) + dynamic-window deadlock fix below;
pre-fix formal output was byte-identical to prototype
translate-s1.mjs (cmp, local + box). HOST_PRELUDE pread path only:
condvar flusher on main thread, backpressure window 24 shards,
flush shard i only when contiguous bin-free done frontier
F >= end_i+98304 or all done (exact defer-binary: future NUL
chunk_start > F-98304 >= end_i), bin case drain+join then held
shards end<=chunk flushed + bin_prefix_from(frontier) re-emit +
notice iff hits>0, flushed copy-out freed for malloc reuse.
-c (flags&2) old join-then-flush tail verbatim; -n/-l/stdin
untouched; sagrep.ts unchanged.

Deadlocks: pricing fixes retained (bin-drain flushed=ns broadcast;
-c old-tail flushed=ns + cond_init; free void). NEW found by
ftest_residual big-text (5MB single line): line alignment collapses
>=24 shards to one boundary, frontier stalls at window edge with
F < end_next+98304, workers window-blocked, lag never satisfied.
Fix: dynamic window shared+232 (init 24); flusher lag-blocked with
contig==claimed and claimed-next>=window raises window +24 and
broadcasts (extra claimed shards span <=98304+alignment input
bytes, copy-out bound preserved); window reset to 24 per flush.
Regression corpus giant.txt/giantbin.bin (5MB hit line + text,
bin variant NUL after giant line) added to gen_corpus/ftest_stream.

## Correctness
- ftest_stream 59/61 exact vs GNU (plain/-i/-c/-n/-l x
  NUL@100/98303/98304/150000/1e6/8e6/15.9e6/longline/giant/
  giantbin, multi-file both orders, walk tree plain/-c, stdin);
  only fails = 2 registered stdin-pipe chunk-dependence cases
  (SA deterministic 98304 rule 585/5851 lines, GNU 878/5949 this
  run, itself chunk-dependent).
- bin repeats 30/30 exact (6 bin files x5); threads 1/2/8
  plain+-i 36/36 exact (bincheck.py).
- Regression: ftest_fifo 22/22, ftest_rcorr 151/151,
  ftest_symlink 61/61, ftest_residual 38/38, ftest_highi 100/100,
  verify.py check rc0, md5 sorted unique=1 x3 (70dc5113, sci walk).

## Faults / time (bench.py interleaved reps15, stdout /dev/null)
load1 ~54-62. high: base flt13518/13517 -> stream 4928/4803
(-64%); time median base 154.7/150.7 vs stream 168.3/163.5, min
100.2/124.8 vs 101.6/108.9: saturated median worse, min mixed.
-i: flt13518/13530 -> 4799/6047; median 149.1/152.9 vs
232.5/143.4, min 106.5/103.0 vs 136.4/86.2: mixed saturated.
-c parity (flt ~1256 both, time parity): old path confirmed.
bin50m: flt14281/14280 -> 8033/8459; time clearly faster median
235.3/250.0 vs 169.0/183.9, min 177.1/131.4 vs 128.0/116.9.
-n flt15397 unchanged (buf_par untouched, separate segment).

## Eight-grid same-window vs bgrep (grid.py, median/min ms)
Corpus regenerated after cleanup deletion (gen_corpus.py high
100MB 50% hit; gen_grid_corpus.py low 100MB 1/1024 hit lines,
tree5000 50x100 files ~3.4KB); sci-r/-l/--files on sci src.
R1 load1 53-59: median 5/8, min 4/8 vs bgrep. high 185.9/100.3
vs bg 139.9/67.1 lose; -i 146.7/100.1 vs 180.2/80.7 median win;
low 80.5/46.7 vs 71.8/34.8 lose; -c 47.6/27.1 vs 88.5/53.3 win;
sci-r 23.3/15.9 vs 18.7/15.1 lose; 5000-r 34.9/22.4 vs 40.9/27.0
win; -l 15.2/10.8 vs 18.0/11.5 win; --files 6.1/2.9 vs 11.1/6.8 win.
R2 load1 37-47: median 8/8, min 6/8. high 123.0/94.6 vs
128.7/54.1; -i 132.4/88.7 vs 197.8/84.3; low 69.7/39.7 vs
70.8/41.3; -c 36.5/28.2 vs 87.0/45.2; sci-r 17.8/10.2 vs
20.8/14.3; 5000-r 32.4/19.6 vs 41.7/24.2; -l 16.3/10.7 vs
20.8/12.1; --files 5.9/2.6 vs 11.0/5.7.
Honest caliber: at saturated load high/-i stream is slower than
base (grid base high 142.2/88.6, 103.8/63.9; -i 120.1/82.2,
94.8/75.5); faults goal met (-64%), bin case time win. True
time verdict needs low-load final on 25024 (still down, pending,
not claimed).

## Registered
-n faults 15397 (buf_par path; needs ns change + barrier/offsets).
stdin-pipe chunk dependence, notice format SA spec, -lc
pre-existing: unchanged. Low-load final pending 25024.
