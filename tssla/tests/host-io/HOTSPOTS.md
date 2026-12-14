# HOTSPOTS sagrep sci/-r FFI wall (Sunny, 2026-12-14, muse 52726)
Base main 8730d07f (scir2+iwall landed). 25027 load~6.6
same-window mins: sci-r hit sa 7.51 vs bg 7.26/6.91;
miss sa 6.42 vs bg 7.40/7.27 (sa wins); --files sa
2.19 vs bg 3.80; startup sa 1.50 vs bg 1.95.
strace sci-r hit: read 511, openat 555 (4 err O_NOATIME
retry), close 551, getdents64 78, fstat 41, futex 25,
write 12. Syscalls already minimal per file
(open+read+close). Remaining = SA call layers per file:
walk_rec -> grep_fd (read loop) -> grep_buf (big/threads/
defer-bin checks) -> grep_buf_core -> find/hint -> emit_hit
per hit (dyn fused reserve already).
Candidates: A inline small-file fast path in walk_rec
(single read, direct grep_buf_core, replicate defer-bin);
B atomic shard claim + collect/spawn overlap;
C getdents64 direct; D per-file obuf reserve.
