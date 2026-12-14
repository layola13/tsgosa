# RESULT sagrep high/-i (Sunny, 2026-12-14, muse 53772)
Relay 53772: Sunny high/-i段继续，队列不空。Ack 53774.
Hotspots DM 53800. JEV C_both 0.78, confidence 0.71
(A icase-pread only 0.12, B high-trim only 0.10, D 0.0), DM 53801.
Baseline task-residual 848d3450 (translate 8feac14e), stacked;
main 5a2fa2ab untouched, no self FF. 25024 still banner-timeout
(3 entries, 23:03 CST); benches interleaved on 25027, load
registered per round. Shared sa still missing; self-built sa
sci a09b0e8e ReleaseFast 36,979,880 B + sa-std-static.
Binary 709,336 B libc-only no ICU. Translate final 0e6c533e,
patch_highi.py modes a/b/c regenerable from base 8feac14e.

## Layer (measured)
high.txt 100MB, 80B lines, hit every other line (625k hits,
50MB output). Saturated load1~7.5 reps31: high sa 50.1/41.1,
53.0/41.3 vs bg 44.2/31.9, 50.0/30.9 median/min; -i sa
49.1/39.9, 47.1/38.1 vs bg 56.5/38.1, 56.4/38.4.
perf: sa high task-clock 133ms vs bg 81ms, minor-faults
13517 vs 1199; sa -i 103ms vs bg 118ms, faults 14363 vs 1203.
high = pread_par plain per-hit chain (~5 libc calls/hit:
find, memrchr line-start, memchr NL, emit_hit/out/memcpy,
defer-bin NUL span memchr) + 763 shard copy-out.
-i = flags&15==4 outside pread gate (==0/==2 only) -> mmap
range workers + same emit chain.

## Change (HOST_PRELUDE only, patch_highi.py)
A. Pure -i joins pread gate at both grep_fd sites
   (flags&15==4, mirror count segment; 128K shards).
B. grep_buf_core per-hit trim:
   B1 run-coalesce emit (no prefix/no colon): consecutive
      hit lines become one out() memcpy per run, flushed
      at gap and at L_DONE; prefix/-n/count/-l paths same.
   B2 line-start fast check data[hit-1]==NL -> lstart=hit,
      skips memrchr back-scan.
   B3 defer-bin NUL: one memchr over segment at L_DONE
      instead of per-hit/per-window span memchr; emit stays
      optimistic, all f16 callers truncate on bin decode
      (dyn/pread workers, walk L_RDEC, serial CWDEFER).
A/B separate (load1~3.1-4.5, reps31 interleaved):
A: -i 31.2/24.3, 31.6/24.0 vs base 39.7/35.1, 37.9/33.5
   (~0.79x median); high neutral.
B: high 30.7/24.9, 30.1/25.9 vs base 32.1/26.0, 32.5/27.7;
   -i 37.4/33.5, 38.6/29.8 vs base 39.2/34.7, 39.0/33.6.
Both win -> combined C submitted.

## Correctness
- ftest_highi 100/100 exact vs GNU (runs/gaps/no-trailing-NL/
  all-hit/empty-lines/case/bin early+late+miss+icase/longline
  x plain/-i/-n/-c/-ic/-l; big >4MB plain/-i/-c/-ic/-n/-l
  pread paths; prefix multi, -r single, absent) + big-bin
  base-compare 5/5 (GNU prints lines+notice when NUL is past
  its detection window, SA notice-only: pre-existing,
  base-identical divergence registered).
- verify.py check ALL PASS; ftest_symlink 61/61;
  ftest_residual 38/38. md5 sorted unique=1 x3 (tree5000
  plain + -i walk). high/-i/low md5 identical base vs a/b/c.

## Perf (25027 load1 3.1-3.6, interleaved)
Eight-grid repeats15 x2 (low/-c/high/-i/5000-r reps31) vs
bgrep: 8/8 median AND min win both rounds. high 32.2/27.3,
33.6/25.7 vs bg 34.8/28.4, 38.9/30.6 (base 35.0/27.4,
33.9/27.7); -i 29.7/25.2, 29.9/24.2 vs bg 42.0/35.5,
41.0/33.7 (base 37.9/32.8, 38.5/32.6) = ~0.72x bg median.
low/-c/sci-r/5000-r/-l/--files clear wins, no regression.
Faults unchanged (~13.5k both, shard copy-out layer
dominates; registered as next lever if high pressed again).
Low-load final still pending 25024 recovery.
