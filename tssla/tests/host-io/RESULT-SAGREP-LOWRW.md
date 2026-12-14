# RESULT sagrep low range-worker (Sunny, 2026-12-14, muse 53240)

Base: tsgosa main 8730d07f + task-5000r c7f54d16 (base task-scirffi
36a09336), sala sagrep-tsa-sunny 13f5f3a8. Hotspots relay 53245.
JEV route: A_dynamic_chunk_claim 0.66, confidence 0.55
(B_window_obuf_trim 0.15, D_both_ab 0.18, C_nw8_plain 0.01);
shipped A + obuf/state reuse + plain nw cap 7->8 (C as add-on).

## Layer (25027, interleaved reps31 median/min ms)
- low load~3: base 12.04/10.65, 13.68/10.75 vs bgrep 11.99/10.78,
  12.25/11.14 — min tie, median tail. Startup sa 1.63-1.86 < bg
  2.08-2.40. hit≈miss≈-c, emit≈0: pure scan layer.
- C fresh-process floor: windowed256K z+NUL j7 min 8.14/8.89,
  whole-seg 8.44/8.76, win1M 8.17/8.30; mmap dyn-claim C
  10.54/9.41 vs sa 15.46/13.18 saturated; pread dyn 13.49/10.86.
- perf low: sa task-clock 27.8ms faults 2134; C 23.0ms faults
  1603; bgrep 30.4ms faults 531 (pread). memchr_evex 58%,
  kernel fault path ~25%. Residual gap = mmap fault layer +
  SA runtime, not scan algorithm (rare byte 'x' absent, two
  memchr passes z+NUL).
- Dead ends: madvise WILLNEED/SEQUENTIAL/RANDOM, readahead
  (whole + per-chunk), MAP_POPULATE (min 14.5 disaster),
  per-chunk POPULATE_READ neutral, strcspn fused NUL falsified
  earlier, obuf cap 256K/1M catastrophic on high (growth copies:
  high ~98-102 vs base ~60 saturated), shard 1MB/4MB no better
  than 2MB.

## Change (HOST_PRELUDE only, translate-2_segrw8)
- Plain flags only (flags&15==0): dynamic shard claim. ns =
  dlen/2MB clamped [nw,64] line-aligned shards; nw workers claim
  via mutex counter (shared+112/120/128); ordered flush over ns.
  -n/-c/-i/-l static paths untouched.
- Worker-local state+obuf reuse across claimed shards (hint cache
  carried); small output (<=64KB) copied out, large handed over.
  obuf cap seglen+1MB (dense-safe).
- Plain nw cap 7->8.
- patch_lowrw.py mode 2_segrw8 regenerates translate from base
  17b4c977 (5000r final).

## Correctness
- verify.py check ALL PASS (2_segrw8 and base): 21 small + 5 spec
  + 7 three-way + sci-src three-way sorted diffs empty + -l/--files
  + large-file split/order/late-NUL.
- ftest 48/48 exact stdout+stderr+rc vs base (low/high/bigbin/
  bignobin-no-final-NL/bigbound/bigempty x plain/-n/-c/-l/-i/
  -n-i/-i-c/miss); md5 exact unique=1 low+high (10 runs).
- Binary 676KB libc-only, no ICU (self-built sa sci a09b0e8e
  ReleaseFast + sa-std-static).

## Perf (25027 saturated load 4.8-6.6, 25024 reset; interleaved)
low reps31 median/min, sa vs base vs bgrep:
- load~2.3: 2_segr 12.95/10.99, base 14.05/11.34, bg 12.38/10.96
  (min tie bg, median -8% vs base); 14.46/11.30 vs 14.15/11.92
  vs 11.89/11.15.
- load~4.8: 2_segrw8 16.20/14.17, 17.48/14.66 vs base
  20.03/16.08, 20.23/15.38 vs bg 13.60/11.62, 13.85/11.69
  (median -19%/-14% vs base; bg still ahead saturated).
- high min wins bg at load~2.3 (25.18/25.34 vs 29.06/28.97),
  median tie-ish; saturated bg ahead.
Eight-grid repeats15 x2 load~5-6 median/min sa vs bg: low
15.93/13.79 vs 14.97/12.19 and 18.34/14.23 vs 15.67/11.73
(base 16.81/14.34, 19.58/15.29 — dyn beats base both rounds);
high 46.98/40.29 vs 40.40/31.58; -c 19.39/16.27 vs 13.61/11.24
(unchanged path, saturation); -i 38.65/35.06 vs 41.40/36.14 win;
sci-r 7.41/5.91 vs 9.83/6.93 win; 5000-r 14.07/11.83 vs
18.00/14.15 win; -l 5.86/5.24 vs 8.54/7.43 win; --files
2.55/2.38 vs 4.01/3.49 win.
Honest register: low clear-win vs bgrep NOT achieved under
saturation (bg pread fault layer 531 vs sa 2134); at load~2.3
min ties bg and median improves vs base. Low-load final pending
25024 recovery. Next lever if ordered: pread-based plain path
or fault-layer work, semantics-preserving NUL handling.
