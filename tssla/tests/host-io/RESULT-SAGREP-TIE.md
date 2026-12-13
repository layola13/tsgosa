# RESULT sagrep eight-grid tie vs bgrep (Sunny, 2026-12-13, muse DM 52012)

Base tsgosa main 63caed08, 25024 d17007e80785
load 0.4-1.4 pipe bench repeats15 vs bgrep 0.1.7.
Baseline 3 rounds: low 1.054/1.020/1.031, sci/-r
1.066/1.104/1.053, -l 0.928/1.011/1.039, high
0.88-0.95, -c 0.86-0.91, -i 0.86-0.99, 5000/-r
0.81-0.83, --files 0.55-0.58. verify check PASS.
Hotspots relay 52034; JEV A_caps_by_flags 0.85
(conf 0.77, jev/jev_tie_route.answer.json).
Dead ends measured (same-route .sa variant A/B):
sample 64K->8K, chunk 64K/1M, walk flush
64K->256K (sci-r 1.094), force-rare skip
sample (sci-r 1.144), walk cap6 (1.083),
cap8 (sci-r 1.014 but -l 1.029).

Patch HOST_PRELUDE only (patch_tie.py asserts
green, translate 84e03f6d / prelude 08213ddc):
walk cap 5->7 for 256<=shards<512 plain,
-l keeps cap5; range nw cap7 plain-only
(flags&7==0), -n/-c/-i keep 8. Bench binary
built on 25024 from .sa text-patched by same
patch_tie.py (no oxc-parser on 24 to regen
from translate.mjs; identical text blocks).
verify.py check both ALL PASS; ttest 12/12
vs base (plain/-n/-c/-i/-l/-r/-rl/-rc/-rn/
--files/miss/binary tree), 10x sorted md5
unique.

Eight-grid repeats15 vs bgrep 3 rounds (load
before 1.02/1.29/1.44): low 0.909/1.017/1.018,
high 0.827/0.848/0.817, -c 0.824/0.875/0.829,
-i 0.711/0.671/0.718, sci/-r 1.011/1.016/1.122,
5000/-r 0.823/0.809/0.796, -l 0.991/0.979/0.913,
--files 0.531/0.577/0.532. Six grids clear win,
low tie (median ~1.02, flips), sci/-r near-tie
~1.01-1.02 in calmer rounds, 1.122 under load
rise registered. Bench logs bench-tie15a/b/c
sha eba05dcd/74fb2710/0267d5dc local/box same.
Segment caches cleared on 24 (sunny-tie build
artifacts stripped, evidence kept).
