# HOTSPOTS sagrep -c count layer (Sunny, 2026-12-14, muse 53312)
Base task-pread 93221bdf binary, sala 916b5129. Hotspots relay
53317, JEV relay 53318: A_pread_extend_count 0.69 (conf 0.59;
C_both 0.31, B/D 0).
25027 load~1.9-2.6, interleaved reps31 median/min ms:
-c base 18.19/15.59, 18.17/15.43 vs bg 14.26/12.65, 14.92/12.15;
-c miss base 22.40/18.95, 20.55/14.44 vs bg 12.11/10.21,
10.84/9.55; low-c base 17.24/13.63, 17.49/13.23 vs bg
11.67/10.20, 12.58/10.47; plain high base wins bg.
Miss also slow => scan/fault layer dominates, not only per-hit.
Minor faults -c: sa 2177 vs bg 518 (mmap vs pread chunks).
count_buf per-hit chain (rare memchr+verify+NL memchr, 625k
hits) second layer; SWAR-NL/MADV dead ends registered earlier.
Route A: pread gate extend pure -c (flags&15==2), shard A/B
128/256/512K, final emit replicate grep_buf_par (pref:count,
no bin notice). If still loses, add B count_buf trim.
