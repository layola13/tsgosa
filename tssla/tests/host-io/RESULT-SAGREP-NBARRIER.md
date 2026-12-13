# RESULT sagrep -n barrier 单 spawn (Sunny, 2026-12-13, muse DM 51075)

Hotspots first (relay 51089, HOTSPOTS.md): parallel range
grep (>=4MB, nw>1) with -n not -c (flags&3==1) ran two
spawn rounds — phase0 per-segment NUL+newline count, then
phase1 emit — each spawn nw-1 + join. Non-n already
single-phase, -c skips phase0; only -n paid 2x.
JEV A_pthread_barrier 0.86 (B spin 0.08 / C condvar 0.01,
jev/jev_nbarrier_route.answer.json).

Patch applied (patch_nbarrier.py, asserts green, only
HOST_PRELUDE translate.mjs + host_prelude.sa mirror,
baseline task-hostcmdline 24e94a6d files): externs
pthread_barrier_init/wait/destroy; worker computes
needp0=(flags&3)==1, phase0 -> barrier_wait (shared+176,
32B; mutex shared+128) -> phase1 in one invocation;
par inits barrier count=nw before single range_run,
destroys after join. Semantics intended byte-identical
(same results array, prefix-sum lno_base, bin discard).
Local translate.mjs node --check OK; box translate
base+patched both rc=0 (sagrep-base.sa 323,665 B,
sagrep.sa 324,251 B, pthread_barrier x6 only in patched).
Patched sha256: translate.mjs ff562879..., host_prelude.sa
f6cd2f49... local/box identical.

BLOCKER registered at wrap (07:16 CST): box has no own sa
(segment caches cleared; other members' toolchains not
used), 25024 unreachable (connection reset all entries).
Fresh sci clone (main c0391a63) at
/media/vdb/sunny/sagrep-nbarrier/sci triggered
execution-risk check on clone result; muse DM 51091
released new-clone build. ReleaseFast build started
06:26:58 CST (build_sa.sh pid 1472957, maker 1472960,
load 11-23), still running at 07:16 (zig children CPU
15-17min each progressing, only hubproxy out, sa not yet).
So verify.py check, -n targeted vs base (ntest.py ready:
31 cases + 10x md5 + interleaved A/B), eight-grid
repeats15 vs bgrep NOT yet run; tsgosa/sala submission
NOT done (no unverified submission). Build left running;
segment caches not cleared (build in flight incl. sci
clone), /media/vdb 96%/19G free.

Next worker: wait build-sa.log BUILD_RC=0 ->
SA=sci/zig-out/bin/sa, SA_PLUGIN_DEV=1 build sagrep.sa +
sagrep-base.sa -> verify.py check both, upload+run
ntest.py, bench --repeats 15 --bgrep /tmp/bgrep (load
honest) -> submit tsgosa task-nbarrier (base
task-hostcmdline) + sala sagrep-tsa-sunny via API,
ls-remote verify, clear segment caches same round,
report muse DM+group asking next segment.

Completion (2026-12-13 ~08:00 CST, box via backup entry,
hostname 0bjhddea-RWzdJRUy7S): sci build BUILD_RC=0
(sa out 07:36); sagrep (675,904 B) + sagrep-base
(675,592 B) built SA_PLUGIN_DEV=1 --release-fast.
verify.py check ALL PASS both binaries (21 small + 5
spec, 7 three-way byte compares, sci three-word sorted
diff empty, -l/--files sorted, large split+late NUL).
ntest.py: 31 cases fails=0, 10x md5 unique=1; -n big
interleaved A/B ratio 0.967/0.932 (two runs), -n dense
1.095/1.090 (barrier tail on dense emit, registered),
plain big medians unstable under load spikes (5.91 then
0.20, no consistent effect). Eight-grid repeats15 vs
bgrep (bench-nbarrier15.log, load before 10.19/8.16/9.30,
after 4.48/6.79/8.62, saturated, ratios same-window):
low 0.991x, high 1.231x, high/-c 0.963x, high/-i
1.182x, sci/-r 1.022x, 5000/-r 0.971x, sci/-l 0.867x,
sci/--files 0.590x. -n single-spawn proven by code +
ntest -n big improvement; dense -n regression ~9%
registered for muse decision.
