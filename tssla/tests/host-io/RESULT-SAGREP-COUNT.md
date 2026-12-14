# RESULT sagrep -c count layer (Sunny, 2026-12-14, muse 53312)

Base: tsgosa task-pread 93221bdf (main 8730d07f + task-scirffi
36a09336 + task-5000r c7f54d16 + task-lowrw 7e7511c9), sala
sagrep-tsa-sunny 916b5129. Hotspots relay 53317. JEV:
A_pread_extend_count 0.69, confidence 0.59 (C_both_ab 0.31,
B_count_buf_trim 0, D 0), relay 53318.

## Layer (25027 load~1.9-2.6, interleaved reps31 median/min ms)
- -c (100MB, 625k hits): base 18.2/15.5 vs bg 14.3-14.9/12.2-12.7.
- -c miss: base 20.6-22.4/14.4-19.0 vs bg 10.8-12.1/9.6-10.2.
- low-c (sparse): base 17.2-17.5/13.2-13.6 vs bg 11.7-12.6/10.2-10.5.
- Miss also slow => scan/fault layer dominates, not only
  count_buf per-hit chain. Minor faults -c: sa 2177 vs bg 518
  (whole-file mmap vs pread chunks). Same disease plain had;
  pread small shards cured plain last segment, -c was excluded
  from the gate.

## Change (HOST_PRELUDE only, patch_count.py 192)
- grep_fd two pread gates: flags&15==0 (plain) -> also ==2
  (pure -c, no -n/-i/-l), regular file >=4MB, both direct
  fstat site and read-full dyn-state site.
- Count shard divisor 192K (plain stays 128K): ns=dlen/192K
  clamped [nw,2048], nw<=8, worker self-align + pread segbuf
  + grep_buf_core (count_buf, flags+16 defer-bin) unchanged.
- grep_fd_pread_par final: -c emits pref[:count] and skips
  binary notice, replicating grep_buf_par final semantics;
  obuf suppression (bin&hit) already matched.
- patch_count.py 192 regenerates translate from base 45dab227
  (pread final); final translate sha dc788c1b.
- Shard A/B -c median/min: 64K 11.28/9.54, 11.15/9.78;
  128K 11.54/9.22, 11.01/9.52, 10.75/9.24, 10.52/9.34;
  192K 10.81/8.92, 10.27/8.96; 256K 10.84/9.19, 10.49/8.69,
  11.05/9.41, 10.18/9.23; 384K 12.52/10.30, 12.38/10.12;
  512K 12.47/9.52, 11.88/10.18. 192K best min both rounds,
  shipped. -c miss ~tie bg median, min win; low-c clear win.
- Faults -c 2177 -> 1274 (bg 518; segbuf/obuf allocs remain).
- Binary 710248B libc-only no ICU (self-built sa sci a09b0e8e
  ReleaseFast + sa-std-static; +30KB vs base 679880 despite
  .sa +1061B, libsa_std.a rebuild variance, registered).

## Correctness
- verify.py check ALL PASS (new + base).
- ftest 150/150 exact stdout+stderr+rc vs base: low/high/
  bigbin/bignobin-no-final-NL/bigbound/bigempty/biglong(300K)/
  biglong2(5MB)/bigedge/exact4m/under4m/over4m x plain/-n/-c/
  -l/-i/-n-i/-i-c/-c-n, -c miss, plen1 -c, NL-pattern -c,
  -r/-rc bigtree, multi-file -c/plain. md5 exact unique=1
  x4 (-c high/low/bigedge, plain high).

## Perf (25027 load~2.8, 25024 reset; interleaved)
-c reps31: sa 10.81/8.92, 10.27/8.96 vs base 16.7-17.0/14.1-14.2
vs bg 13.21/11.31, 12.92/11.03 — clear win bg (~0.80x median).
Eight-grid repeats15 x2 median/min sa vs bg: low 9.42/7.65 vs
11.53/9.74 and 10.10/7.74 vs 12.43/10.14 win; high 34.46/30.61
vs 37.19/29.19 and 37.56/28.19 vs 41.33/28.89 median win
(r1 min bg ahead, registered); -c 10.09/8.66 vs 12.15/11.06
and 9.87/8.91 vs 12.42/10.76 win (base 15.77/12.67,
15.87/13.50); -i 38.11/33.07 vs 42.29/34.94 win; sci-r
6.60/5.48 vs 8.38/6.04 win; 5000-r 9.96/8.52 vs 12.81/10.03
win; -l 6.01/5.34 vs 8.08/5.66 win; --files 2.84/2.42 vs
4.18/3.52 win. 8/8 grids win bgrep median both rounds.
Low-load final pending 25024 recovery.
