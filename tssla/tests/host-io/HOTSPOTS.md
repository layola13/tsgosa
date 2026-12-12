# sagrep low range + sci level-2 shard hotspots (muse DM 49506)

Baseline bench15 (sagrep-par): low 41.5ms 1.27x, sci/-r 14.4ms 1.06x vs rg-j8;
5000/-r 0.72x, --files 0.79x already win. Remaining short boards are the two
assigned: single-file low (serial two-pass rare-byte scan) and sci/-r tail.

sci/src shape (box measure): 73 top entries (26 dirs); level-2 = 383 shards.
runtime subtree = 3.82MB / 192 files = 44.6% of dir bytes in ONE top shard;
next emit_js 7.8%. With 8 workers the runtime shard is the critical path.
Expanding dir shards one level (runtime -> 77 children) removes the tail.
5000 corpus = 100 equal top dirs (balanced already, 0.72x): expansion must
not hurt it -> expand only when top count < 96 (sci 73 yes, 5000 100 no),
grep mode only (--files serial below 256 shards stays as-is).

low: 100MB, 125 hits, serial 41.5ms (NUL memchr + rare-byte find, page
faults). Line-aligned range split over 8 workers parallelizes scan+faults;
per-worker dynamic output buffer, flush in range order after join keeps
byte-identical single-file output. Semantics to preserve: binary NUL
anywhere suppresses all lines + one stderr notice (needs phase-1 NUL scan
per range before emit decision), -c/-l single final emit, -n line numbers
need per-range newline counts (phase-1, only when -n). -l keeps serial
early-exit. Threshold >=4MB regular/mmap path; nested spawn inside -r walk
only for huge files, correctness unaffected.
Also: verify.py bench already measures SAGREP_THREADS=1 variants but the
prelude ignores the env; honoring it (cap workers, walk+range) makes -j1
honest and gives a serial control.

Routes: A) level-2 expand (top<96, grep mode) + two-phase range scan
(NUL/NL phase, then grep phase, ordered flush) + SAGREP_THREADS cap;
B) A but single-phase range with per-range binary handling (wrong late-NUL
semantics unless output held and discarded: buffer all, discard on any
NUL -- simpler, one pass, but binary large files waste emit work);
C) collect-all-files for sci + range scan (perfect balance, serial collect
+ 383..5000 path allocs before grep).
