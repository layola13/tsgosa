#!/usr/bin/env python3
# sagrep lowresid patch: regenerate wt/tssla/translate.mjs from translate-base.mjs
# (base = main e978a0ba highresid, sha256 6d54819e...). sagrep.ts untouched.
# v1 (ship, JEV A): pread_par nw cap 8->6 (plain/-i/-c large-file path only;
#   walk and -n buf_par caps untouched).
# v2 (evidence, JEV B): cap 8->7.
# v3 (evidence, JEV D): cap6 + window 24->48.
import hashlib, sys
BOX = "/media/vdb/sunny/sagrep-lowresid"
src = open(f"{BOX}/translate-base.mjs").read()
assert hashlib.sha256(src.encode()).hexdigest().startswith("6d54819e"), "base sha mismatch"
v = sys.argv[1] if len(sys.argv) > 1 else "v1"

ANCHOR = """    over8 = ugt nw0u, 8
    br over8 -> L_NW8, L_NWKEEP
L_NW8:
    !over8
    !nw0u
    nw = add 8, 0
"""
assert src.count(ANCHOR) == 1, src.count(ANCHOR)

def cap(n):
    return ANCHOR.replace("ugt nw0u, 8", f"ugt nw0u, {n}").replace("nw = add 8, 0", f"nw = add {n}, 0")

if v == "v1":
    out = src.replace(ANCHOR, cap(6))
elif v == "v2":
    out = src.replace(ANCHOR, cap(7))
elif v == "v3":
    out = src.replace(ANCHOR, cap(6))
    win = "    store shared+232, 24 as u64\n"
    assert out.count(win) == 3, out.count(win)
    out = out.replace(win, "    store shared+232, 48 as u64\n")
else:
    raise SystemExit(f"unknown variant {v}")
open(f"{BOX}/wt/tssla/translate.mjs", "w").write(out)
open(f"{BOX}/translate-{v}.mjs", "w").write(out)
print(v, hashlib.sha256(out.encode()).hexdigest())
