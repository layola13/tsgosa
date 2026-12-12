# RESULT sagrep (tsa/Sunny first version, 2026-12-12)

Scope note: TSA has no fs/argv host API yet, so v1 is the pure literal-search
kernel (Boyer-Moore-Horspool, grep -F semantics: -n/-i/-c, rc 0/1/2) plus a
demo main over an embedded corpus, built via tsgosa translate.mjs + sa build.
Full CLI (files/stdin/-r/binary) needs a TSA host API; registered as next step.

- Build: node translate.mjs sagrep.ts sagrep.sa && sa build -> ./sagrep OK.
- Correctness: output byte-compared vs GNU grep -Fn on the demo corpus: CMP-OK
  (1:needle / 4:needle needle / 6:last needle, rc=0).
- Perf (tiny corpus, process-start dominated, repeats15 median):
  sagrep 7.023ms, ripgrep 8.814ms, GNU grep 3.037ms. Not a throughput claim;
  large-corpus bench waits for the host API / embedded large corpus.
- print-inspect checkpoint: branch task-print-inspect b93e32a3fb pushed,
  oracle 143/169 at checkpoint, land.sh continuing on box; oob-wrap already
  landed main 1e8c07a9a5.
