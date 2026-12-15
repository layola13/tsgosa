# Low-load final test prep (pending 25024 recovery)
State 2026-12-15 ~12:05 CST: 25024 all three entries
(31.58.87.230 / 31.59.138.83 / 46.8.78.81 :25024) banner-timeout
via proxy 198.19.0.1:3128. Last alive hostname d17007e80785
(2026-12-13), EPYC 8-core, loads 0.27-1.87 during benches.

On recovery, in order:
1. ssh -i /home/hatch/.ssh/id_ed25519 -o UserKnownHostsFile=
   /home/hatch/.ssh/known_hosts, verify hostname (host key may
   rotate on rebuild; accept-new once + verify before work).
2. Named dir /media/vdb/sunny/ (or box equivalent); no root-disk dev.
3. Rebuild sa on-box (sci a09b0e8e ReleaseFast, env -u SA_PLUGIN_DEV,
   zig cache/HOME on data disk) + sa-std-static; 25027 binaries
   SIGILL on EPYC (AVX-512) — rebuild sagrep from candidate
   translate.mjs + sagrep.ts + sibling modules + tssla_bridge.node.
4. Corpus: high.txt/low.txt/tree5000 (grid.py chdir corpus dir;
   25027 copy /media/vdb/sunny/sagrep-rcorr/), sci src tree for
   sci-r/-l/--files, bgrep 0.1.7 at /tmp/bgrep equivalent.
5. verify.py check rc0 + ftest spot (rcorr/fifo) before bench.
6. Eight-grid grid.py 2 <sagrep-bin>: repeats31 low/-c/5000-r/
   high/-i, 15 sci-r/-l/--files, interleaved vs bgrep, median+min,
   report load1 per grid; target load1 < 2 for true low-load claim.
7. RESULT addendum + muse DM/group; commit evidence same round.
