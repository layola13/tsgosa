# RESULT sagrep-low low-hit grid + parallel-walk gap probe (Sunny, 2026-12-12, muse DM 49389)

Hotspots first (HOTSPOTS.md, relay 49402): 100MB low 52.5ms vs rg 35.0 = 1.50x. C microbench: NUL memchr 14.2ms + glibc memmem 27.6ms two full passes; memchr rare byte + memcmp verify 12.3ms; MAP_POPULATE fresh total 24.1ms in C but no gain in SA binary (47.8 vs 47.8 spot) — not shipped. JEV route A rare-byte+populate 0.78 / B +defer-NUL 0.16 / C SWAR 0.05 / D parallel-first 0.01 (jev/jev_low_route.answer.json); populate dropped on measurement.

Change (tssla/translate.mjs HOST_PRELUDE only; host_prelude.sa mirror, patch_low.py):
- Exact find: rare-byte memchr (static tier score: common etaoinshrl=100, mid=70, punct=60, digit=50, rare vkjxqz=30, other=1, space=200) + memcmp verify, for plen>=2 and remaining >=64K; else memmem.
- Density decision sampled once per buffer in grep_buf (first 64K, >128 rare-byte candidates -> memmem), passed to find as hint bits 16/32 in icase param (find masks icase bit 4). Per-find density guard (4096 candidates, span<cand*512) as backstop. Dense patterns (the/eeee spot) fall back, no explosion.
- Semantics held: late-NUL binary message, rc 0/1/2, -i path untouched.

Correctness (sala demos/grep verify.py check, box): 21 small + 5 spec, 7 three-way byte-for-byte vs GNU grep -F/rg, sci three words sorted diff empty, -l/--files sorted, large split + late NUL. ALL PASS.

Bench verify.py bench repeats15 (bench-low15.log; load before 3.92/3.93/4.22; rg 14.1.0; median ms, ratio vs rg; sagrep-opt ratio in parens):
100MB low 40.2/33.0=1.22x (1.50); high 116.4=0.92x (0.90); high/-c 69.1=1.00x (0.95); high/-i 212.0=1.03x (1.08); sci/-r 17.6=1.21x (1.18); 5000/-r 46.1=1.81x (1.65, load variance; beats rg-j1/grep); sci/-l 12.7=1.13x (1.25); sci/--files 6.2=0.91x (0.80).
Remaining low gap: two SIMD passes (NUL + rare) + mmap fault-in vs rg/grep single-pass; fusing needs SIMD intrinsics or parallel range scan.

Parallel-walk gap probe: PASS (spawn-probe.sa). SA prelude can spawn real threads today: @const VT = vtable { call = @worker }, load fn ptr, assume_safe inside @ffi_wrapper, pthread_spawn(*s, *cell) from sa_std/task/spawn/thread.sai, sa_pthread_join(handle, *out). Minimal probe built and ran rc=0 (worker wrote 42, join read it back). No translator surface needed; parallel walk/range-scan is implementable in HOST_PRELUDE. Open risks for implementation segment: SA alloc arena thread-safety under concurrent grep_buf (per-thread state/readbuf needed), output ordering (rg -r order is unspecified/sorted-compare in verify), work queue via atomic counter or static dir sharding.
