# sagrep-tsa recursion/files hotspots (2026-12-12, muse DM 49310)

Baseline (bench15f, repeats15): 5000 small files/-r 2018.7ms vs rg-j8 107.8 (18.73x), rg-j1 289.8; sci(507 files)/--files 97.7 vs rg 12.2 (8.03x), rg-j1 6.4; sci/-r 203.3 vs 93.7 (2.17x); sci/-l 185.2 vs 84.1.
Fresh box spot (load ~6): 5000/-r 1.14s, 5000/--files 0.34s, sci/--files 20ms vs rg 16ms, single file 6ms.

strace -c 5000 --files: mmap 10342 (2.07/file), write 10000 (2/file), statx 5101 (1.02/file), getdents64 202, openat 116, close 111.
strace -c 5000 -r: mmap 15343 (3.07/file), munmap 5006, openat 5117, statx 5101, write 5000 (1/file), fstat 5007, close 5112, getdents64 202.
perf 5000 -r: 16101 page-faults (3.2/file), user 318ms sys 219ms elapsed 588ms.

Ranked hotspots:
1. Per-entry string allocs in walk: child + childdisp joins (alloc=mmap each, page fault each) + prefix join in -r. 2 mmap/file even in --files mode.
2. sa_std_fs_read_dir_entries stats every entry: statx 1/file. libc readdir d_type avoids it (DT_UNKNOWN/symlink fallback only).
3. Per-file mmap+munmap+fstat for ~800B files; open by full path (component lookups). openat(dirfd,name) + read into reusable buffer for small files.
4. Unbuffered --files output: 2 write/file (name + newline). -r: per-file output flush write even on no match. Global buffered stdout, flush on exit/eprint.
5. Per-file cpath alloc+memcpy and statbuf alloc in host_grep (arena mallocs, minor vs mmap joins).
6. NUL memchr full scan per file before match check (minor at 800B; matters 100MB-low cell, out of this segment's two short cells except as defer-if-no-match for small files).
7. Single thread vs rg -j8 on recursive/files cells (rg-j1 5000/-r 290ms still 7x faster than baseline; syscall cut first).

Route (JEV jev_opt_route: A 0.52 / B A+parallel 0.48 / C 0 / D 0): A single-thread syscall cut first — libc opendir/readdir + openat dirfd walk, mutable display buffer append/truncate, global buffered stdout, small-file read() into reusable buffer, stack statbuf, no per-entry alloc/stat/write. Measure eight-grid; parallel walk only if short cells remain dominated by thread count after A.
Semantics held: hidden included, symlinked subdirs not followed, root trailing-slash followed, binary NUL message, rc 0/1/2, verify.py check + GNU grep -F byte compare.
