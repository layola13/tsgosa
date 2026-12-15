# RESULT sagrep fifo divergence + low-load prep (Sunny, 2026-12-15)
Segment muse DM 54550 phase2 (phase1 rcorr landing: FF clean verified
main 5a2fa2ab ancestor, diff translate.mjs+sagrep.ts+host-io evidence
28 files; box clone of task-rcorr triggered execution-risk check,
clone left untouched/registered /media/vdb/sunny/rcorr-land/repo,
bypass ruling requested muse DM 54560, pending at write time).
Baseline task-rcorr 5f661112 (translate 7ed7a2a4). Hotspots DM
54569. JEV jev-1.14.0 A_full_gnu_R_fifo 0.64 conf 0.52 (B 0.13,
C 0.22, D 0.01), DM 54571. Binary 715,960 B libc-only.
patch_fifo.py regenerates translate.mjs from translate-base.mjs.

## GNU semantics measured (fifo_matrix.py/fifo_matrix2.py, timeouts)
Correction to rcorr registration: GNU -r tree SKIPS fifos (SA
already matched); blocking is -R only. GNU -R opens fifos in tree
(blocks without writer), with writer searches with prefix,
-Rc/-Rl/-Rn include fifo; symlink-to-fifo opened. GNU fifo operand
blocks/reads (SA already aligned). bgrep -r tree BLOCKS on fifo
(diverges GNU), --files regular only, -R rc2. /dev/null GNU=SA rc1.
Extra found: sagrep --files -R <dir> printed literal "-R" as path.

## Implementation
HOST_PRELUDE + sagrep.ts. kind=3 fifo-file in follow mode only at
collect/walk_rec (dt=1, stat fmt=4096, follow-stat fmt=4096) +
walk_slow self-stat fmt=4096; par_worker/walk_rec kind3 stream
route via grep_fd (no read-fast partial chunk); grep_fd short-read
no longer EOF for non-regular (reg_slot from fstat; slow-writer
pipes read to EOF; also fixes fifo-operand truncation). --files -R
lists fifos; sagrep.ts options parse after --files (order fix;
--files -x now unsupported-option rc2, was path print).

## Correctness
- ftest_fifo 22/22 vs GNU exact (rc/stdout sorted/stderr norm):
  -R plain/-c/-l/-n/-i/-ni/absent with writers, -r skip, slow
  writer (0.6s pause mid-stream), big fifo >256K -Rc, fifo operand
  plain/-c/slow/big/-r/-R, no-writer both block (timeout parity),
  --files -R list+order, --files plain regular only.
  Ftest note: same fifo opened twice (link + target in tree) races
  writer reopen vs reader close; linkpipe target kept outside tree.
- Regression: ftest_rcorr 151/151, ftest_symlink 61/61,
  ftest_residual 38/38, ftest_highi 100/100, verify.py check rc0,
  md5 sorted unique=1 x3 (sci walk).
- Registered: -l fifo stream-accumulates to EOF before listing
  (GNU lists at first hit; output/rc same, timing differs);
  notice format SA spec; -lc pre-existing; big-bin stdin chunking.

## Perf: eight-grid same-window interleaved vs bgrep, load1 13-18 saturated
repeats31 low/-c/5000-r/high/-i, 15 others, x2, median/min ms.
R1 7/8 median win (sci-r 17.02/10.85 vs bg 15.27/11.46 median
lose/min win), R2 8/8 median+min. high 72.73/60.38, 73.73/50.82
vs bg 87.13/61.95, 74.77/57.76 (base 80.82/56.97, 72.14/51.54);
-i 71.08/48.48, 71.79/52.80 vs bg 99.64/58.01, 101.09/69.29;
low 23.42/15.36, 21.75/15.92 vs bg 43.38/21.03, 40.01/21.67;
-c 24.17/17.83, 24.25/19.51 vs bg 50.92/23.64, 48.72/26.34;
5000-r 16.93/13.53, 18.11/13.15 vs bg 24.18/17.45, 25.04/16.82;
-l 12.02/7.35, 10.77/7.22 vs bg 13.55/9.86, 16.28/7.58;
--files 3.16/2.30, 3.17/2.51 vs bg 7.60/3.89, 7.94/5.13.
No regression vs base attributable (classification branch only).

## Low-load final prep
25024 three entries banner-timeout 2026-12-15 ~12:05 CST, still
down. Prep checklist LOWLOAD-PREP.md: grid.py ready (corpus in
sagrep-rcorr dir on 25027; rebuild corpus + bgrep + sa on 25024,
25027 binaries SIGILL on EPYC AVX-512, rebuild sagrep on-box).
Final test pending 25024 recovery, not blocking.
