# RESULT sagrep low route A s256 (Sunny, 2026-12-16, muse DM 55986)

Assignment muse DM relay 55986 09:27 CST: "Sunny low route
ruling: A s256 now implement+gate ftest eight cells faults
disclose high trade. Then C per-shard trim next segment.
B nw cap held pending low-load window. E rejected."
Start group relay 55997. This segment is A only; C is the
next segment, B/E not done. Pricing basis:
sagrep-lowprice RESULT sha 62e24ae4 (JEV C 0.39/A 0.37
near tie; muse ruled A first).

## Implementation

One-line change in `__ts_host_grep_fd_pread_par`
(translate.mjs line 26568): plain shard divisor
131072 -> 262144 (128K -> 256K shards, 763 -> 381 shards
per 100MB). `patch_s256.py` regenerates translate.mjs
from translate-base.mjs (main 3fc70e90, blob 2d14af96);
new translate blob 1b1f8115, same size 1,101,873 B,
diff exactly one line (verified on 25027 and 25024,
identical blobs both boxes). Scope verified in source:
flags&2 (-c) keeps divisor 196608; -n buf_par divisors
(2097152) untouched. Pure -i shares the plain divisor
(pread gate), so -i shard count halves too -- disclosed
below in faults. sagrep.ts unchanged (blob 1de5d81a).
Binary rebuilt 722,120 B libc-only on both boxes
(25027 sha in ftest.log; 25024 sha 76c815cd).

## Gate (25027, hostname 0bjhddea-RWzdJRUy7S, sa fifo-land/sci-own sci a09b0e8e sha 2f0472c0)

- nameset 66 = 63 OK + 3 REJECT same codes
  (any-destructure-rest / tail-fn / x10-union-elem).
- gate0 F1/F3/F4 OK (shas 78126d0e/9282bae1/7412ef66,
  same as nfaults-land), F4-async REJECT.
- negatives 9/9 REJECT same codes.
- prim sha ab8da104...f094281.
- oracle 169 (TSSLA_DATE_TZ=UTC, serial, vs nfaultsland
  baseline): completed 14:38 CST (submitted at 102/169
  11:48 under load1 8-24 to meet muse 11:40 accounting
  point, compare updated here after). items 169,
  missing [] both sides; verdict counts both
  61 REJECT / 93 OK / 15 TRANSLATED; verdict changes 0;
  sha changes 0; NEW FAILURES [].
  (oracle-compare-s256.log; land RESULT-s256.md sha
  c1ed4548 on box.)
- ftest (ftest.log): verify.py check rc0; ftest_nf
  115/115; ftest_stream 60/61 (only FAIL big stdin pipe
  registered item, lines 585/878); bin 30/30; threads
  1/2/8 plain+i 36/36; fifo 22/22; rcorr 151/151;
  symlink 61/61; residual 38/38; highi 100/100.
- md5 sorted unique=1 (25ebb5b8 x3); -n md5 x3 stable
  (4ae06f89); plain/-i/-c/low md5 identical base vs s256.

## Faults disclosure (muse explicit; 25027 contended load1 5.8-6.1, interleaved reps15, minflt median, bench_faults.out)

cell   base R1/R2   s256 R1/R2   change
low    1179/1175    1382/1448    +17%/+23%
high   4112/3860    6704/6206    +63%/+61%
-i     4442/4430    6492/6550    +46%/+48%
-c     1208/1207    1209/1211    flat
-n     3829/3931    3835/4144    ~flat

High trade disclosed plainly: high faults rise ~+61-63%
in this contended same-window measurement, worse than
the pricing estimate +45% (pricing base 4.9k -> 7.1k;
here base measured 3.9-4.1k, s256 6.2-6.7k; window live
pages vary with scheduling). Still far below pre-stream
13.5k; bgrep high faults 319 for scale. -i faults rise
+46-48% because -i shares the plain divisor. Low cpu-min
58.4/60.3 -> 48.4/50.4 ms (-17%/-16%), consistent with
pricing cpu -15%. -c/-n flat as designed.

## Eight cells (25024 new instance b8b97e28cd3c, Xeon 8c no AVX-512, grid24.out)

Build note: 25024 has no oxc-parser (lowfinal4 cleanup
cleared node_modules), so sagrep-s256.sa generated on
25027 (sha256 70b65866, 436,724 B) was transferred in
64KB chunks, sha-verified on 25024, and built there with
sa (sci a09b0e8e) -> 722,120 B libc-only. Corpus
regenerated same definition; spot checks all pass
(high-c 595239 = bg = rg, low-c 1162, sci-r sorted diff
0 lines, --files 547, high md5 sa = rg).
Load: background load1 0.74-0.84 before grid (24OC
opencode on box), in-grid 1.5-3.32, per-cell recorded.
Baseline 09:27 lowfinal4 (main 3fc70e90, bg load1
1.07-1.16): absolutes this run are slower on both sides
(high sa 31.16 vs 27.17, bg 39.01 vs 35.10) despite lower
background load -- instance clock/placement drift between
runs; ratios are same-window only, cross-run ratio moves
carry that drift.

median sa/bg R1/R2 (baseline R1/R2):
high    0.80/0.84  (0.77/0.76)
-i      0.61/0.61  (0.56/0.62)
low     1.04/1.06  (1.20/1.18)  still only stable losing cell
-c      0.85/0.86  (0.79/0.80)
sci-r   1.03/0.98  (0.91/0.86)
5000-r  0.83/0.83  (0.83/0.84)
-l      0.85/0.97  (0.84/0.89)
--files 0.66/0.70  (0.69/0.68)

Median wins vs bgrep R1 6/8 (low + sci-r lose), R2 7/8
(low only); min R1 6/8, R2 6/8 (low + sci-r min 1.00/1.02);
vs rg-j8 8/8 both rounds median+min. Low improved
1.20/1.18 -> 1.04/1.06, not yet <=1.00. sci-r is walk
path (small files, pread_par not engaged), so s256 does
not touch it; its ratio move is run drift, disclosed not
hidden. High ratio move 0.77->0.80/0.84 carries drift
plus the faults trade above.

## Submission

tsgosa branch task-s256 stacked on main 3fc70e90 (not
FFed; landing + C segment scheduling await muse ruling).
sala sagrep-tsa-sunny synced. Evidence in
~/workspace/v_extends/sagrep-s256/ mirrored box
/media/vdb/sunny/sagrep-s256/ (25027) and
/content/sunny-s256/ (25024 grid). First submit
task-s256 184a50c8 / sala d89db6ac at oracle 102/169;
this RESULT revision carries the completed oracle
compare. Segment caches/corpus cleared same round,
source trees kept.
