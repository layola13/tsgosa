# sagrep (Sunny/tsa) source package, 2026-12-12 ~10:40 CST snapshot

Contents:
- sagrep2.ts: current CLI source (host IO intrinsics: hostArgc/hostArgv/hostIsDir/hostListDir/hostGrep/hostGrepStdin/hostWalk/hostEprint/hostExit; flags -n/-c/-i/-l/-r/-F semantics).
- sagrep.ts: v1 pure literal-search kernel (Boyer-Moore-Horspool, embedded demo corpus).
- host_prelude.sa / find.sa / walk.sa / line_match.sa: SA host prelude + memchr line-split/match kernel pieces injected by the translator.
- translate.mjs: current tsgosa translator snapshot actually used to build (copied from ~/workspace/v_extends/print-inspect/work/translate.mjs at packaging time; includes HOST_PRELUDE injection). translate-base.mjs (pre-host-patch base) not included.
- patch_host.py / patch_find.py: scripts that injected host_prelude.sa / find.sa into translate.mjs (paths inside are Sunny-local absolute paths; adjust before reuse).
- sync_translate.sh: Sunny's box sync+build script (chunked translate.mjs sync to Colab /media/vdb/sunny/sagrep/io, then build). Box-specific; see generic build below.
- RESULT-SAGREP.md: verify/bench record for v1.

Build (as run on box, from sync_translate.sh):
  node translate.mjs sagrep.ts sagrep.sa
  SA_STD_DIR=<sci checkout> sa build sagrep.sa -o sagrep
  (box form: HOME=/media/vdb/sunny TSSLA_DATE_TZ=UTC node translate.mjs sagrep.ts sagrep.sa;
   HOME=/media/vdb/sunny SA_STD_DIR=/media/vdb/sci PATH=/tools/zig:$PATH env -u SA_PLUGIN_DEV /media/vdb/sci/zig-out/bin/sa build sagrep.sa -o sagrep)
  Note: sagrep2.ts is the IO CLI source under active development at snapshot time; the recorded build/verify in RESULT-SAGREP.md is for sagrep.ts v1.

Verify/bench record (RESULT-SAGREP.md): v1 output byte-compared vs GNU grep -Fn on demo corpus CMP-OK (rc=0); tiny-corpus repeats15 median sagrep 7.023ms, ripgrep 8.814ms, GNU grep 3.037ms (process-start dominated, not a throughput claim). IO version (sagrep2.ts) eight-grid verify/bench not yet recorded at snapshot time; Colab box unreachable (watchdog unknown since 08:12 CST) so no fresh build/verify was run for this package.

Excluded per order: corpora, binaries, caches (none included).
