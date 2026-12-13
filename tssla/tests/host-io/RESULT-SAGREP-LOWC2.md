# RESULT sagrep low/-c remaining wall (Sunny, 2026-12-13, muse group 51420)

Hotspots first (relay 51435, HOTSPOTS.md): baseline
task-lowc 076437be low 1.212x / -c 1.244x vs bgrep.
C probe on box (load 6.2, fresh mmap/rep, j8): pure
scan low memchr-rare+NUL 6.13 best/8.32 med ms,
high -c memchr-rare+NL 6.69/10.90; fault-touch
~2-2.7ms; spawn+barrier 0.31-0.79ms; malloc
13.5MB vs 1MB worker obuf negligible. Dead ends
measured: strcspn fused NUL/NL worse (6.76/10.08
low, 8.24/12.49 -c), parallel pread 18.9/26.7,
seqread+scan 27.7, inline verify in C no gain.
Remaining wall = SA-layer per-hit FFI calls
(-c 625k hits x memchr+memcmp+NL memchr) + load
window. JEV C_obuf_perhit_trim 0.39 (prob 0.51;
A instrument 0.26, D combined 0.23, B threads16 0).
muse DM 51443 released new sci clone build.

Patch (patch_lowc2.py asserts green, only
HOST_PRELUDE translate.mjs + host_prelude.sa mirror,
baseline task-lowc 076437be): count_buf inline
verify for plen>=8 - precomputed pattern u64
head+tail, candidate checked with two u64 loads,
memcmp FFI call per candidate removed (plen<8
unchanged); SAGREP_THREADS env cap 8->16 for
thread sweep (default sysconf cap 8 unchanged).
Patched sha256 translate.mjs 82733811...,
host_prelude.sa 99cd3c3c... local/box identical,
node --check OK, box translate rc=0 (sagrep.sa
328,596 B vs base 327,395), sagrep 704,984 B /
base 704,792 B (sci 5af05ba3 ReleaseFast).

verify.py check ALL PASS both binaries. ltest.py
49 cases fails=0, md5 unique=1. Interleaved A/B
vs base under saturated load 10.7-13.7 (3 rounds,
reps25): high -c ratio 0.941/0.976/0.987 (small
consistent gain), low plain 0.888/0.858/1.074
(noise, patch does not touch plain path), high
plain ~1.06-1.11 noise. Thread sweep: j12
sometimes best (low min 17.4ms, -c ratio 0.917),
j16 worse saturated; default cap unchanged.

Eight-grid repeats15 vs bgrep (bench-lowc2-15.log,
load before 11.93/13.42/13.37 saturated, after
11.66): low 26.17ms 0.879x, high 1.006x, high/-c
35.48ms 0.857x, high/-i 1.164x, sci/-r 1.045x,
5000/-r 0.850x, sci/-l 1.129x, --files 0.589x.
Absolutes inflated by saturation both tools;
low/-c below bgrep in this window, low-load
confirmation still owed (registered).
