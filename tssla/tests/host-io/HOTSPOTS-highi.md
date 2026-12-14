# HOTSPOTS high/-i (Sunny, 2026-12-14, muse 53772)
Relay 53772: Sunny high/-i段继续，队列不空。Ack 53774.
Baseline: task-residual 848d3450 (translate 8feac14e) stacked;
main 5a2fa2ab. 25024 still banner-timeout 23:03 CST (3 entries);
25027 load1 1.29 at segment start. Shared sa still missing;
self-build sci a09b0e8e ReleaseFast.

## Why high/-i are the thin grids
lowfinal (25027 load1 2.7-4.8): 4/5 rounds 8/8 median win,
1 round 6/8 (high 35.92/29.72 vs bg 33.29/26.48;
-i 41.57/33.61 vs 39.67/32.92). symlink seg 8/8 x2 but
high/-i r2 min bg ahead. residual seg saturated 7/8+7/8.
high.txt: 100MB, 80B lines, hit every other line (625k hits,
50MB output). -i same file, pattern NEEDLE-XYZ.

## Layer analysis (code read, numbers TBD)
high = pread_par plain (flags&15==0): 128K dynamic shards,
8 workers, grep_buf_core defer-bin (flags+16). Per hit:
__ts_host_find call (rare memchr + verify) + memrchr back-scan
for line start + memchr NL for line end + emit_hit->out->memcpy
80B + defer-bin NUL memchr over [pos,nextpos) + 256K window
recompute per SLOOP iteration. ~5 libc calls/hit x 625k.
-i = flags&15==4: NOT pread (gate ==0/==2 only) -> mmap
grep_buf_par range workers: mmap minor-fault layer (same wall
-c had: 2177 vs bg 518 faults, fixed by pread gate extension
in count segment) + icase find (rare hint + SWAR verify) +
same per-hit emit chain, static shards (ns=nw, no dynamic
claim since plain15!=0).

## Candidate routes
A. -i pread gate: extend both grep_fd pread gates
   flags&15==4 (pure -i), mirror count segment. Worker
   already flags+16 defer-bin; hint cache in wstate reused.
   Shard size: plain 128K (emit volume = high).
B. high per-hit trim in grep_buf_core (HOST_PRELUDE):
   B1 run-coalesce emit when no prefix/no -n: consecutive
      hit lines -> one out() memcpy per run.
   B2 line-start fast check data[hit-1]==NL -> lstart=hit,
      skip memrchr (dense hit-at-line-start case).
   B3 defer-bin NUL: one memchr over segment at L_DONE
      instead of per-hit span memchr (emit optimistic,
      caller truncates on bin; semantics identical).
C. Both A+B.
D. -i verify trim only (SWAR already; fault layer untouched).

## Outcome
JEV C_both 0.78 (conf 0.71). A: -i 31.2/24.3 vs base
39.7/35.1. B: high 30.7/24.9 vs base 32.1/26.0. Combined
eight-grid 8/8 median+min win x2, -i ~0.72x bg median.
Faults ~13.5k unchanged (shard copy-out layer next lever).
See RESULT-SAGREP-HIGHI.md.
