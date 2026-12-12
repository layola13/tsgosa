# RESULT sagrep -c + walk hotspot (Sunny, 2026-12-12, muse DM 50081)

Box: 25024 hostname d5f71648941e, AMD EPYC 7B12 8 CPUs.
Hotspots first (relay 50093, HOTSPOTS.md): -c per hit recomputed
rare_pick (byte_score x plen calls) + backscan, 34ns/hit serial;
parallel -c still ran phase0 full-file NUL memchr + spawn/join round
although -c needs neither bin flag nor lno; sci walk per file bin
memchr full file before scan. Startup 2.69ms vs bgrep 1.57ms
(15MB SA binary, out of prelude scope).
JEV A_count_skipphase0_deferbin 0.88 (B 0.08 / C 0.04).

Optimization, only HOST_PRELUDE (tssla/translate.mjs +
tssla/tests/host-io/host_prelude.sa mirror, patch_cwalk.py):
1. Dedicated __ts_host_count_buf for -c (not -i/-l, plen>=2,
   pattern without NL; else core fallback): rare pick hoisted once,
   memchr+memcmp candidates, memchr-NL advance, density guard
   switches to memmem loop; sample only for dlen>=64K.
2. Parallel range path skips phase0 entirely when -c.
3. Walk (dyn state) defers bin check: scan/emit first, only when
   cnt>0 memchr NUL; if binary, truncate worker state segment and
   emit binary notice. Late-NUL semantics preserved.

Correctness: sala demos/grep verify.py check ALL PASS (21+5, 7
three-way byte compares, sci three words sorted diff empty,
-l/--files sorted, large split + late NUL). Extra vs old binary:
-r/-rc binary tree, -c/emit big late-NUL, -lc, -ic, dense eeee,
plen1, pattern-with-NL, -nc 100MB: all byte+rc identical.
Binary built on 25024 with box sa 0.1.8 from patched generated
.sa (translator text identical); sagrep sha256 731d9c4f...

Bench verify.py bench --repeats 15 --bgrep, sagrep/bgrep ratio
(parentheses = bgrep segment baseline):
run1 load before 0.62/0.47/0.39: low 1.361 (1.308), high 1.007
(0.810), -c 1.433 (1.781), -i 1.036 (0.836), sci/-r 1.301
(1.415), 5000/-r 0.971 (0.961), -l 1.265 (1.273), --files 0.972
(0.973). Load rose during bench (after 1.92).
run2 load before 1.87/0.98/0.58: low 1.434, high 0.762, -c 1.429,
-i 0.934, sci/-r 1.318, 5000/-r 0.974, -l 1.298, --files 1.013.
-c and sci/-r gains stable across runs (-c 1.78->1.43, sci/-r
1.42->1.31); high/-i/--files flip around 1.0 under load noise.
Still loses low/-c/sci/-r/-l to bgrep; vs rg-j8 -c 0.25x, sci/-r
0.86-0.92x. Remaining: startup delta, per-hit libc call chain in
count loop, spawn rounds. Suggested next: land-main acceptance
(nameset/gate/oracle) or single-phase emit (JEV B).
