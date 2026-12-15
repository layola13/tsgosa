# HOTSPOTS faults shard copy-out (Sunny, 2026-12-15, muse 54353)
Relay 54353 group dispatch, ack 54355. Baseline task-highi
0cbe8eff (translate 0e6c533e) stacked on task-residual
848d3450, main 5a2fa2ab; no baseline named in dispatch, no
land order. Low-load final still waits 25024, not blocking.

## Fault model (code read, to price on box)
high.txt 100MB, ns=763 shards of 128K, olen ~64K/shard,
50MB output. Per shard copy-out: malloc(olen+1)+memcpy,
buffer leaked until ordered flush at end (no free anywhere).
763 x 64K fresh heap = ~12.2k minor faults. Main state obuf
flush copy: cap grows to ~8M, maybe_flush at 4M, ~2k faults
once. Sum ~= measured 13.5k (bgrep 1.2k: streams through
small reused buffers). Output materialized in fresh 4K pages
is the fault layer; bigger shards / arena bump alone do not
cut it (same output bytes touched).

## Candidate routes
A. THP arena copy-out: mmap arena (cap ~2*dlen+16M virtual),
   madvise MADV_HUGEPAGE (box THP=madvise), bump-allocate
   shard copies under claim mutex, malloc fallback on
   overflow/mmap fail. Semantics unchanged. Faults should
   drop to ~output/2M + main obuf ~2k.
A2. Direct arena emit + direct write flush: gated
   flags&15 in {0,4} and preflen==0 (olen<=seglen+1),
   worker reserves seglen+64 arena slice and emits into it
   (no wobuf, no copy-out memcpy); flush write(1) per slice
   after flushing pending state (no main-obuf copy).
   Other flag combos keep A/old path.
B. Ordered streaming flush + wobuf recycle: faults floor,
   but breaks defer-bin suppress-all semantics (lines would
   print before later-shard NUL known; GNU notice-only for
   early NUL). Semantics change, needs ruling; probe only
   if A/A2 fail.
C. memfd spill + sendfile: kernel pagecache instead of user
   faults; extra copies, fd/tmp risk. Fallback only.
D. Bigger shards / free-list recycle with end flush: live
   buffers still 763, faults unchanged. Dead on model.

## Pricing plan
perf stat minor-faults+task-clock base vs bgrep high/-i/low;
build A, A/B faults+time reps31 interleaved; then A2 if A
materializes THP; eight-grid repeats15x2 vs bgrep; ftest
highi/residual/symlink + new ftest_faults; verify.py.

## Measured (2026-12-15 morning, 25027 saturated load1 8-11)
Base faults: high 13469, -i 13417, bgrep high 306, low 1073,
-c 850. Model confirmed.
A THP arena: faults 12975 (-4%), time 2x slower (high
102/72 vs base 52/40 reps31 load8-10). Box THP unavailable:
C probe madvise arena faults 11793, AnonHugePages ~0,
thp_fault_fallback high; madvise synchronous compaction
stall. A dead. JEV first pick A 0.61 conf 0.48.
C memfd probe: pwrite 763x64K 41-53ms, faults 123. Dead.
E NUL prescan: pread+memchr 100MB 14-31ms load~9. Dead.
JEV re-decide: D_stop 0.51, A2 0.48, B 0.01, conf 0.26.
A2 experiment (gated direct emit into malloc slice cap
clamped 120K + direct write flush both par paths):
- slice cap flen+64=128K crosses mmap threshold -> 2x
  slower; clamp 120K fixes (grow fallback via samebuf).
- a2e emit-only 50.3/38.3 vs base 50.5/41.4 high;
  a2w write-only 49.3/35.1 vs base 47.8/38.0;
  a2 both ~base median, min mixed, load~8.5-9.3 reps31.
- faults a2 14054, a2w 13566, base 13417: unchanged/up.
- correctness: ftest_faults 45/45, ftest_highi 100/100,
  ftest_residual 38/38, ftest_symlink 61/61, verify rc0,
  md5 sorted unique=1 x3. Binary 710008 B libc-only.
Pending: calmer-window A/B + eight-grid; submit a2 only on
clear win, else D register with this evidence.

## Outcome
A2 no clear win saturated (faults 14054 vs base 13417);
eight-grid base 8/8 median+min win bgrep x2 load1
8.6-10.6. D register, evidence-only submit task-faults
stacked on task-highi. See RESULT-SAGREP-FAULTS.md.
