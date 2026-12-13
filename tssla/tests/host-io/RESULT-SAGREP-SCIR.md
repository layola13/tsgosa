# RESULT sagrep sci/-r serial segment (Sunny, 2026-12-13, muse DM 51689)

Hotspots first (relay 51708, HOTSPOTS.md): base
task-lowrl 057278f9, sci/-r parity 0.99-1.02 vs
bgrep. 25024 a2fc277fcc51 load ~0.5-0.8. C probe:
collect top80 0.03-0.06ms, serial expand to 404
shards 0.23-0.33ms, parallel4 expand 0.32-0.42ms
(spawn cost exceeds saving; collect/expand
parallelization is a dead end at this scale).
sci/-r devnull j4 5.31/j5 5.18/j6 5.42ms, miss
j4 4.89 (emit share ~0.4ms; 13532 hits/1.34MB).
JEV A_emit_flush_cap5_expand2 0.39
(jev/jev_scir_route.answer.json); ablation then
dropped two of its parts (below).

Patch (patch_scir.py asserts green, HOST_PRELUDE
only translate.mjs + host_prelude.sa mirror, base
task-lowrl): fused plain emit_hit (one reserve +
memcpy prefix/colon/line/NL per hit instead of
2 out() calls; -n path unchanged, non-dyn state
falls back to old out() sequence); walk thread
cap 4->5 for 256<=shards<512; shard/arr via libc
malloc (no SA alloc zeroing); binary notice
3 stderr writes under state mutex (base notices
interleave/corrupt under parallel walk: 78-89/96
intact lines; new 96/96). Ablation (interleaved
A/B reps41): flush threshold 240K hurt (pipe
drain), second expand pass hurt (serial collect
+ path opens), both dropped. Patched sha256
translate.mjs b261a895..., host_prelude.sa
0378adce... local/box identical, node --check OK,
box translate rc=0, sagrep 706,904 B / base
706,072 B, DT_NEEDED libc+ld only (no ICU).

verify.py check ALL PASS both binaries. stest.py
19 cases fails=0 (dense/-n/no-NL/binary/longline/
-i/-c, deep 3-level tree -r/-rl/-rc/-rn/-ri/
--files, sci -r/-rl/-rc/-rn sorted vs base,
binary-notice intactness), ttest.py 14/14,
10x md5 unique=1.

Eight-grid repeats15 vs bgrep, 25024 pipe-drain,
new+base same-window interleaved, two rounds
(load before 1.11/1.82): low 1.025/0.946, high
0.858/0.875, high/-c 0.918/0.886, high/-i
1.061/1.138, sci/-r 0.953/0.944, 5000/-r
0.836/0.841, sci/-l 0.959/0.959, --files
0.617/0.626. sci/-r absolutes new 6.262/6.435ms
vs base 6.605/6.621 same window, bgrep
6.568/6.818: clear win, was parity. Earlier
three rounds at rising load (bgrep medians swing
5.6-6.5ms) sci/-r 1.02-1.12 registered; low/-i
flip around 1.0 by window, registered. Bench
logs bench-scir15d/e.log sha 5d4542cd/0c11bef3.
