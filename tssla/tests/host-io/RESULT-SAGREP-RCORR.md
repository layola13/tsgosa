# RESULT sagrep correctness residuals: GNU -R follow + big-bin alignment (Sunny, 2026-12-15)
Segment muse DM 54431. Baseline task-faults 98cbe762 (code =
task-highi 0cbe8eff, translate 0e6c533e) on task-residual
848d3450; main 5a2fa2ab untouched, no self FF. Hotspots DM
54458. JEV (jev-1.14.0): big-bin A_exact_98304_buffer 1.0
(conf 1.0), -R A_full_scope 0.92 (conf 0.88), reported DM
54462. Binary 715,016 B, libc-only. patch_rcorr.py regenerates
translate.mjs from translate-base.mjs (0e6c533e).

## GNU semantics measured (grep 3.11, gnu_matrix.py/gnu_probe2.py)
-R follows internal file/dir/external symlinks, sibling links
both searched; loop = ancestor chain, stderr "warning:
recursive directory loop", rc=2 even absent pattern; broken
internal link stderr "No such file or directory", rc=2,
continue; -R sticky (-Rr follows); single file/link operand
no prefix; no-operand -r/-R searches cwd with relative paths.
Big-bin: 98304-byte buffers; hit lines complete within buffers
before the buffer containing first NUL printed, rest
suppressed, stderr binary notice iff any match (NUL@100800
prints 1170 lines, @98303 prints 0, @98304 prints 1170,
crossing hit line suppressed, 250KB hit line + late NUL
prints 0); -c counts all, -l normal.

## Implementation
HOST_PRELUDE + sagrep.ts. Mode bit1 follow through collect /
walk_rec / par_worker / walk_slow; collect fstatat-follow
classify, broken -> stderr + arena err count into walk total;
follow mode skips expand (shards = top children); anc
(dev,ino) chain: par_worker seeds [root, shard] (root id in
shared+104/+112), walk_rec checks/pushes per descended dir,
loop warn + rc2; walk_slow stat-classifies self/children;
walk_err mutex-serialized. ts: -R sticky, no-operand -r/-R
walk cwd display "", --files -R follows (loop warn, rc2 on
error).
Big-bin: bin_prefix re-emits complete lines before
chunk_start(first NUL) via core; defer decode sites truncate
obuf + prefix + notice; par paths prefix re-emit (buf_par
data ptr, pread_par mmap fd, bin-only); serial non-dyn memchr
prescan branch. -c/-l untouched. Notice format stays SA spec.

## Correctness
- ftest_rcorr 151/151 vs GNU exact (rc/stderr modulo prog +
  notice format, walk stdout sorted): -R matrix x
  plain/-c/-l/-n/-i/-ni, linkroot, absent, single/broken/file
  operands, multi-root, stdin, sticky, no-operand cwd,
  --files -R vs GNU -R -l empty-pattern set; big-bin 16 files
  x plain/-c/-l/-n/-i/multi/stdin-small exact stdout, edge
  A/B/C/D/E/G, bintree -r/-R/-c/-n.
- ftest_symlink 61/61, ftest_residual 38/38 (R cases now GNU
  -R compare, was loud-reject assert), ftest_highi 100/100
  (big-bin cases now GNU compare, was base-parity), verify.py
  check rc0 (late-nul/large-binary asserts updated to GNU
  prefix-line behavior), md5 sorted unique=1.
- Registered divergences: FIFO in tree GNU opens and blocks,
  SA skips non-regular (not aligned); big-bin stdin via pipe
  GNU line count depends on producer chunking (SA applies
  98304 rule; rc + notice match, large-stdin exact lines not
  alignable); notice format SA spec; -lc pre-existing.

## Perf: eight-grid same-window interleaved vs bgrep, load1 4.7-6.2
repeats31 low/-c/5000-r/high/-i, 15 others, x2 rounds,
median/min ms. 8/8 median+min both rounds.
R1: high 33.64/26.91 bg 45.82/32.59 (base 31.41/25.59);
-i 31.58/25.78 bg 51.00/41.80 (base 31.47/25.98);
low 9.93/8.36 bg 14.82/12.75; -c 11.89/9.42 bg 15.00/12.08;
sci-r 7.48/5.96 bg 8.44/7.02; 5000-r 10.69/8.69 bg
13.43/10.46; -l 6.04/5.35 bg 7.82/5.69; --files 2.93/2.36
bg 5.99/3.43.
R2: high 35.27/27.85 bg 45.92/33.07 (base 36.47/26.96);
-i 38.23/27.59 bg 65.93/49.74 (base 42.18/30.74);
low 11.01/8.19 bg 15.01/11.82; -c 13.65/10.01 bg
15.88/12.65; sci-r 8.31/5.85 bg 9.86/6.23; 5000-r
11.64/8.70 bg 14.53/10.66; -l 6.83/5.53 bg 8.54/6.57;
--files 3.11/2.71 bg 5.20/4.29.
25024 low-load final still pending (banner-timeout), not
blocking.
