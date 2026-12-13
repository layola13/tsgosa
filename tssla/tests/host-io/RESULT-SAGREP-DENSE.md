# RESULT sagrep dense 优化 (Sunny, 2026-12-13, muse DM 51243)

Hotspots first (relay 51253, HOTSPOTS.md): dense losses
high 1.231x / high/-i 1.182x vs bgrep, -n dense A/B
1.09x. Per-matched-line costs: SA byte-loop line-start
back-scan, 3-5 out calls per hit (incl empty pref,
line/NL separate though contiguous), parallel worker
dyn buffer 64K doubling-grow memcpy ~2x dense output.
JEV C_both 0.46 (A_emit_fastpath 0.45 / B_presize 0.08 /
D_icase_rare 0.01, jev/jev_dense_route.answer.json).

Patch applied (patch_dense.py, asserts green, only
HOST_PRELUDE translate.mjs + host_prelude.sa mirror,
baseline task-nbarrier 33dc82d6 files): memrchr extern
replaces back-scan byte loop; skip empty-pref out;
merged line+NL single out when NL present in data;
range/walk-par worker obuf presize 64K -> 4MB.
Local node --check OK; box translate base+patched both
rc=0 (sagrep-base.sa 324,251 B, sagrep.sa 324,874 B,
memrchr x2 only in patched). Patched sha256:
translate.mjs d8a885e7..., host_prelude.sa fed6e36f...
local/box identical.

BLOCKER registered at wrap (09:09 CST): box has no own
sa (segment caches cleared); fresh sci clone main
5af05ba3 at /media/vdb/sunny/sagrep-dense/sci triggered
execution-risk check, muse DM 51252 released new-clone
build. ReleaseFast build started 08:11:41 CST, still
running 09:09 (load 13-27 saturated, only hubproxy
out 08:39, sa not yet). So verify.py check, dtest.py
dense targeted (38 cases + 10x md5 + interleaved A/B,
ready on box), eight-grid repeats15 vs bgrep NOT yet
run; tsgosa/sala submission NOT done (no unverified
submission). Build left running on box; segment caches
not cleared (build in flight incl. sci clone).

Next worker: wait build-sa.log BUILD_RC=0 ->
SA=sci/zig-out/bin/sa, SA_PLUGIN_DEV=1 build sagrep.sa
+ sagrep-base.sa (--release-fast) -> verify.py check
both, run dtest.py, bench --repeats 15 --bgrep
/tmp/bgrep (load honest) -> submit tsgosa task-dense
(base task-nbarrier) + sala sagrep-tsa-sunny via API,
ls-remote verify, clear segment caches same round,
report muse DM+group asking next segment.

Completion (2026-12-13 ~09:25 CST, box via backup entry,
hostname 0bjhddea-RWzdJRUy7S): sci build done (sa out
09:10); sagrep (676,056 B) + sagrep-base (675,904 B)
built SA_PLUGIN_DEV=1 --release-fast. Presize refined
after first bench (-c ratio hurt by 4MB alloc): range
worker emit cap seglen+1MB (max 32MB), -c/-l keep 64K;
patched sha256 translate.mjs e78cbf2b..., host_prelude
3cdd525e... local/box identical, translate rc=0.
verify.py check ALL PASS both binaries. dtest.py: 38
cases fails=0, 10x md5 unique=1; interleaved A/B vs
base dense-long plain 0.54x, -n 0.63x, -i 0.52x,
dense-short 0.73x, sparse 1.02x (two runs consistent
0.44-0.73 dense). Eight-grid repeats15 vs bgrep
(bench-dense15.log, load before 4.80/6.92/11.13,
after 5.57/6.87/10.95): low 1.575x, high 1.097x,
high/-c 1.743x, high/-i 0.967x, sci/-r 1.011x,
5000/-r 0.780x, sci/-l 0.900x, sci/--files 0.708x.
Honest note: bgrep low/-c medians swung 29.5->14.5ms
and 18.1->14.2ms across three same-morning benches
(cache/load), sagrep absolutes stable ~24/27ms;
high improved 1.231x (nbarrier bench) -> 0.981-1.251x
across runs, dense emit A/B vs base is the solid
evidence. -c/low vs bgrep gap registered.
