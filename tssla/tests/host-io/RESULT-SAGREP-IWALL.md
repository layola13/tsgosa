# RESULT sagrep -i + sci/-r wall (Sunny, 2026-12-13, muse DM 52201)
Base main d88c9aef + task-scir2 6198f132 (ls-remote 核).
25024 全入口 reset（多次重试），25027 load~5.5-6.5
同窗 A/B + 八格，低负载终测待 24 恢复（登记）。
Hotspots first relay 52222; JEV A_swar_verify_hintcache
0.95 (conf 0.93). C probe 100MB dense -i single-thread:
fold-loop verify 24.7ms, SWAR or32 13.5, memmem 54.6.
Patch HOST_PRELUDE only (patch_iwall.py asserts green,
translate 20cf90e4, prelude 085cc32c both sides):
- icase verify SWAR or32 u64 head/tail when pattern has
  no 0x40-0x5f/0x60-0x7f non-alpha byte (safe scan once
  per buffer, bit8 in icase param); fallback inline-fold
  loop (xor diff, no fold() calls).
- state 40->56, hint cache +40/+48 keyed by patbody
  ptr + icase bit; exact best encoded in hint (>=64)
  like icase, find decodes, no per-find rare_pick.
Correctness: verify.py check both ALL PASS; itest
17/17 vs base (mixed-case dense, adversarial [{@`
patterns plen<8/>=8, -ri sci, -rc/-rl), md5 sorted
unique=1.
A/B interleaved reps31 x2 (25027 load~5-6.5, med ms):
-i new 46.3/47.2 vs base 55.8/57.3 (0.83x), bgrep
51.3/48.0 (~0.95x); sci/-r new 11.1/10.4 base
10.6/10.0 bg 10.6/10.2 (neutral); low/high/-c
neutral; -l new 8.6/8.8 base 9.2/9.3.
Eight-grid repeats15 vs bgrep (load 5.5-6.7, honest
saturated): low 1.617, high 1.215, -c 1.673,
-i 0.930, sci/-r 1.087, 5000/-r 0.981, -l 1.039,
--files 1.235. -i clearly improved (was 1.070
low-load); sci/-r remaining wall SA per-file FFI +
collect/spawn serial, hint cache neutral there.
