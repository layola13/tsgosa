# RESULT cmdline prelude patch landing (Sunny, 2026-12-12, muse DM 49912/49922)

Patch: HOST_PRELUDE __ts_host_cmdline in tssla/translate.mjs (mirror
tssla/tests/host-io/host_prelude.sa) now reads /proc/self/cmdline via
libc open/read/close into a 64K buffer instead of
sa_std_fs_read_file. Reason: sa 0.1.8 std returns empty for procfs
size-0 files (found on 25024 low-load retest, patch_cmdline.py
proven there: verify ALL PASS, eight cells <=0.84x vs rg-j8);
argc/argv then saw no args. Same SA body as the proven generated-.sa
patch; open/read/close externs already declared in the prelude.
Diff: 2 files, +38/-18. Translator sha256 4339c10e... (was
c77c64fe... at e91e0686).

Full re-verify on box 25027 (gate.sh, 17:18-18:27 CST, load ~9-11):
- oracle id check OK.
- nameset 66 = 63 OK + 3 REJECT same-code (any-destructure-rest
  UNSUPPORTED_ANY_ESCAPE, tail-fn UNSUPPORTED_CALL_TARGET,
  x10-union-elem UNSUPPORTED_ANY_ESCAPE), zero regression.
- gate-0 F1/F3/F4 OK, F4-async REJECT; negatives 9/9 REJECT;
  prim tr/build/run=0, prim .sa sha ab8da104 (unchanged).
- oracle 169 (TSSLA_DATE_TZ=UTC) vs hostio (main e91e0686):
  both 61 REJECT / 93 OK / 15 TRANSLATED, verdict changes 0,
  sha changes 0, NEW FAILURES [], compare rc=0.
- sala verify.py check ALL PASS on fresh sagrep build from patched
  translator (21+5, 7 three-way byte compares, sci three words
  sorted diff empty, -l/--files sorted, large split + late NUL).
GATE ALL GREEN.

Landing: commit on top of e91e0686 pushed to tsgosa main (FF);
ls-remote readback in segment report. Sala: demos/sagrep-tsa-sunny
translate.mjs + host_prelude.sa refreshed to patched versions and
sagrep-tsa-sunny FF-landed to sala main (chapter per DM 49912).
Segment caches stripped after landing.
