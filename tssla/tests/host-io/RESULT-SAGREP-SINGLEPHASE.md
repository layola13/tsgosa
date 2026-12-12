# RESULT sagrep single-phase emit (Sunny, 2026-12-12, muse DM 50110)

Box: 25024 hostname d5f71648941e, AMD EPYC 7B12 8 CPUs.
Hotspots first (relay 50162, HOTSPOTS.md): non-n parallel emit ran
phase0 spawn round (per-range NUL memchr) + phase1 emit round;
phase0 bought only the bin flag. Baseline low 14.65ms, low -n 19.50,
high 48.68. JEV A_single_phase_nonn 0.60 (B barrier 0.28 / C 0.12).

Optimization, only HOST_PRELUDE (tssla/translate.mjs +
tssla/tests/host-io/host_prelude.sa mirror, patch_singlephase.py,
stacked on task-cwalk e3f12df4):
1. grep_buf_par runs phase0 only for -n emit ((flags&3)==1);
   -c already skipped, now non-n emit also single spawn round.
2. Range worker emits assuming text (bin_known=0), then memchr its
   own segment for NUL (cache-warm, still parallel), records ep+8.
3. Flush first computes total/bin; worker buffers are output only
   when not (binary and total>0 and not count); binary notice as
   before. -n keeps two-phase (lno_base prefix NL counts).

Correctness: sala demos/grep verify.py check ALL PASS (21+5, 7
three-way byte compares, sci three words sorted diff empty,
-l/--files sorted, large split + late NUL). Extra vs old binary
(sagrep24e): big parallel binary hit-early/NUL-late, NUL-early/
hit-late, binary miss, big text, -n/-i/-c binary, low/-n/high:
all byte+rc+stderr identical.
Binary built on 25024 with box sa 0.1.8-local from patched
generated .sa (cwalk + singlephase patches applied to .sa text;
translator/prelude text identical), sagrep.sa sha256 22da38ad...

Bench verify.py bench --repeats 15 --bgrep, sagrep/bgrep ratio
(parentheses = cwalk segment):
run1 load before 0.31/0.29/0.33: low 1.273 (1.361/1.434),
high 0.741, -c 1.386 (1.433/1.429), -i 0.785, sci/-r 1.392,
5000/-r 0.953, -l 1.250, --files 0.871. Load after 1.51.
run2 load before 1.04/0.54/0.42: low 1.248, high 0.679,
-c 1.439, -i 0.776, sci/-r 1.365, 5000/-r 0.956, -l 1.245,
--files 0.907.
low gain stable (1.36-1.43 -> 1.25-1.27); high/-i wins widen;
sci/-r and -l unchanged within noise (walk path, not range).
vs rg-j8 low 0.68x, high 0.78x, -i 0.62x (run1).
Still loses low/-c/sci/-r/-l to bgrep. Suggested next:
land-main acceptance for cwalk+singlephase stack, or -n barrier
single-spawn (JEV B), or sci walk per-file overhead.
