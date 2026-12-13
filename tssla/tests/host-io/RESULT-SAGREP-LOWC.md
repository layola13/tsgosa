# RESULT sagrep low/-c (Sunny, 2026-12-13, muse DM 51371)

Hotspots first (relay 51375, HOTSPOTS.md): dense bench
low 1.575x (sagrep ~24ms stable, bgrep median swung
29.5->14.5), high/-c 1.743x (~27 vs 14.2-18.1). Audit:
100MB mmap no POPULATE/madvise, 8 workers fault 25k
pages; low plain two full passes (rare memchr + post
NUL memchr); -c density sample selects memmem path,
per-hit memmem restart + NL memchr. JEV C_both_ab 0.91
(jev/jev_lowc_route.answer.json).

Measured dead ends (box, load ~9-12, interleaved A/B):
MAP_POPULATE worse (low 36.4/33.8 vs base 29.1/27.8,
serial prefault); madvise WILLNEED no gain; parallel
pread terrible (C probe 58.4ms); sequential read into
buffer best in C probe (19.2/13.9 vs mmap 26.1/18.4)
but SA runtime allocator makes read-copy ~125ms
(sys 90-130ms, faults 25k; alloc zeroes, malloc extern
same) - mmap kept. Thread sweep j8 best for -c, low
j4-j8 flat; cap unchanged. Startup 1.55ms vs bgrep
2.26 already ahead.

Patch (patch_lowc.py asserts green, only HOST_PRELUDE
translate.mjs + host_prelude.sa mirror, baseline
task-dense 0392b595): count_buf always rare
memchr+memcmp (dosample=0; existing density guard
falls back to memmem on dense-fail patterns); range
worker obuf via libc malloc extern (SA alloc zeroes
seglen+1MB per worker); fused NUL check for parallel
plain emit - internal flag bit16, grep_buf_core
memchr-NULs each searched span [pos,nextpos) and final
[pos,dlen) right after the rare scan touched it
(cache-hot), bin encoded as negative cnt return,
worker decodes and post-hoc whole-segment NUL pass
removed. Patched sha256 translate.mjs 5bb87fb8...,
host_prelude.sa f1553367... local/box identical,
node --check OK, box translate rc=0 (sagrep.sa
327,395 B), sagrep 676,664 B / base 676,056 B.

verify.py check ALL PASS both binaries. ltest.py 49
cases fails=0 (binary late NUL, NUL in hitless segment
+ hits later, NUL no-hit, same-line multi-hit count,
dense-fail the, eeee, no-trailing-NL; byte+rc+stderr
vs base), 10x md5 unique=1. Interleaved A/B vs base:
low plain 0.918x (17.65 vs 19.22ms), high -c 0.875x
(19.66 vs 22.47), high plain 0.994x.

Eight-grid repeats15 vs bgrep (bench-lowc15.log, load
before 9.97/9.49/9.59, after 8.21/9.09/9.44): low
20.52ms 1.212x (dense 1.575), high 1.010x, high/-c
25.21ms 1.244x (dense 1.743), high/-i 0.969x, sci/-r
0.810x, 5000/-r 0.920x, sci/-l 0.964x, --files
0.628x. Remaining low/-c gap vs bgrep best-case
registered; sagrep absolutes improved both grids.
