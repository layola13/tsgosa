# RESULT sagrep low/sci-r/-l vs bgrep (Sunny, 2026-12-13, muse DM 51632)

Hotspots first (relay 51645, HOTSPOTS.md): baseline main
e9609690 low-load eight-grid low 1.042x / sci/-r 1.050x /
sci/-l 1.054x vs bgrep. 25024 (a2fc277fcc51, load ~0.5):
startup sagrep 1.03 vs bgrep 1.20ms; low j8 9.81 vs
bgrep 8.81; sci/-r j4 4.76/j8 4.89 vs bgrep 4.95;
sci/-l j4 4.13/j8 4.21 vs bgrep 4.95 (devnull, reps25).
C probe fresh-mmap j8: rare-only 3.39ms, rare+NUL
6.50, chunked 256K rare+NUL 5.14, strcspn 5.17,
readahead 5.51, parallel read 10.58 (dead). Audit:
walk worker SA alloc zeroes disp 64K + obuf 4MB +
readbuf 256K per worker. JEV A_malloc_plus_chunk 0.55
(jev/jev_lowrl_route.answer.json).

Patch (patch_lowrl.py asserts green, HOST_PRELUDE only
translate.mjs + host_prelude.sa mirror, base main
e9609690): walk/serial buffers + out-grow + grep_fd
grow via libc malloc; walk obuf 4MB->256K; parallel
plain (f16) chunked 256K windowed find, cache-hot NUL
span per chunk, line-start back-scan fix for lines
crossing windows (ttest caught); walk deferred-bin
fused via f16 (plain/-i, negative return, truncate +
notice, core bin notice suppressed); walk thread cap
4 when 256<=shards<512 (sci j4 best; 5000-tree count
100 regressed at cap4, excluded); single-file grep_fd
fstat-first direct mmap >256K, skip munmap dyn=0;
flush threshold walk (mutex state) 64K, range spool
4MB; F_SETPIPE_SZ 1MB stdout; colon merge into disp
(one out/hit); rare hint threshold 64K->16K.
Patched sha256 translate.mjs 2d902ae8...,
host_prelude.sa 6382ffda... local/box identical,
node --check OK, box translate rc=0, sagrep 706,072 B
/ base 704,984 B (sci ReleaseFast on 25024).

verify.py check ALL PASS both binaries. ttest.py 14
cases fails=0 (chunk-boundary hits, NUL overlap/late/
no-hit, long line crossing chunks, dense, -n/-i/-c
shapes, walk -r/-rl/-rc/-rn/-ri; byte+rc+stderr vs
base), 10x md5 unique=1.

Eight-grid repeats15 vs bgrep, 25024 pipe-drain,
three final rounds (load before 0.80/0.81/0.77):
low 0.958/0.917/0.940, high 0.921/0.870/0.886,
high/-c 0.873/0.919/0.887, high/-i 1.018/1.042/1.014,
sci/-r 0.993/1.004/1.016, 5000/-r 0.811/0.830/0.797,
sci/-l 0.897/0.906/0.942, --files 0.606/0.548/0.585.
vs landprep baseline: low 1.042->~0.94, sci/-l
1.054->~0.91 clear wins; sci/-r 1.050->~1.00 parity
(flips around 1.0 by round, registered); high/-i
~1.02 in these windows (0.827 landprep, load/cache
variance both tools, registered). Bench logs
bench-lowrl15h/i/j.log sha 1bfe1250/6a5c0aff/04236663.
