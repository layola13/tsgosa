#!/usr/bin/env python3
# sagrep scirresid patch: regenerate wt/tssla/translate.mjs from translate-base.mjs
# (base = main f78499cc lowresid, sha256 6e018b8b...). sagrep.ts untouched.
# v1 (ship candidate, JEV A): walk nw cap 4->6 for count band [256,512).
# v2 (evidence, JEV B): cap 4->8.
# v3 (evidence, JEV C): par_worker blk trim 589824->262144
#   (disp 64K + obuf 64K@65536 cap 65536 + readbuf 128K@131072 cap 131072);
#   readbuf cap constants in walk_rec+par_worker slices 262144->131072
#   (open flags 262144 untouched).
# v4 (evidence, JEV D): v1 + v3.
import hashlib, sys
BOX = "/media/vdb/sunny/sagrep-scirresid"
src = open(f"{BOX}/translate-base.mjs").read()
assert hashlib.sha256(src.encode()).hexdigest().startswith("6e018b8b"), "base sha mismatch"
v = sys.argv[1] if len(sys.argv) > 1 else "v1"

CAP = "    store nw_slot+0, 4 as u64\n"
assert src.count(CAP) == 2, src.count(CAP)

def cap(n):
    return src.replace(CAP, f"    store nw_slot+0, {n} as u64\n")

def blk_trim(s):
    assert s.count("blk = call @malloc(589824)") == 1
    s = s.replace("blk = call @malloc(589824)", "blk = call @malloc(262144)")
    assert s.count("store state+16, 262144 as u64") == 1
    s = s.replace("store state+16, 262144 as u64", "store state+16, 65536 as u64")
    assert s.count("readbuf = ptr_add blk, 327680") == 1
    s = s.replace("readbuf = ptr_add blk, 327680", "readbuf = ptr_add blk, 131072")
    # readbuf cap constants only inside walk_rec..par_worker slice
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

if v == "v1":
    out = cap(6)
elif v == "v2":
    out = cap(8)
elif v == "v3":
    out = blk_trim(src)
elif v == "v4":
    out = blk_trim(cap(6))
else:
    raise SystemExit(f"unknown variant {v}")
open(f"{BOX}/wt/tssla/translate.mjs", "w").write(out)
open(f"{BOX}/translate-{v}.mjs", "w").write(out)
print(v, hashlib.sha256(out.encode()).hexdigest())
