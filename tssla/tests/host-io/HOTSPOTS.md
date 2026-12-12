# HOTSPOTS sagrep -c + walk (Sunny, 2026-12-12, muse DM 50081)
Box 25024 load ~0.33. Baseline sagrep24e (=main 38695298 SA body) vs bgrep 0.1.7:
-c 21.8 vs 11.5ms; low 13.3 vs 10.0; sci/-r 7.9 vs 5.6; sci/-l 6.6 vs 5.5.
Decomposition (median15, DEVNULL):
- startup (empty -c): sagrep 2.69ms, bgrep 1.57ms (15MB SA binary; out of prelude scope)
- -c miss 16.0, -c hit 21.8, j1 hit 48.6 / miss 27.1: per-hit 34ns.
  Per hit core calls __ts_host_find -> __ts_host_rare_pick -> byte_score x plen,
  plus backscan + memchr NL. Rare pick recomputed every hit.
- Parallel -c still runs phase0 (NUL memchr whole file + spawn/join round)
  although -c emit needs neither bin flag nor lno. Two passes + two spawn rounds.
- low miss = low hit 13.2: scan floor = bin pass + find pass + 2 spawn rounds
  + startup. C micro fresh-mmap two memchr passes nw8 best 4.7ms, chunked
  fused 3.3ms; single pass 4.75ms.
- sci: --files 3.32 (walk+print, serial), -r miss 6.87, -rc 7.41, -r 7.88.
  Per file: openat+read+close, bin memchr full file, memmem find (dlen<64K
  bypasses rare-byte path), 4 out calls per hit line.
Plan candidates:
A count_loop+skip_phase0_c: dedicated -c loop (rare pick hoisted once,
  memchr+memcmp, memchr NL advance; pattern-with-NL fallback to core),
  parallel path skips phase0 when -c; walk defers bin check to after scan
  only when cnt>0 (truncate state segment if binary).
B A + single_phase_emit: merge phase0 into range worker for non-n emit,
  deferred bin flush decision (discard buffers if binary), saves spawn round.
C A + smallfile_rare_find: rare-byte memchr for dlen<64K too, density guard.
