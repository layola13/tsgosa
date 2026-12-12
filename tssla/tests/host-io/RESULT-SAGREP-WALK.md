# RESULT sagrep walk overhead (Sunny, 2026-12-12, muse DM 50315)

Hotspots first (relay 50384, HOTSPOTS.md): startup delta ~1.1ms
(low-load 2.69 vs bgrep 1.57) is half the sci/-r gap and most of
-l, outside HOST_PRELUDE; sci files avg 19KB used memmem (rare
path only dlen>=64K) + per-hit backscan + 4 out() calls;
collect/expand double-opendir, worker alloc 64K+64K+256K.
JEV A_smallfile_rare_emit 0.49 (B 0.42 / C 0.09).

Box note: 25024 entry banner timeout/reset all evening (direct +
backups); work on 25027 backup entry, load 11-18 saturated.
Baseline + patched binaries built on 25027 from main 3f902aa8
translate.mjs + sagrep.ts.

Optimization, only HOST_PRELUDE (translate.mjs +
tssla/tests/host-io/host_prelude.sa mirror, patch_walk.py):
1. Core hint for dlen<64K, plen>=2: sampled rare pick over the
   file; <=128 rare-byte candidates -> hint32 rare find, else
   hint16 memmem. Find small-remainder gate honors hint32.
2. Density guard in rare find/count loops: 4096 -> 256 cands.
3. Emit line+NL as one out() when NL present in data.
First version used score-only pick: sci -r j1 regressed 1.89x
(dense pattern, cand counter resets per hit-line find); sampled
hint fixed it (j1 0.992x, miss j1 0.985x interleaved A/B).

Correctness: verify.py check ALL PASS (21+5, 7 three-way byte
compares, sci three words sorted diff empty, -l/--files sorted,
large split + late NUL). Extra vs base binary on binary/dense/
small tree: -r/-ri/-rc/-rl/-rn, eeee, plen1 all byte+rc+stderr
identical (sorted).

Bench verify.py bench --repeats 15 --bgrep on 25027, load before
18.51/15.26/13.07, after 18.13 (saturated, ratios noisy):
low 0.961, high 1.462, -c 0.956, -i 1.590, sci/-r 1.499,
5000/-r 0.813, sci/-l 1.005, --files 0.828 vs bgrep.
Interleaved A/B vs base at load 13-18: sci/-r 0.989, -rl 1.002,
miss 1.003, -rc 1.011; j1 -r 0.992, miss j1 0.985. Honest:
perf-neutral under saturation; low-load confirmation still owed
(25024 unreachable), startup delta remains the main walk gap.
Suggested next: low-load retest when 25024 returns, or startup
investigation (binary/runtime init, outside prelude).
