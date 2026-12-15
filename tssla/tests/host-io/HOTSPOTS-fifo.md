# HOTSPOTS fifo divergence (Sunny, 2026-12-15, muse DM 54550 phase2)
Measured on 25027 (fifo_matrix.py / fifo_matrix2.py, timeout-wrapped):
- GNU -r tree: SKIPS fifos in tree (rc0 fast) — SA already matches.
  Correction to rcorr registration "FIFO in tree GNU opens and blocks":
  that is -R only.
- GNU -R tree: opens fifos (blocks without writer); with writer searches
  them with prefix; -Rc/-Rl/-Rn include fifo entries. Symlink-to-fifo
  under -R also opened (two opens of same fifo block on 2nd).
- GNU fifo operand (also -r fifo operand): blocks, with writer reads,
  no prefix single operand. SA operand fifo already blocks (aligned).
- bgrep -r tree: BLOCKS on fifo (diverges from GNU -r); bgrep --files
  lists regular only; bgrep -R unrecognized rc2.
- SA current: -r/-R tree skip fifo + symlink-to-fifo; --files/-R --files
  list regular only. Divergence = -R search only (+ --files -R listing
  is rg-ism design choice, GNU equiv -R -l '' blocks).
- Extra found: sagrep --files -R <dir> prints literal "-R" as path
  (flag after --files treated as operand); -R --files works.
- /dev/null operand/-r: GNU=SA rc1.
Layer: classification kind=0 skip at collect/walk_rec/par_worker/
walk_slow (dt==1 DT_FIFO, fmt==4096 S_IFIFO, follow-stat fmt fifo).
L_FILE path openat+read256K: fifo read may return partial (pipe
semantics) and >256K writer hits lseek/grep_fd regular-file path —
correct support needs stream-until-EOF accumulate then grep_buf_core
defer decode, or chunked core with line carry.
