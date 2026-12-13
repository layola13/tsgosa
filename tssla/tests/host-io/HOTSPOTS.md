# HOTSPOTS eight-grid tie vs bgrep (Sunny, 2026-12-13, muse DM 52012)
Base tsgosa main 63caed08, 25024 d17007e80785
load 0.4-1.3, pipe bench repeats15 vs bgrep.
Baseline rounds: low 1.054/1.020/1.031, sci/-r
1.066/1.104/1.053, -l 0.928/1.011/1.039, high
0.88-0.95, -c 0.86-0.91, -i 0.86-0.99, 5000/-r
0.81-0.83, --files 0.55-0.58. verify check PASS.
Dead ends (variant .sa builds, same route A/B):
sample 64K->8K no gain; chunk 64K/1M no gain;
walk flush 64K->256K sci-r 1.094; force-rare
(skip sample) sci-r 1.144.
Caps: walk cap6 sci-r 1.083, cap7 1.018/-l
1.001, cap8 1.014/-l 1.029 (cap5 baseline).
Range threads7: low 0.942 but -i 1.018.
JEV A_caps_by_flags 0.85 (conf 0.77).
Plan HOST_PRELUDE only: walk cap7 for
256<=count<512 plain, cap5 keep for -l;
range nw cap7 plain-only (flags&7==0), keep
8 for -n/-c/-i. Verify+targeted+eight-grid
repeats15 multi-round vs bgrep on 25024.
