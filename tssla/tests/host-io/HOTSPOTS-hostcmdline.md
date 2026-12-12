# HOTSPOTS sagrep hostCmdline 去重读 (Sunny, 2026-12-13, muse DM 50882)

Baseline tsgosa main 3f902aa8 (cwalk+singlephase landed);
sci main 48c19f17 (startup-icu landed, no-ICU sagrep ~700KB).
Debt from startup segment RESULT secondary item: hostCmdline
patched+built locally 2026-12-12, tsgosa/sala submission owed.

Hotspot: parseArgs via hostArgc + hostArgv(i) re-reads
/proc/self/cmdline per call — 4x open+read+close+64K alloc for
`-c pat empty` (strace, startup HOTSPOTS). Each __ts_host_cmdline
call allocates 64K and re-reads whole file; argc+argv loop makes
it O(argc) reads. Empty-arg fidelity was why cmdline route exists
(sa_env_args_json drops empty args).

Existing local patch (sagrep-startup/patch_startup.py, built/ran
sagrep2): HOST_PRELUDE __ts_host_cmdline_esc — one
__ts_host_cmdline read, escape 0x00->01 01 (separator),
0x01->01 02; translator intrinsic hostCmdline(): string;
sagrep.ts parseArgs once from escaped string. Strace cmdline
opens 4->1. Risk surface: escape correctness (arg containing
0x01, empty arg, trailing separator, non-UTF8 bytes), string
length semantics in TS charAt loop, other hostArgc/hostArgv
users unchanged (intrinsics stay).

Candidates:
A submit_existing: rebase local patch onto main 3f902aa8
  (translate.mjs HOST_PRELUDE + host_prelude.sa mirror +
  sagrep.ts), verify.py check + targeted argv edge cases
  (empty arg, 0x01 in arg, many args) vs old binary,
  eight-grid repeats15 vs bgrep, submit tsgosa branch +
  sala sagrep-tsa-sunny.
B prelude_cache: keep hostArgc/hostArgv API, cache cmdline in
  prelude static (needs SA mutable-global probe; thread-safety
  of first-call race), sagrep.ts unchanged.
C register_only: skip, register debt again.
