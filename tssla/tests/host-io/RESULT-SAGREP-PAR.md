# RESULT sagrep-par parallel walk (Sunny, 2026-12-12, muse DM 49437)

Hotspots first (HOTSPOTS.md, relay 49491): 5000/-r 1.81x, sci/-r 1.21x,
sci/-l 1.13x, --files 0.91x vs rg-j8. JEV A_top_shard 0.89
(B collect-all-files 0.03, C dir work-stealing 0.08; jev/jev_par_route.answer.json).

Change (tssla/translate.mjs HOST_PRELUDE only; host_prelude.sa mirror, patch_par.py):
- __ts_host_walk collects top-level entries as shards (dirs+files, d_type with
  fstatat fallback, symlinks skipped as before). Workers = main + spawned
  (sysconf cores capped 8) pull shards via mutex counter; per-worker
  disp/state/readbuf. Serial below 8 shards; --files serial below 256 shards
  (spawn/collect overhead beat parallelism at sci scale: 1.02x -> 0.79x).
- Output: per-worker dynamic buffer (grow, no mid-line flush), flushed under
  mutex at shard end or >4MB at file boundaries; lines never interleave.
  Serial state keeps old 8K flush path. Error encoding (-1e9/error + matches)
  summed per worker, rc semantics unchanged.
- Alloc thread-safety: exercised by verify + 10x sci/-r sorted md5 identical
  to GNU grep; no corruption observed (SA alloc concurrent grow paths hit).

Correctness (sala demos/grep verify.py check, box): 21 small + 5 spec,
7 three-way byte-for-byte vs GNU grep -F/rg, sci three words sorted diff empty,
-l/--files sorted, large split + late NUL. ALL PASS.

Bench verify.py bench repeats15 (bench-par15.log; load before 4.44/3.17/3.05;
rg 14.1.0 -j8; median ms, ratio vs rg; sagrep-low ratio in parens):
100MB low 41.5/32.7=1.27x (1.22, load variance, single-file path unchanged);
high 129.3=0.82x (0.92); high/-c 76.6=1.12x (1.00); high/-i 208.5=1.03x (1.03);
sci/-r 14.4=1.06x (1.21); 5000/-r 13.9=0.72x (1.81, beats rg-j8);
sci/-l 10.7=0.97x (1.13); sci/--files 5.2=0.79x (0.91).
Remaining: sci/-r shard imbalance (top-level only), low single-file two-pass.
