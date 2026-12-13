# HOTSPOTS sagrep -i (2026-12-13, muse DM 51726 second half)
Base task-scir a2c03f13 (landing acceptance running on 25027).
25024 a2fc277fcc51 load ~0.5. high corpus 100MB interval2:
plain 32.7ms, -i 59.2, bgrep -i 45.2(med)/35.2(min),
-ic 47.3, -c 10.7; -i j1 154.8/j4 53.6/j8 45.1/j12 53.4;
-i miss (NEEDLE-QQQ) sagrep 41.6 vs bgrep 9.5ms.
Root: __ts_host_find icase path dual-memchr on FIRST byte
('N'/'n') in 64K windows + per-candidate fold verify with
SA fold calls. Miss text dense in 'n' candidates.
Fix candidates: A rare-byte icase (pick rarest pattern byte
via rare_pick, dual-case memchr only if alpha, fold verify);
B fold-verify inline (no per-byte call); C both.
