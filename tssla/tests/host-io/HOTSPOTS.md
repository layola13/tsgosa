# HOTSPOTS sagrep symlink root (Sunny, 2026-12-14, muse 53474)
Divergence (lowfinal): sagrep -r on symlinked root dir -> 0 lines rc=1;
GNU grep -r/-R and bgrep -> 500 lines. verify.py only tests
'-r needle link-root/' (trailing slash), bare link-root untested.

## Semantics matrix (25027 probe, real/{a.txt,sub/b.txt,linkfile->a.txt,
linkdir->sub,linkext->../ext,broken->/nonexistent,sub/loop->..},
linkroot->real, linkfile-root.txt->real/a.txt)
- GNU -r linkroot: 2 lines rc0 (follows command-line root only).
- GNU -r real: 2 lines rc0 (internal symlink file/dir/ext/broken
  all skipped silently).
- GNU -R real/linkroot: 5 lines rc2 (follows internal file+dir+ext,
  broken error, loop warnings).
- GNU needle linkroot (no -r): rc2 Is a directory.
- bgrep needle linkroot (auto-recurse): 2 lines; --files linkroot:
  2 files; internal symlinks skipped. bgrep -R unrecognized.
- sagrep main 4451cb57: -r real = GNU -r exactly (2 lines);
  -r linkroot 0 lines rc1; needle linkroot 0 lines rc1 (GNU rc2);
  --files linkroot prints "linkroot" itself rc0 (bgrep 2 files);
  needle/-r linkfile-root.txt OK (prefix diff -r only, pre-existing).

## Root cause
sagrep.ts decides dir-vs-file via hostIsDir -> __ts_host_is_dir ->
sa_std_fs_metadata (lstat-like: symlink root reports not-dir).
Then grepFile on a directory: open ok, read fails, 0 hits rc1.
__ts_host_walk itself opendir()s the path (follows root symlink
fine); walk_rec/collect skip dt=10 internal symlinks (GNU -r).
Fix surface: HOST_PRELUDE __ts_host_is_dir only.
