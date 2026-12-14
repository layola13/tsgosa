# HOTSPOTS sagrep low range-worker (Sunny, 2026-12-14, muse 53240)
Base main 8730d07f + task-5000r c7f54d16 binary, sala 13f5f3a8.
Hotspots first relay 53245; JEV A_dynamic_chunk_claim 0.66 (conf 0.55).
25027 load~3, low reps31 interleaved median/min: sa 12.04/10.65,
13.68/10.75 vs bg 11.99/10.78, 12.25/11.14 (min tie, median tail).
C fresh-process floor windowed256K z+NUL j7 min 8.14/8.89,
whole-seg 8.44/8.76, win1M 8.17/8.30, obuf-big-malloc neutral,
madvise WILLNEED/SEQ/RANDOM/readahead neutral, MAP_POPULATE
disaster 14.5, strcspn fused NUL falsified earlier, z-only -0.24ms.
perf low: sa task-clock 27ms 2.1 CPUs faults 2096; bg 30ms
2.5 CPUs faults 531 (pread). Layer: static equal shards tail
under contention + serial spawn + mmap fault layer; scan
algorithm itself near floor.
