#!/usr/bin/env python3
# sagrep hitminflt patch: regenerate wt/tssla/translate.mjs from
# translate-base.mjs (base = main dca29e66 hitfaults, sha256 baab7569...).
# sagrep.ts untouched.
# v1 (ship candidate, JEV A): walk readbuf cap 131072 -> 65536
#   (layout unchanged; cap constants in walk_rec..par_worker slice only).
# v2 (evidence, JEV B): v1 + dyn-obuf flush threshold 16384 -> 8192.
# v3 (evidence): walk readbuf cap 131072 -> 32768.
import hashlib, sys
BOX = "/media/vdb/sunny/sagrep-hitminflt"
src = open(f"{BOX}/translate-base.mjs").read()
assert hashlib.sha256(src.encode()).hexdigest().startswith("baab7569"), "base sha mismatch"
v = sys.argv[1] if len(sys.argv) > 1 else "v1"

def readbuf_cap(s, n):
    a = s.index("@__ts_host_walk_rec(dir:")
    b = s.index("@const TSC_PAR_VT")
    seg = s[a:b]
    n1 = seg.count("readbuf, 131072)")
    n2 = seg.count("@read(fd, &readbuf, 131072)")
    n3 = seg.count("rfull = eq rn, 131072")
    assert (n1, n2, n3) == (10, 2, 2), (n1, n2, n3)  # n1 includes the 2 @read sites
    seg = seg.replace("@read(fd, &readbuf, 131072)", f"@read(fd, &readbuf, {n})")
    seg = seg.replace("readbuf, 131072)", f"readbuf, {n})")
    seg = seg.replace("rfull = eq rn, 131072", f"rfull = eq rn, {n}")
    return s[:a] + seg + s[b:]

def flush_th(s, n):
    TH = "    big = ugt len, 16384\n"
    assert s.count(TH) == 1, s.count(TH)
    return s.replace(TH, f"    big = ugt len, {n}\n")

if v == "v1":
    out = readbuf_cap(src, 65536)
elif v == "v2":
    out = flush_th(readbuf_cap(src, 65536), 8192)
elif v == "v3":
    out = readbuf_cap(src, 32768)
else:
    raise SystemExit(f"unknown variant {v}")
open(f"{BOX}/wt/tssla/translate.mjs", "w").write(out)
open(f"{BOX}/translate-{v}.mjs", "w").write(out)
print(v, hashlib.sha256(out.encode()).hexdigest())
