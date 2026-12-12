# HOTSPOTS sagrep single-phase emit (Sunny, 2026-12-12, muse DM 50110)
Box 25024 load ~0.17-0.40. Baseline sagrep24e (two-phase emit):
low 14.65ms, low -n 19.50, low miss 14.93, low j1 24.88,
high 48.68, high -c 25.06 (pre-cwalk), high -i 73.64.
Parallel emit path (__ts_host_grep_buf_par) runs phase0 spawn round
(per-range NUL memchr; NL count only when -n) then phase1 spawn round
(emit into per-worker buffers, ordered flush, bin msg if binary+hit).
For non-n emit phase0 buys only the bin flag: a full extra pass over
100MB + one spawn/join round + barrier, before any emit work.
-c already skips phase0 (cwalk); -l never parallel.
Plan candidates:
A single_phase_nonn: skip phase0 when flags&1==0 (non-n emit; -c
  already skips); worker emits assuming text (bin_known=0), then
  memchr own segment for NUL (cache-warm, still parallel); flush
  discards worker buffers and prints bin notice if binary+hit.
  -n keeps two-phase (lno_base needs prefix NL counts).
B barrier_single_spawn: one spawn round for all emit incl -n;
  workers count NL + NUL, spin barrier on atomic counter, then emit.
  Saves spawn round for -n too; barrier/atomics in SA prelude risk.
C defer_bin_serial: skip phase0 non-n; after join, if total>0 serial
  memchr whole data for NUL, discard buffers if binary. Simplest,
  but serial 100MB memchr on hit path.
