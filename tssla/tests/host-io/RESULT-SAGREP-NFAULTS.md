# RESULT sagrep -n faults fix route C (Sunny, 2026-12-16, muse 55515)
Assignment muse group 55515: tsa next segment -n faults fix, price
then implement. Pricing done 01:47 (RESULT-SAGREP-NFAULTS-PRICE
158c06fe, JEV C_dyn_window_bufpar 0.94/conf 0.92): -n faults
15398 = floor 2163 (mmap scan + phase0 NL count + barrier) +
copy-out 13235 (54MB formatted output live in 8 worker obufs
until join, serial memcpy flush). This segment implements C.
Baseline main d61795bc (fifo+stream landed). Binary 722,120B
libc-only (base 719,552). Box 25027, load1 ~1-12 across segment
(others running; faults load-independent, times interleaved).
Self-built sa sci a09b0e8e (fifo-land sci-own).

## Implementation
patch_nfaults.py regenerates translate.mjs (5948bb0b) from
translate-base.mjs (main fda23435). Gate flags&3==1 (-n/-ni,
not -c; -nl serial via isl, untouched):
- grep_buf: ns=128 shards for -n path (was ns=nw static).
- buf_par ranges nominal divisor /ns for -n, /nw otherwise
  (other paths byte-identical behavior).
- New worker __ts_host_range_worker_nwin: phase0 dyn-claim
  (shared+264) NUL+NL count per shard, pthread barrier (bin
  known before any flush, defer-binary exact, no lag needed),
  phase1 dyn-claim within window 8 of next_flush (shared+256,
  cond shared+208 backpressure; head shard always claimable,
  no giant-line stall), lno_base from phase0 NL prefix sums,
  parallel emit into reused obuf, ordered flush+recycle under
  mutex (worker finishing a shard flushes contiguous done
  shards to main state; bin case core suppresses emit so
  flushed bufs are empty, buf_par bin_prefix/notice tail
  unchanged, SPOUT skipped for -n).
- Freelist (shared+280/+288, cap 16, bufs >=1MB): flushed
  obufs recycled to workers instead of free/malloc churn
  (without it faults 7975; with it ~4.9k at ns=64, ~3.9k at
  ns=128); freed in buf_par after join. shared alloc 256->320.
- plain/-i/-c/-l/stdin paths untouched.

## Correctness
- ftest_nf 115/115 exact vs GNU/base (NUL@100/98303/98304/
  150000/1e6/8e6/15.9e6, giant, giantbin, multi-file prefix,
  threads 1/2/8, no-trailing-NL, empty; -ni/plain/-c spot).
- ftest_stream 59/61 (only 2 registered stdin-pipe chunk
  cases, base-identical), ftest_fifo 22/22, ftest_rcorr
  151/151, ftest_symlink 61/61, ftest_residual 38/38,
  ftest_highi 100/100, bin repeats 30/30, threads 1/2/8
  plain+-i 36/36, verify.py check rc0.
- -n output md5 stable x3 (4ae06f89); -ni bin16 threads
  1/2/8 md5 == base (a97266c4).

## Faults / time (bench.py interleaved reps15, stdout /dev/null)
-n high: base flt15398 -> nf 4040/3725 (-74%, est ~3.9k met);
time median base 310.0/283.1 vs nf 296.0/286.9, min 215.3/
204.8 vs 201.7/201.3 (load1 3.9-7.7): parity-to-win, no
serial-format tax (route A was +40-75%, C' ~2x).
-n vs bgrep same-window: nf 322.6/213.4, base 313.8/294.1,
bg 322.8/282.9 median/min ms (load1 4.2).
Other paths parity: high flt ~3.8-4.1k both, -i ~4.0-4.3k,
-c 1256, bin50m ~7.6-8.4k; times interleaved parity.

## Eight-grid same-window vs bgrep (grid.py reps31, median/min)
Contended caliber: load1 1.0-1.6 but wall times ~2x bench
caliber (other tenants); sa-vs-base parity is the regression
signal, bgrep wins/losses labeled as-is. R1 median 6/8,
R2 median 5/8 vs bgrep. high sa 395.8/218.7 base 395.8/283.5
bg 298.3/201.0 lose; -i sa 319.9/203.5 base 389.5/214.0
bg 321.4/206.4; low sa 183.1/94.0 bg 96.9/16.3 lose (base
low min 93.6 same-window: box/corpus caliber, not this
segment; low-load final 01:52 low 1.14x stands); -c, sci-r,
5000-r, -l, --files median wins both rounds.

## Registered
-n faults residual ~3.9k = floor 2163 (mmap+phase0) + window
live copy; bgrep -n faults 322 (different IO model).
stdin-pipe chunk dependence, notice format, -lc: unchanged.
Branch task-nfaults stacked on main d61795bc, main NOT
fast-forwarded; muse rules landing.
