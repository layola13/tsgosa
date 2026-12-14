# RESULT sagrep symlink root fix (Sunny, 2026-12-14, muse 53474)
Relay 53474: Sunny修symlink根. Base tsgosa main 4451cb57
(scirffi+5000r+lowrw+pread+count landed), sala sagrep-tsa-sunny
b39f3b18, translate dc788c1b. Hotspots DM 53481. JEV:
A_isdir_follow_root_only 1.0, confidence 1.0 (B/C/D 0).

## Divergence / layer
Lowfinal found: sagrep -r on symlinked root dir -> 0 lines rc=1;
GNU grep -r and bgrep return hits. Semantics matrix measured:
GNU -r follows command-line symlink root only, internal symlink
file/dir/external/broken skipped silently; GNU -R follows
internal too (loop warnings, rc2); bgrep --files lists through
root link, internal skipped, -R unrecognized. sagrep -r on real
dir already equaled GNU -r (walk_rec/collect skip dt=10).
Root cause: sagrep.ts dir-vs-file via hostIsDir ->
__ts_host_is_dir -> sa_std_fs_metadata (lstat-like, symlink root
= not dir), fell into grepFile on a directory (0 hits rc1; also
needle linkroot rc1 vs GNU rc2 Is a directory; --files linkroot
printed the link itself). __ts_host_walk opendir follows root
link fine. verify.py only tested '-r needle link-root/' (trailing
slash), bare link-root untested.

## Change (HOST_PRELUDE only, patch_symlink.py)
__ts_host_is_dir: sa_std_fs_metadata -> fstatat(AT_FDCWD=-100,
path, statbuf, 0) stat-follow, S_IFMT==S_IFDIR. Internal
symlinks unchanged = GNU -r semantics. patch_symlink.py
regenerates translate from base dc788c1b; final sha 4deedea5.
Binary 709000B libc-only no ICU (self-built sa sci a09b0e8e
ReleaseFast 36979888B + sa-std-static; shared sa still missing).

## Correctness
- verify.py check ALL PASS (new + base): 21 small + 5 spec,
  7 three-way, sci src three-way diffs empty, -l/--files sorted,
  large-file split/order/late-NUL.
- ftest_symlink 61/61 exact vs GNU grep -F (rc/stderr exact,
  walk stdout sorted): roots linkroot/linkroot//linkchain/
  linkabs/linksub/real x -r/-rc/-rl/-rn/-ri/-rni, no-r
  Is-a-directory, --files root listing, symlink file root x
  plain/-c/-l/-n/-i, broken root plain/-r/--files, multi-root
  linkroot+real/absent both orders, -rc miss. Internal symlink
  file/dir/ext/broken/loop skipped (in real/linkroot trees).
  md5 sorted unique=1 x3 (-r/-rc/--files linkroot).
- Registered pre-existing divergences (base identical, not
  fixed here): walk binary-miss emits "Binary file X matches"
  notice where GNU silent; -r single file root prefixes
  filename where GNU does not; sagrep -R treated as -r
  (GNU -R follows internal links).

## Perf (25027 load1 3.6-4.2, interleaved, median/min ms)
Eight-grid repeats15 x2 (low/-c/5000-r reps31): 8/8 win bgrep
median both rounds. r1: low 10.83/9.15 vs 14.53/11.02; high
36.49/31.27 vs 39.19/33.64; -c 11.32/10.09 vs 14.10/12.15;
-i 42.65/37.47 vs 46.44/40.44; sci-r 6.52/5.54 vs 9.17/6.69;
5000-r 10.46/8.65 vs 13.51/10.17; -l 5.50/4.63 vs 7.50/5.62;
--files 2.59/2.16 vs 3.58/3.17. r2: low 10.06/8.60 vs
13.66/10.39; high 35.94/31.52 vs 37.07/30.48 (min bg ahead);
-c 12.51/10.02 vs 14.19/12.27; -i 43.31/38.46 vs 45.16/37.17
(min bg ahead); sci-r 6.50/5.23 vs 9.16/6.61; 5000-r
10.70/8.75 vs 13.11/10.62; -l 5.41/4.94 vs 7.19/5.73;
--files 3.15/2.30 vs 4.14/3.65. No regression (is_dir once
per command-line path). Low-load final still pending 25024.
