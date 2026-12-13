# RESULT sagrep -i vs bgrep (Sunny, 2026-12-13, muse DM 51726)

Hotspots first (relay 51741, HOTSPOTS.md): base
task-scir a2c03f13, 25024 a2fc277fcc51 load ~0.5.
high 100MB: plain 32.7ms, -i 59.2, bgrep -i 45.2;
-i miss NEEDLE-QQQ sagrep 41.6 vs bgrep 9.5ms (scan
itself slow). Root: find icase dual-memchr first byte
N/n in 64K windows + fold verify; miss text dense n.
JEV A_rare_icase 0.6 (jev/jev_icase_route.answer.json).

Patch (patch_icase.py asserts green, HOST_PRELUDE only
translate.mjs + host_prelude.sa mirror, base task-scir):
icase find dual-memchr on rarest pattern byte (alpha:
both cases; non-alpha: single), verify via existing
L_FTRY fold compare; failed candidate falls back to
first-byte loop. grep_buf computes rare pick once per
buffer and passes best index hint-encoded in icase
(64+best*64) -- first version sampled per find call
and exploded hit case (170ms, sample scan per hit);
hint version -i 35.4ms, miss 9.8ms. No-hint callers
sample once in find. Patched sha256 translate.mjs
22a15b05..., host_prelude.sa 47a66613... local/box
identical, node --check OK, sagrep 692K.

verify.py check ALL PASS both binaries. itest.py
16/16 (big -i/-in/-ic/miss/plen1-2, binary late-NUL,
stdin, alpha/digit/dash patterns, walk -ri/-ril/-ric
sorted; byte+rc+stderr vs base).

Eight-grid repeats15 vs bgrep, 25024, two rounds
(load before 0.38/0.79): low 0.967/0.948, high
0.842/0.833, high/-c 0.890/0.869, high/-i
1.008/0.927 (was 1.061/1.138 scir segment),
sci/-r 1.068/0.990, 5000/-r 0.810/0.851, sci/-l
0.973/0.971, --files 0.577/0.586. Bench logs
bench-icase15.log sha ec381bc3, bench-icase15b.log
sha 62dd7ff2.
