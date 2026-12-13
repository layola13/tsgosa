# RESULT sagrep sci/-r deep dive (Sunny, 2026-12-13, muse DM 52041)
Base main d88c9aef (tie landed). Hotspots first (relay 52076):
25024 load~0.4 tie hit 4.61/miss 4.24 vs bgrep 4.27/3.83
DEVNULL; C probe collect+open/read/memmem j7 floor 3.31;
gap = startup 0.74 + emit/flush + SA per-file FFI.
JEV B_fd_close_batch 0.70 (conf 0.6).
Dead ends measured: fd close batching catastrophic
(37ms, exit teardown), O_NOATIME alone neutral, inline
maybe_flush neutral, flush 16K/32K worse, rb64 mixed,
find small-threshold 32K/64K worse, expand cap 192/256
much worse (tail dir).
Patch HOST_PRELUDE only (patch_scir2.py, translate
2669d897, prelude b60410f5): worker single-block malloc
(disp+obuf+readbuf one 589824 block), inline flush
threshold check in walk_rec, O_NOATIME openat with plain
fallback on failure (EPERM-safe).
Correctness: ttest 12/12 vs tie, md5 sorted unique=1,
verify.py check combo2 passed (sci three-way diff empty
13532/4434/184, -l/--files, large-file/late-NUL).
A/B pipe: miss -0.09ms, hit neutral; eight-grid
repeats15 vs bgrep (load 0.46): low 0.927, high 0.933,
-c 0.872, -i 1.070, sci/-r 1.066, 5000/-r 0.819,
-l 1.001, --files 0.562. sci/-r remains ~1.01-1.07
near-tie; remaining wall SA per-file FFI + collect/
spawn serial segment. 25024 proxy down at close;
second bench round not run, registered.
