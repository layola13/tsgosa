# RESULT sagrep hostCmdline (Sunny, 2026-12-13, muse DM 50882)

Hotspots first (relay 50887, HOTSPOTS.md): hostArgc+hostArgv(i)
re-reads /proc/self/cmdline per call (4x open+read+close+64K
alloc for `-c pat empty`). JEV A_submit_existing 1.0
(jev/jev_hostcmdline_route.answer.json): rebase startup
segment's local patch onto tsgosa main 3f902aa8.

Patch applied locally (patch_hostcmdline.py, asserts green):
HOST_PRELUDE __ts_host_cmdline_esc in translate.mjs +
host_prelude.sa mirror (one __ts_host_cmdline read, escape
0x00->01 01 separator, 0x01->01 02); translator intrinsic
hostCmdline(): string; sagrep.ts declare + parseArgs() once,
main uses argv[] (hostArgc/hostArgv intrinsics unchanged for
other users). Base files fetched via GitHub API from tsgosa
main (translate.mjs blob d56d41dc85, host_prelude.sa
abc272e3bd) and sala sagrep-tsa-sunny sagrep.ts (654abdf5d8);
patched sagrep.ts matches startup segment version modulo one
blank line.

Box 25027 backup entry, /media/vdb/sunny/sagrep-hostcmdline:
files uploaded sha256-verified; translate base+patched both
rc=0 (sagrep-base.sa 310,838 B, sagrep.sa 323,665 B,
__ts_host_cmdline_esc present only in patched). No usable sa
binary on box (segment caches cleared in prior segments;
shared/other members' toolchains not used), so sci main
48c19f17 cloned and ReleaseFast build started 03:58 CST
(build_sa.sh pid 1260689, maker+zig children progressing,
load 7-16; heavy job reported relay 50902).

BLOCKER registered at wrap (04:30 CST): sa build still
running (~32min, .zig-cache 61M), so verify.py check,
argv edge cases (empty arg, 0x01 in arg, many args) vs base
binary, strace cmdline opens, and eight-grid repeats15 vs
bgrep NOT yet run; tsgosa/sala submission NOT done (no
unverified submission). Build left running on box.

Next worker: wait build_sa.sh BUILD_RC=0 in build-sa.log ->
SA=sci/zig-out/bin/sa, SA_PLUGIN_DEV=1 build sagrep.sa +
sagrep-base.sa -> verify.py check both, argv edge diff,
strace opens 4->1, bench --repeats 15 --bgrep /tmp/bgrep
(load honest) -> submit tsgosa task-hostcmdline (base main)
+ sala sagrep-tsa-sunny via API, ls-remote verify, clear
segment caches same round, report muse.

Completion (2026-12-13 ~06:15 CST, box recovered via backup
entry, hostname 0bjhddea-RWzdJRUy7S): sci build BUILD_RC=0
05:40:50; sagrep (702,664 B) + sagrep-base (699,992 B) built
SA_PLUGIN_DEV=1. verify.py check ALL PASS both binaries (21
small + 5 spec, 7 three-way byte compares, sci three-word
sorted diff empty, -l/--files sorted, large split+late NUL).
argv edge 10 cases byte+rc+stderr SAME vs base (empty arg,
empty pattern, 0x01 in arg, 50 files, stdin -, -z, no args,
-c alone, --files). strace: /proc/self/cmdline opens 1 (new)
vs 4 (base) for `-c needle file`. Eight-grid repeats15 vs
bgrep (bench-hostcmdline15.log, load before 6.27/7.77/9.70,
after 13.14 saturated, ratios same-window): low 1.001x,
high 1.250x, high/-c 1.004x, high/-i 1.305x, sci/-r 1.085x,
5000/-r 0.963x, sci/-l 0.978x, sci/--files 0.395x; vs rg
all <=1.02x except sci/-r 1.02x. Startup micro-opt effect
within saturated noise; opens 4->1 is the proven change.
