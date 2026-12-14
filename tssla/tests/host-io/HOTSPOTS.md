# RESULT sagrep 5000-r (Sunny, 2026-12-14, muse 53177/53180/53185)
Base tsgosa main 8730d07f + task-scirffi 36a09336, sala 9d996454.
Hotspots first relay 53184; JEV A_batch_claim_collect 0.50
(conf 0.33), Astra max C both (53185): A+B both done.
Probe load~0.6 reps31 min/med: sa hit 10.08/11.23 vs
bg-j8 9.14/10.76; miss 9.98 vs 8.84; threads 8 optimal;
--files/startup sa wins. C floor: serial collect 2.71ms,
parallel open/read/memmem ~5.1ms.
A1 batch claim 32: FALSIFIED +3.5ms (14.07 vs base
10.29 min; batch 4/8/16 monotonically worse; C probe
batch32 grouped/interleaved both ~4.9ms no repro;
strace syscalls/futex same). Not shipped.
A2 collect arena (bump 1MB blocks, no per-shard malloc):
neutral alone (10.41 vs 10.29). Kept.
A2b skip expand when top level all dirs and >=32:
serial expand collect of 5000 file shards was the wall.
C1 (threshold 96->32 unconditional) 5000-r 8.02 min vs
bg 9.56 but sci-r regressed 7.20 vs 5.48 (sci top mixed
26 dirs+47 files); all-dirs gate keeps sci expanding.
B inline small plain (memmem+emit_hit, binary-miss -1,
-i/-n/-c/-l/NL-pattern fallback core) in walk_rec+
par_worker; par_worker file shard opens/prefixes from
shard body directly + O_NOATIME fallback.
Patch HOST_PRELUDE only (patch_5000r.py asserts green,
translate 17b4c977). Self-built sa sci a09b0e8e clone +
sa-std-static (fresh libsa_std.a, binary 677KB libc only,
no ICU). Note: first build attempt followed /media/vdb/sci
symlink into another tree for ~1.5min, killed by exact PID
on discovery, symlink removed, clean git clone used after.
Correctness: verify.py check ALL PASS; ftest 17/17 vs
shipped (plain/-n/-c/-l/-i combos, binary/binmiss/exact-
262144/big/nonl/many, sorted stdout+stderr+rc); md5
sorted unique=1 (10x 5000-r).
A/B reps31 interleaved: B alone 9.99-10.48 min vs base
10.29-10.52; final A2B eight-grid reps15 x2 load~4.1
saturated (median/min sa vs bg): 5000-r 11.93/10.31 vs
14.98/13.08 and 11.55/10.22 vs 14.97/12.65 (base
14.47/12.62, 14.03/12.18) clear win; sci-r 7.03/6.20 vs
9.71/7.08, -l 5.64/5.03 vs 7.88/6.28, --files 2.64/2.29
vs 4.20/3.66, -i 40.26/32.84 vs 44.65/36.99 wins;
low/high/-c saturated noise on unchanged paths
(17.03/13.06 vs 12.61/11.34 etc, load 4.1 register;
low-load final pending window/25024).
Next per order: low.
