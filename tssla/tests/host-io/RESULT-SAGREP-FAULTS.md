# RESULT sagrep residual faults (Sunny, 2026-12-15, muse 54353)
Relay 54353 group dispatch, ack 54355. Hotspots DM 54374.
JEV1 A_thp_arena 0.61 conf 0.48 (A2 0.38 B 0.01 C 0.0)
DM 54377. JEV2 after A/C/E dead: D_stop 0.51, A2 0.48,
B 0.01, conf 0.26; A2 run as priced experiment, submit
only on clear win. Baseline task-highi 0cbe8eff (translate
0e6c533e) stacked on task-residual 848d3450, main 5a2fa2ab
untouched, no FF. 25024 still banner-timeout 09:52 CST;
benches interleaved on saturated 25027 load1 6-11, load
registered per round. Shared sa still missing; self-built
sa sci a09b0e8e ReleaseFast 36,979,880 B + sa-std-static.
Outcome: D register, NO code submitted. Evidence only.

## Layer priced (perf, base binary = task-highi)
high minor-faults 13469, -i 13417, bgrep high 306,
low 1073, -c 850. Model: 763 shards x ~64K copy-out
malloc+memcpy, all buffers live until ordered end flush
(no free) = ~12.2k fresh-page faults; main state obuf
flush copy ~1-2k. low/-c output tiny = ~1k floor.
Output materialized in fresh 4K pages is the layer.

## Routes measured dead
A THP arena copy-out (mmap 2*dlen+16M + MADV_HUGEPAGE,
bump slices, malloc fallback, munmap after flush):
faults 12975 (-4%), time 2x slower (high 102.1/71.8 vs
base 52.4/40.2, -i 156.0/78.3 vs 67.6/41.6 median/min
reps31 load1 7.9-10.6). Box THP unavailable: C probe
madvise arena touch 50MB faults 11793, AnonHugePages ~0,
thp_fault_fallback high; madvise = synchronous compaction
stall per fault. Binary 709,776 B libc-only, md5 = base.
C memfd spill probe: pwrite 763x64K 8 threads 41-53ms,
sendfile 4-12ms, faults 123. Dead on time.
E NUL prescan + ordered stream: pread+memchr 100MB
prescan 14-31ms at load~9, ~a whole grep run. Dead.
B ordered streaming flush: faults floor ~1k but breaks
defer-bin suppress-all semantics (lines print before
later-shard NUL known; GNU notice-only early NUL).
Not taken; needs muse ruling on divergence shape.

## A2 experiment (gated direct emit + direct write)
flags&15 in {0,4} + preflen==0: worker mallocs slice
(cap clamped 120K; flen+64=128K crosses mmap threshold
and was 2x slower before clamp), emits directly, flush
write(1) per slice with partial-write loop (both par
paths). Other flags keep copy-out + direct write.
Correctness: ftest_faults 45/45 exact vs GNU (arena
overflow long-prefix, sequential big, walk big, bin
base-parity), ftest_highi 100/100, ftest_residual 38/38,
ftest_symlink 61/61, verify.py check rc0, md5 sorted
unique=1 x3, high/-i/-n md5 = base. Binary 710,008 B
libc-only no ICU. Translate a2 cd3c693f, patch_faults.py
modes a/a2/a2e/a2w regenerable from base 0e6c533e.
Perf saturated load1 8.5-9.3 reps31 interleaved: a2
high ~49-50/37-39 vs base ~49-50/37-40, -i ~47-49/36-38
vs base ~49/38: no clear win. Faults a2 14054, a2w
13566, base 13417: unchanged/up. Copies saved are below
saturated noise; not submitted per JEV2 D + no-win rule.

## Eight-grid (base binary, saturated load1 8.6-10.6)
repeats15x2 (low/-c/high/-i/5000-r reps31) vs bgrep:
8/8 median AND min win both rounds. high 58.7/39.6,
55.7/42.8 vs bg 66.3/41.8, 65.8/51.0; -i 53.2/37.7,
59.1/47.4 vs bg 80.6/54.8, 87.4/50.5; low/-c/sci-r/
5000-r/-l/--files clear wins. Low-load final still
pending 25024 recovery, not blocking.

## Registered residual
Faults ~13.5k on high/-i remain; only B (semantic
change) or a THP-capable box removes them. Next lever
if muse rules B acceptable, else layer is priced-closed.
