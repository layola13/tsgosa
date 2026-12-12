# sagrep sci/-l optimization + low-load retest hotspots (muse DM 49541)

Baseline bench15 (sagrep-range, load 10.87/11.21/9.65): sci/-l 1.00x vs
rg-j8, weakest cell; other seven <=0.83x. This segment: -l optimization +
eight-cell retest in a lower-load window (load recorded honestly).

sci/src shape (box measure 2026-12-12 13:07, load ~9.9): 507 files,
9.10MB, max file 232KB, only 8 files >=64KB, none >=4MB. Pattern
'allocator' matches 356/507 files. Spot timings (median of 15, high load,
noisy): --files sagrep 7.09ms vs rg 9.99; -l hit 15.99 vs rg 15.26;
-l miss-pattern 14.11 vs rg 11.73; -r 23.28 vs 16.53; -c 20.0 vs 15.44.
strace -f -c -l: openat 572, read 515, close 562 (~1/file, already
minimal), getdents64 78, clone3 7, futex 27. Syscalls are not the gap;
remaining cost is scan CPU + serial collect/expand + spawn.

-l waste in grep_buf_core (flags bit3):
1. Full-file NUL memchr bin-scan before find, although -l emit ignores
   bin flag entirely (same for -c count emit; binary notice only in
   normal line mode). One extra full pass over every file (9.1MB total)
   before the early-exit find can run.
2. After first find hit: byte-by-byte line-start back-scan + memchr to
   line end + advance, only then early-exit check. -l needs none of the
   line-boundary work; cnt=1 and done.
3. grep_fd reads whole file before scanning (one read for sci sizes;
   chunked early-stop would add syscalls on miss files, not for this
   cell).
4. Serial collect + level-2 expand (73->383 shards) before spawn;
   --files cell shows walk-only floor ~7ms at this load. -l per-file
   work is smaller than -r (early exit), so collect/expand + spawn is a
   larger share; expansion benefit for -l is unproven (tail shard
   runtime 44.6% bytes but -l exits per file on first hit).

Routes: A) skip bin-scan for -l/-c + -l direct early-exit on find hit
(no line-boundary work), semantics unchanged (verify binary/-c/-l cases
+ GNU byte compares); B) A + -l-specific expand policy (skip level-2
expand for -l, top shards only) -- collect cheaper, tail risk;
C) A + parallel collect/expand (workers collect subtrees) -- bigger
change, alloc/order risks.
Low-load retest: rerun bench repeats15 when loadavg drops (poll; if box
stays loaded, report load honestly with same-window ratios).
