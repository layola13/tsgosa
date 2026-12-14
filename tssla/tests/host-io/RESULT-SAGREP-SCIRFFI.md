# RESULT sagrep sci/-r FFI wall (Sunny, 2026-12-14, muse 52726)
Base main 8730d07f (scir2+iwall landed same morning).
Hotspots first relay 53102; JEV A_inline_smallfile
0.93 (conf 0.91). 25027 load~6.6 mins: sci-r hit
sa 7.51 vs bg 6.91-7.26, miss sa 6.42 wins bg 7.27,
--files/startup sa wins. strace: read 511, openat 555,
close 551, getdents64 78, fstat 41 - syscalls minimal,
wall = per-file SA call layers.
Patch HOST_PRELUDE only (patch_scirffi.py asserts green,
translate 7583cc70): walk_rec + par_worker file shard
inline small-file fast path - single read(fd,readbuf,
262144); short read -> grep_buf_core directly with
defer-bin replication (saved obuf, f16 hint, memchr
NUL truncate+notice), -c/-l direct core bin_known=-1;
full buffer -> lseek 0 + old grep_fd path. +@extern lseek.
Correctness: verify.py check ALL PASS; ftest 16/16 vs
base (small/binary/binmiss/empty/exact-262144/big/
bigbin/deep x plain/-n/-c/-l/-i combos, sorted stdout
+stderr+rc), md5 sorted unique=1 (10x sci-r).
A/B interleaved reps31 x2 (25027 load 4.6-5.4 saturated,
min ms new/base/bg): sci-r 6.17/6.21/8.80 and
6.20/6.71/8.77; sci-r-miss 5.16/5.40/7.71;
5000-r 11.70/12.23/12.44; -l 5.26/5.81/7.45.
Eight-grid vs bgrep mins ratio r1/r2: low 1.28/1.21,
high 0.96/1.08, -c 1.17/1.27, -i 0.83/0.81,
sci/-r 0.70/0.71, 5000/-r 0.94/1.01, -l 0.71/0.80,
--files 0.65/0.60. Saturated window honest register;
low/-c saturated noise (unchanged code paths),
low-load final pending 25024 recovery (still reset).
