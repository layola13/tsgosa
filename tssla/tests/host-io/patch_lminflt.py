#!/usr/bin/env python3
# sagrep -l minflt patch: regenerate wt/tssla/translate.mjs from
# translate-base.mjs (base = main 48706afa missminflt, sha256 9810ecea...).
# sagrep.ts untouched.
# v1 (ship candidate, JEV A): -l walk nw cap 4 -> 3 (L_CAP5L site only).
# v2 (evidence, JEV B): walk nw cap 4 -> 3 both plain/-l sites.
# v3 (evidence, JEV C): blk layout shrink obuf cap 262144 -> 65536,
#   blk malloc 589824 -> 196608, readbuf offset 327680 -> 131072.
import hashlib, sys
BOX = "/media/vdb/sunny/sagrep-lminflt"
src = open(f"{BOX}/translate-base.mjs").read()
assert hashlib.sha256(src.encode()).hexdigest().startswith("9810ecea"), "base sha mismatch"
v = sys.argv[1] if len(sys.argv) > 1 else "v1"

def lcap3(s):
    a = s.index("L_CAP5L:")
    b = s.index("L_CAP7P:")
    seg = s[a:b]
    assert seg.count("store nw_slot+0, 4 as u64") == 1, seg.count("store nw_slot+0, 4 as u64")
    seg = seg.replace("store nw_slot+0, 4 as u64", "store nw_slot+0, 3 as u64")
    return s[:a] + seg + s[b:]

def allcap3(s):
    a = s.index("L_CAP5L:")
    b = s.index("L_SETCPUGO2:")
    seg = s[a:b]
    assert seg.count("store nw_slot+0, 4 as u64") == 2, seg.count("store nw_slot+0, 4 as u64")
    seg = seg.replace("store nw_slot+0, 4 as u64", "store nw_slot+0, 3 as u64")
    return s[:a] + seg + s[b:]

def blkshrink(s):
    a = s.index("@__ts_host_par_worker(shared: ptr)")
    b = s.index("@const TSC_PAR_VT")
    seg = s[a:b]
    assert seg.count("call @malloc(589824)") == 1
    assert seg.count("store state+16, 262144 as u64") == 1
    assert seg.count("readbuf = ptr_add blk, 327680") == 1
    seg = seg.replace("call @malloc(589824)", "call @malloc(196608)")
    seg = seg.replace("store state+16, 262144 as u64", "store state+16, 65536 as u64")
    seg = seg.replace("readbuf = ptr_add blk, 327680", "readbuf = ptr_add blk, 131072")
    return s[:a] + seg + s[b:]

if v == "v1":
    out = lcap3(src)
elif v == "v2":
    out = allcap3(src)
elif v == "v3":
    out = blkshrink(src)
else:
    raise SystemExit(f"unknown variant {v}")
open(f"{BOX}/wt/tssla/translate.mjs", "w").write(out)
open(f"{BOX}/translate-{v}.mjs", "w").write(out)
print(v, hashlib.sha256(out.encode()).hexdigest())
