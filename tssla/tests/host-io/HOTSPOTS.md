# HOTSPOTS low/-c (Sunny, 2026-12-13, muse DM 51371)

Baseline task-dense 0392b595. Dense bench (load 4.8-11.1):
low 1.575x (sagrep ~24ms, bgrep median swung 29.5->14.5),
high/-c 1.743x (sagrep ~27ms, bgrep 18.1->14.2).
sagrep absolutes stable; bgrep best-case is the target.

Code-path audit (host_prelude.sa, 100MB file):
- grep_fd: read 256K, fstat, mmap whole file, NO
  MAP_POPULATE / madvise. Scan faults 25k pages across
  8 range workers.
- low (plain emit): TWO full passes per segment -
  rare-byte memchr scan in grep_buf_core, then post-hoc
  memchr NUL scan in range_worker (singlephase bin
  check), unconditional even when cnt==0 (bin flag only
  matters when total>0 at flush). Plus worker obuf
  alloc seglen+1MB x8.
- high/-c: count_buf, sample >128 cand/64K -> memmem
  path; per hit: memmem call restart + memchr NL to
  line end + SA loop. Hit count large; per-hit call
  overhead dominates. Rare path (memchr+memcmp) never
  tried at this density.
- nw=8 fixed cap; loaded box oversubscription possible.
  SAGREP_THREADS env exists for A/B.

Candidates:
A fault/pass cut: MAP_POPULATE or madvise WILLNEED on
  mmap; skip post NUL pass when cnt==0; (low)
B count fastpath: force rare memchr+memcmp in count_buf
  at higher density threshold / inline NL scan; (-c)
C thread-count tuning for range path (measure j1/2/4/8
  first, change cap only on evidence).
D parallel pread into buffer instead of mmap (copy
  100MB, avoid faults) - bigger change, fallback.

Plan: sci build running (clone 09:29); build base,
measure low/-c absolutes + SAGREP_THREADS sweep +
strace faults, then implement JEV pick, verify.py,
targeted, eight-grid repeats15 vs bgrep.
