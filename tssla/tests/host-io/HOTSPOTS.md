# sagrep-tsa low-hit + parallel-walk gap hotspots (2026-12-12, muse DM 49389)

Baseline bench15: 100MB low (125 hits) 52.5ms vs rg 35.0 = 1.50x; 5000/-r 1.65x (rg-j8), --files 0.80x.
Fresh box spot (load ~4, pipe sink): sagrep-opt 60.9ms, rg 40.1, grep 30.5.

C microbench on same 100MB corpus (mmap):
- memchr NUL full scan: 14.2ms
- glibc memmem loop (125 hits): 27.6ms (3.6GB/s, Two-Way; rg Teddy SIMD is faster)
- memchr rare byte 'z' + memcmp verify: 12.3-13.4ms
- memchr 'n' + verify: 30ms ('n' frequent in lorem); memchr 'e' count alone 48ms (6.25M candidates)
- SWAR u64 fused NUL|'z' in C: 24.6-25.3ms (SA loop would be slower; no SIMD intrinsics in prelude)
- fresh mmap + memchr-nul + memmem: 43-48ms; +MAP_POPULATE: 34.8-36.8; madvise SEQUENTIAL|WILLNEED: 37.6-39.7
- fresh mmap MAP_POPULATE + memchr-nul + memchr-'z': 24.1ms

Ranked:
1. Two full passes: NUL memchr (14ms) + memmem (28ms). Late-NUL semantics (verify late-nul/large-binary) forbid dropping the NUL pass when a match exists; no-match files could skip it but low cell has hits.
2. memmem itself is the slow search (vs memchr SIMD 12ms). Rare-byte memchr (static freq table picks least-frequent pattern byte) + memcmp verify halves search; candidate-explosion guard needed (pattern of common bytes, e.g. 'the': fallback to memmem after density threshold).
3. Page faults on fresh mmap: MAP_POPULATE saves ~8ms on 100MB; skip populate for -l (early exit).
4. Parallel walk gap: 5000/-r remaining 1.65x is rg-j8 parallelism (sagrep already beats rg-j1 61.1 and grep 48.4). Translator has no thread/fn-ptr surface; prelude is raw SA with @extern libc — probe whether SA can take a function address for pthread_create, and whether SA runtime (arena/alloc, task carriers) is thread-safe for concurrent grep_buf on separate state.

Route candidates: A) rare-byte memchr exact find + density fallback + MAP_POPULATE (not -l); B) A + defer NUL scan until first hit (helps no-hit large files, not low cell); C) SWAR fused loop in SA; D) parallel walk via pthread probe first, implement only if probe passes.
