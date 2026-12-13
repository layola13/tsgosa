# HOTSPOTS low/sci-r/-l vs bgrep (Sunny, 2026-12-13, muse DM 51632)
Baseline tsgosa main e9609690, low-load 25024 (a2fc277fcc51,
load ~0.5-0.6). Landprep eight-grid: low 1.042x, sci/-r
1.050x, sci/-l 1.054x vs bgrep (gaps ~0.3-0.4ms).

Measured (hot.py, reps25, /dev/null stdout):
- startup -c small: sagrep med 1.03 vs bgrep 1.20ms (ahead).
- low thread sweep: j7 9.78 / j8 9.81 vs bgrep 8.81 med.
- sci/-r: j4 4.76 / j6 4.72 / j8 4.89 vs bgrep 4.95.
- sci/-l: j4 4.13 / j6 4.38 / j8 4.21 vs bgrep 4.95.
  (verify.py pipe-drain numbers higher both sides.)

Audit:
1. low wall = fused NUL span check second full pass.
   C probe fresh-mmap j8: rare only med 3.39ms,
   rare+NUL 6.50-6.72; chunked 256K rare+NUL 5.14,
   strcspn single-pass 5.17, readahead+rare+NUL 5.51,
   read+rare+NUL 10.58 (dead), madvise ~5.8-6.1.
   Chunked windowed find in grep_buf_core (f16 plain
   parallel) keeps NUL check cache-hot per 256K chunk.
2. walk worker buffers via SA alloc (zeroing): disp
   64K + obuf 4MB + readbuf 256K per worker x8 =
   ~34MB zeroing + faults before any work. Switch to
   libc malloc (range obuf already malloc since lowc);
   out() dyn-grow alloc likewise. sci/-r and -l both
   pay this; explains j4<j8 (fewer zeroing workers).
3. Thread caps: after (2) re-sweep; walk cap 8 may
   still overshoot for 10MB corpus (j4/j6 best), range
   j7~j8. Cap change only if same-window A/B + other
   grids (5000/-r, high, -c) do not regress.

Plan: patch HOST_PRELUDE only (translate.mjs +
host_prelude.sa mirror): (a) walk worker + out-grow
malloc; (b) chunked 256K window find + NUL span in
f16 path; (c) thread-cap tune only on evidence.
Verify + targeted + eight-grid repeats15 vs bgrep
same window on 25024.
