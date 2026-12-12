# RESULT sagrep-tsa (Sunny, 2026-12-12)
IO surface in tssla/translate.mjs: hostArgc/hostArgv (/proc/self/cmdline; sa_env_args_json drops empty args), hostIsDir/hostListDir, hostGrep (open+mmap+memmem exact / windowed memchr fold -i, buffered stdout, binary NUL msg), hostGrepStdin, hostWalk (recursive -r/--files), hostEprint/hostExit. sagrep.ts: -F -n -c -i -l -r --files, stdin/- , rc 0/1/2, empty-pattern/unsupported-option/usage errors.
Build: node tssla/translate.mjs sagrep.ts sagrep.sa && SA_STD_DIR=/media/vdb/sci env -u SA_PLUGIN_DEV sa build sagrep.sa -o sagrep-tsa
Correctness (sala demos/grep verify.py check): 21 small + 5 spec, 7 three-way byte-for-byte, sci src allocator/pub fn/error.OutOfMemory sorted diff empty, -l/--files sorted, large-file split + late NUL. ALL PASS (re-verified after stack-buffer change).
Bench verify.py bench repeats15, load before (10.20,7.21,6.07), rg 14.1.0, median ms sagrep/rg ratio:
100MB low 195.1/102.2=1.91x; high 504.6/686.3=0.74x; high/-c 295.0/307.4=0.96x; high/-i 895.9/1094.5=0.82x; sci/-r 203.3/93.7=2.17x; 5000/-r 2018.7/107.8=18.73x; sci/-l 185.2/84.1=2.20x; sci/--files 97.7/12.2=8.03x.
Weak cells: per-file overhead (dir-entries API + mmap per file) dominates -r/--files/5000; low-hit memmem+NUL scan. Next: libc readdir walk, defer NUL scan, parallel walk.
