# HOTSPOTS sagrep correctness residuals (Sunny, 2026-12-15, muse DM 54431)
Baseline task-faults 98cbe762 (code = task-highi 0cbe8eff,
translate 0e6c533e) stacked on task-residual 848d3450, main
5a2fa2ab untouched. Base rebuild byte-identical, libc-only.
GNU grep 3.11 matrix measured on 25027 (gnu_matrix.py,
gnu_probe2.py).

## -R GNU semantics measured
- Follows internal file/dir/external symlinks; sibling links to
  same dir both searched (no dedup).
- Loop = ancestor chain: "grep: PATH: warning: recursive
  directory loop" stderr, rc=2 (even absent pattern). Link to
  non-ancestor (uplink above operand) descended; inside it,
  links back to chain dirs warned.
- Broken internal link: "grep: PATH: No such file or
  directory" stderr, rc=2, continue.
- -R sticky: -rR/-Rr/-R -r all follow.
- -R single file/link operand: no prefix; broken operand rc2;
  "-" stdin normal. No-operand -r/-R: search cwd, paths
  relative without ./ prefix (SA currently stdin: divergence).
- FIFO in tree: GNU opens and blocks (-r too); SA skips
  non-regular. Register, do not align (blocking).

## big-bin GNU rule measured (exact)
98304-byte buffers. Hit lines complete within buffers before
the buffer containing first NUL are printed; nothing from the
NUL buffer onward; "grep: PATH: binary file matches" stderr
if any match anywhere. Verified: NUL@100800 -> 1170 lines
(98280B); NUL@1.05M -> 11702; NUL@10.5M -> 124050;
NUL@98303 -> 0; NUL@98304/98305 -> 1170; crossing hit line
(pattern before boundary, NUL after) not printed; 250KB
single hit line + late NUL -> 0. -c counts all, -l normal,
-n numbers correct, stdin same rule. SA currently
notice-only (defer-bin suppress-all).

## Plan
-R: mode bit1 follow through collect/walk_rec/par_worker/
walk_slow; collect dt=10/dt=0-symlink fstatat-follow classify,
broken -> stderr + arena err count; skip expand in follow
mode (shards = top children, anc=[root,shard]); walk_rec anc
(dev,ino) chain param, loop warn + rc2; walk_slow stat-based
follow. ts: R sticky, no-operand -r/-R walk cwd display "".
big-bin: helper bin_prefix_emit(data,nulpos,...) re-emits
complete lines before chunk_start via core; decode sites
truncate obuf to saved + prefix emit + notice; par paths
fallback prefix re-emit (buf_par data ptr; pread_par mmap fd,
bin-only rare); serial non-dyn memchr prescan branch.
-c/-l untouched. Notice format stays SA spec.
