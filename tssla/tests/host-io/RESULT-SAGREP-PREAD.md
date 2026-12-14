# RESULT sagrep pread plain fault layer (Sunny, 2026-12-14, muse 53265)

Base: tsgosa task-lowrw 7e7511c9 (main 8730d07f + task-scirffi
36a09336 + task-5000r c7f54d16), sala sagrep-tsa-sunny 481cfd71.
Hotspots relay 53279. JEV: B_mmap_nominal_fix 0.54, confidence
0.39 (A_pread_small_shard 0.30, C_both_ab 0.16, D 0.00), relay
53280; B run as control, shipped pread by measurement.

## Layer (25027 load~2-3, interleaved reps31 median/min ms)
- low: sa-base 13.0/11.2-11.7 vs bgrep 10.4/9.1-9.4.
- C probe (rare+NUL memchr, nw8): mmap static8 13.0/10.8, mmap
  dyn true-2MB 10.7/9.3, 1MB 10.7/9.3; pread dyn 2MB 16.2/11.7,
  1MB 11.6/9.6, 512K 9.9/6.3, 256K 8.8/6.5, 128K 6.9/5.2,
  96K 6.5/4.8, 64K 7.3/5.7. Small-shard pread removes mmap
  fault layer (sa faults 2134 vs bg 531) and shard tail.
- Finding: lowrw dyn ranges nominal=dlen*i/nw, not /ns; shards
  past nw empty, dyn was effectively nw static shards.
- Dead ends / controls: nomfix (nominal /ns, 2MB) low
  13.30/11.26, 13.24/11.14 vs base 14.09/11.57, 12.94/11.68 —
  small, not shipped. pread 256K/512K high disaster from
  per-shard emit handover malloc churn (256ca high 54.5/40.5);
  align window 64K copy volume (128c low 9.83/8.74 vs 128ca
  8.10/6.74); shared+136 mode flag overlapped mutex struct,
  moved to +168 (mutex at +128, 40B).

## Change (HOST_PRELUDE only, patch_pread.py mode pread128ca)
- Plain flags only (flags&15==0), regular file >=4MB: new
  pread par path at both grep_fd mmap sites (direct + dyn-state
  walk path); -n/-c/-i/-l and small files keep mmap/read paths.
- ns = dlen/128K clamped [nw,2048], nw<=8; workers claim via
  mutex counter, self-align start/end to line boundaries
  (4K pread window + memchr NL, chunked long-line fallback,
  same partition semantics as mmap ranges), pread shard into
  reused segbuf, existing grep_buf_core (flags+16 defer-bin),
  worker obuf/state reuse, copy-out <=1MB else handover,
  obuf cap seglen+64K, ordered flush, binary notice logic
  replicated. +@extern pread.
- patch_pread.py pread128ca regenerates translate from base
  6478cdde (lowrw final); final translate sha 45dab227.

## Correctness
- verify.py check ALL PASS (new + base).
- ftest 99/99 exact stdout+stderr+rc vs base: low/high/bigbin/
  bignobin-no-final-NL/bigbound/bigempty/biglong(300K line)/
  biglong2(5MB line)/bigedge(needle at every 128K boundary)/
  exact4m/under4m/over4m x plain/-n/-c/-l/-i/-n-i/-i-c/miss,
  plus -r bigtree and multi-file. md5 exact unique=1 x3 files.
- Binary 679880B libc-only, no ICU (self-built sa sci a09b0e8e
  ReleaseFast + sa-std-static).

## Perf (25027 load~2.2-2.4, 25024 reset; interleaved)
low reps31: sa 8.10/6.74, 8.43/6.84 vs base 13.28/11.49,
13.53/11.69 vs bg 11.13/9.38, 11.13/9.48 — clear win bg
(~0.73x median). high reps15: sa 30.46/25.38, 29.60/25.55 vs
base 40.44/35.28, 40.35/35.21 vs bg 39.45/30.39, 38.82/29.13
— clear win both.
Eight-grid repeats15 x2 median/min sa vs bg: low 7.64/6.81 vs
10.57/9.26 and 7.78/6.50 vs 10.41/9.28 win; high 26.67/24.72
vs 37.58/30.07 and 27.09/22.76 vs 36.42/28.08 win; -c
15.97/12.56 vs 12.56/11.00 and 16.62/15.43 vs 12.57/11.06
LOSE (unchanged count path, next lever); -i 28.18/25.21 vs
42.30/33.73 win; sci-r 6.26/5.56 vs 7.90/6.22 win; 5000-r
9.01/8.13 vs 11.15/9.30 win; -l 5.84/5.10 vs 6.17/5.16 win;
--files 2.45/2.19 vs 3.85/3.15 win. 7/8 grids win bgrep;
-c remaining wall. Low-load final pending 25024 recovery.
