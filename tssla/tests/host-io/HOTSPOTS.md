# HOTSPOTS sci/-r deep dive (Sunny, 2026-12-13, muse DM 52041)
Base task-tie d88c9aef (landing gate running),
25024 d17007e80785 load ~0.4, DEVNULL medians.
tie sci-r hit 4.61/4.29, miss 4.24/3.66,
-c 4.61, -l 3.81, startup 0.74, --files 1.16;
bgrep hit 4.27/3.65, miss 3.83/3.39.
Output 1,336,206 B / 13,532 lines, 547 files.
C probe (serial collect + open/read/close/
memmem, no emit): j1 7.14, j4 3.59, j7 3.31,
j8 3.53. Gap sagrep-C ~0.9 miss / 1.3 hit
= startup 0.74 + emit/flush + SA per-file FFI.
Walk already openat(dirfd); cap7 plain.
Candidates: A emit/flush slim (writev/batch,
mutex hold), B fd close batching + per-file
call slimming, C collect/spawn overlap,
D io_uring batch open/read (complex FFI).
