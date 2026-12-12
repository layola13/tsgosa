# RESULT sagrep-l sci/-l optimization + eight-cell retest (Sunny, 2026-12-12, muse DM 49541)

Hotspots first (HOTSPOTS.md, relay 49553): sci 507 files/9.10MB/max
232KB, allocator hits 356 files; strace -l openat/read/close ~1/file
already minimal. Waste: full-file NUL bin-scan before find although
-l/-c emit ignores bin flag; line-boundary back-scan + line-end memchr
after first hit before -l early-exit. JEV A_skipbin_earlyexit 0.95
(B no-expand-for-l 0.04, C parallel collect 0.01;
jev/jev_l_route.answer.json).

Change (tssla/translate.mjs HOST_PRELUDE only; host_prelude.sa mirror,
patch_l.py): grep_buf_core skips bin-scan when flags -l/-c (binary
notice only in normal line mode; parallel range path passes bin_known
and is untouched, -l never parallel); -l direct early-exit on first
find hit (cnt=1, no line-boundary work; existing -lc behavior
preserved -- note GNU -lc prints filename, rg -lc prints count,
sagrep prints count-of-1, pre-existing, registered not changed).

Correctness: sala verify.py check ALL PASS (21+5, 7 three-way byte
compares, sci three words sorted diff empty, -l/--files sorted, large
split + late NUL). Extra vs GNU grep -F: -l/-c on binary, late-NUL,
text, miss, binary-miss, multi-file all byte/rc equal.

Retest: low-load window did not materialize -- polled ~30min, loadavg
7.8-12.3 on 8 CPUs (other members' work); bench ran at the lowest
observed window, load before 7.80/8.57/9.08 (vs 10.87/11.21/9.65 for
sagrep-range bench), load after 12.57. Ratios same-window vs rg-j8,
sagrep-range ratio in parens: 100MB low 38.3ms 0.81x (0.74); high
1.00x (0.83); high/-c 0.56x (0.53); high/-i 0.83x (0.78); sci/-r
20.7ms 0.96x (0.79); 5000/-r 0.69x (0.77); sci/-l 16.5ms 1.15x
(1.00); sci/--files 0.68x (0.77). High-load noise dominates cell
movement; -l A/B same-window interleaved vs sagrep-range binary
(load ~8.9): -l 15.28->15.11ms, -c 17.98->16.52ms. Thread probe at
load ~9.5-11.5: -l best at SAGREP_THREADS=2-3 (12.6ms vs rg 13.6),
j8 14.4ms, j1 16.1ms -- oversubscription on saturated box; no thread
cap change made on saturated-box noise (would risk low-load cells).
Honest status: -l scan waste removed and verified; eight-cell
low-load confirmation still owed a genuinely low-load window.
