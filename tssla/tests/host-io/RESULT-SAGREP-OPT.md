# RESULT sagrep-opt recursion/files grid (Sunny, 2026-12-12, muse DM 49310)

Hotspots first (HOTSPOTS.md, relay 49365): 5000/-r strace per file mmap 3.07 + munmap/openat/statx/write/fstat/close 1 each, 3.2 page-faults/file; --files per file mmap 2.07 (walk join allocs) + write 2 + statx 1. JEV route A single-thread syscall-cut 0.52 vs A+parallel 0.48 (jev/jev_opt_route.answer.json).

Change (tssla/translate.mjs HOST_PRELUDE only; host_prelude.sa mirror, patch_opt.py):
- Walk: libc opendir/readdir d_type (fstatat AT_SYMLINK_NOFOLLOW only on DT_UNKNOWN) + openat(dirfd,name) for files/subdirs; mutable 64K display buffer append/truncate, no per-entry child/display/prefix allocs; old read_dir_entries walk kept as >64K display overflow fallback.
- Output: one buffered stdout state per walk (64K), flush at walk end; zero-length flush writes nothing. --files and -r/-c/-l all through it; prefix colon as flag, not joined string.
- File scan: read() into reusable 256K buffer first (short read = EOF, no fstat); only on buffer-full fstat, mmap if regular and bigger, else grow. Direct-file and stdin paths share the buffered state.
Semantics held: hidden included, symlinked subdirs not followed, root trailing slash followed, binary NUL message, rc 0/1/2.

Correctness (sala demos/grep verify.py check, box): 21 small + 5 spec, 7 three-way byte-for-byte vs GNU grep -F/rg, sci three words sorted diff empty, -l/--files sorted, large split + late NUL. ALL PASS. Spot vs baseline binary: -r/--files sorted diff empty, -rc/-rl/stdin/absent rc identical.

Bench verify.py bench repeats15 (bench-opt15.log; load before 3.66/4.73/5.94; rg 14.1.0 -j8 recursive/files; median ms, ratio vs rg; baseline bench15f ratio in parens):
100MB low 52.5/35.0=1.50x (1.91); high 135.9/151.2=0.90x (0.74); high/-c 77.6/81.4=0.95x (0.96); high/-i 243.9/225.2=1.08x (0.82); sci/-r 17.0/14.4=1.18x (2.17); 5000/-r 37.3/22.6=1.65x (18.73); sci/-l 13.1/10.5=1.25x (2.20); sci/--files 5.9/7.4=0.80x (8.03).
Short cells: 5000/-r now beats rg-j1 (61.1) and GNU grep (48.4), remaining gap is rg -j8 parallelism; --files beats rg-j8. Absolute times not comparable across bench days (load/cache), ratios are.
strace after (5000/-r): openat/read/close 1/file, mmap 43 total, write 10 total, statx 0, fstat ~0.
Next: parallel walk needs SA thread/fn-ptr surface (none in translator today) — registered, not faked. 100MB-low memmem+NUL scan and -i fold remain separate cells.
