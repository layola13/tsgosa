# HOTSPOTS sagrep walk overhead (Sunny, 2026-12-12, muse DM 50315)

Baseline main 3f902aa8 (cwalk+singlephase). 25024 entry banner
timeout/reset all evening (direct + backups); work moved to 25027
backup entry 31.59.138.83, load ~11 (honest: ratios noisy, use
interleaved medians + syscall counts + prior 25024 low-load bench).
Baseline binary built on 25027 from main translate.mjs + sagrep.ts.

Prior 25024 low-load (singlephase bench): sci/-r 10.40 vs bgrep
7.47 (1.39x), sci/-l 7.35 vs 5.88 (1.25x), sci/--files 3.83 vs
4.40 (0.87x), 5000/-r 0.95x. sci = 525 files / 9.93MB (24),
507 files (27). Startup empty -c: 2.69 vs bgrep 1.57 low-load;
25027 load~11: 5.93 vs 2.48. Startup delta alone ~half the
sci/-r gap and ~all the -l gap; binary/runtime init is outside
HOST_PRELUDE scope.

Walk path per file (code read, host_prelude.sa):
- collect top level, expand 2nd level when grep & count<96:
  shard alloc+path memcpy per entry, expand opendir+closedir per
  top dir serially, then worker opendir/open by full path again.
- worker allocs per thread: disp 64K + obuf 64K + readbuf 256K.
- walk_rec per entry: strlen, disp memcpy append, openat+read+
  close (3 syscalls/file, already minimal), out_maybe_flush call.
- grep_buf_core per file: hint/rare path only when dlen>=64K;
  sci files avg ~19KB so find = glibc memmem per hit line, plus
  per-hit backscan byte loop + memchr NL + 4 out() calls
  (pref/colon/line/NL), each out loads state + memcpy.
- -l: first hit exits, but every file still open+read whole file
  (readbuf 256K, short read = EOF) + memmem scan.

Plan candidates:
A smallfile_rare_emit: rare-byte memchr find for dlen<64K too
  (plen>=2, score-only rare pick hoisted in core hint, density
  guard fallback to memmem), emit pref+colon+line+NL with fewer
  out() calls where contiguous fit allows.
B collect_alloc_cut: shrink worker obuf/readbuf, skip expand
  double-opendir by keeping dirfds, shard arena alloc.
C startup_cut: shrink binary/runtime init (outside prelude,
  needs sci/sa investigation, registered not faked).
