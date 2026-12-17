#!/usr/bin/env python3
# sagrep hitfaults patch: regenerate wt/tssla/translate.mjs from translate-base.mjs
# (base = main 4b624e0b scirresid, sha256 799a9bb4...). sagrep.ts untouched.
# v1 (ship candidate, JEV A): dyn-obuf maybe-flush threshold for mutex states
#   65536 -> 16384 (obuf first-touch per walk worker ~33p -> ~8p).
# v2 (evidence, JEV B): threshold 65536 -> 8192.
# v3 (evidence, JEV D): v1 + walk readbuf cap 262144 -> 131072
#   (layout unchanged; cap constants in walk_rec..par_worker slice only,
#   open flags 262144 untouched).
# v4 (evidence, JEV C): readbuf cap only.
import hashlib, sys
BOX = "/media/vdb/sunny/sagrep-hitfaults"
src = open(f"{BOX}/translate-base.mjs").read()
assert hashlib.sha256(src.encode()).hexdigest().startswith("799a9bb4"), "base sha mismatch"
v = sys.argv[1] if len(sys.argv) > 1 else "v1"

TH = "    big = ugt len, 65536\n"
assert src.count(TH) == 1, src.count(TH)

def flush_th(s, n):
    return s.replace(TH, f"    big = ugt len, {n}\n")

def readbuf128(s):
    a = s.index("@__ts_host_walk_rec(dir:")
    b = s.index("@const TSC_PAR_VT")
    seg = s[a:b]
    n1 = seg.count("readbuf, 262144)")
    n2 = seg.count("@read(fd, &readbuf, 262144)")
    n3 = seg.count("rfull = eq rn, 262144")
    assert (n1, n2, n3) == (10, 2, 2), (n1, n2, n3)  # n1 includes the 2 @read sites
    seg = seg.replace("@read(fd, &readbuf, 262144)", "@read(fd, &readbuf, 131072)")
    seg = seg.replace("readbuf, 262144)", "readbuf, 131072)")
    seg = seg.replace("rfull = eq rn, 262144", "rfull = eq rn, 131072")
    return s[:a] + seg + s[b:]

def worker_maybe_flush(s):
    # maybe_flush callers are all in grep_fd_pread_par; walk par_worker never
    # flushes until L_DONE, so dyn obuf accumulates whole-run output.
    # Insert maybe_flush at par_worker L_ADD (after each shard).
    a = s.index("@__ts_host_par_worker(shared: ptr)")
    b = s.index("@const TSC_PAR_VT")
    seg = s[a:b]
    assert seg.count("L_ADD:\n") == 1
    seg = seg.replace("L_ADD:\n",
                      "L_ADD:\n    call @__ts_host_out_maybe_flush(state)\n", 1)
    return s[:a] + seg + s[b:]

if v == "v1":
    out = flush_th(src, 16384)
elif v == "v2":
    out = flush_th(src, 8192)
elif v == "v3":
    out = readbuf128(flush_th(src, 16384))
elif v == "v4":
    out = readbuf128(src)
elif v == "v5":
    out = worker_maybe_flush(flush_th(src, 16384))
elif v == "v6":
    out = worker_maybe_flush(src)
elif v == "v7":
    out = readbuf128(worker_maybe_flush(flush_th(src, 16384)))
else:
    raise SystemExit(f"unknown variant {v}")
open(f"{BOX}/wt/tssla/translate.mjs", "w").write(out)
open(f"{BOX}/translate-{v}.mjs", "w").write(out)
print(v, hashlib.sha256(out.encode()).hexdigest())
