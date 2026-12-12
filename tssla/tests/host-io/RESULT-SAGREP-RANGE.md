# RESULT sagrep-range low parallel range + sci level-2 shards (Sunny, 2026-12-12, muse DM 49506)

Hotspots first (HOTSPOTS.md, relay 49509): sci runtime subtree 44.6% of
bytes in one top shard (level-2 = 383 shards); low 100MB serial 1.27x.
JEV A_two_phase 0.96 (B one-phase-discard 0.02, C collect-all 0.02;
jev/jev_range_route.answer.json).

Change (tssla/translate.mjs HOST_PRELUDE only; host_prelude.sa mirror,
patch_range.py + patch_expand.py):
- Single-file parallel range scan: grep_buf core parameterized
  (lno_base/bin_known/emit_final); >=4MB and not -l and threads>1 splits
  into line-aligned ranges (nw=min(threads,8,dlen/2MB)). Two phases:
  per-range NUL check (+newline count when -n), then grep into per-worker
  dynamic buffers, ordered flush after join: byte-identical single-file
  output, one -c/binary final emit, late-NUL semantics preserved.
- sci level-2 sharding: walk collection factored into __ts_host_collect;
  grep mode with <96 top entries expands dir shards one level (cap 4096,
  keep remainder as dir shards; 5000 corpus 100 top dirs untouched).
- SAGREP_THREADS honored (cap 1..8) for walk+range; bench -j1 now honest.

Correctness: sala verify.py check ALL PASS (21+5, 7 three-way byte
compares, sci three words sorted diff empty, -l/--files sorted, large
split + late NUL). Extra: 20MB spread-hit file []/-n/-c/-i/-nc byte-exact
vs GNU grep -F, 10x -n md5 unique=1. (Heap overflow in first cut:
memset 256 over nw*32 results; caught by verify large case, fixed.)

Bench verify.py bench repeats15 (bench-range15.log; load before
10.87/11.21/9.65 -- box heavily loaded, ratios same-window vs rg 14.1.0
-j8; sagrep-par ratio in parens): 100MB low 36.5ms 0.74x (1.27);
high 0.83x (0.82); high/-c 0.53x (1.12); high/-i 0.78x (1.03);
sci/-r 17.9ms 0.79x (1.06); 5000/-r 0.77x (0.72); sci/-l 1.00x (0.97);
sci/--files 0.77x (0.79). All eight cells <= rg-j8 this window.
