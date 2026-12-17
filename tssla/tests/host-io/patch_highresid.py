#!/usr/bin/env python3
# sagrep highresid patch: regenerate wt/tssla/translate.mjs from translate-base.mjs
# (base = main 421edbd3 sci-r, sha256 09b52fec...). sagrep.ts untouched.
# v1 (ship, JEV A): cap-class copy-out (olen>=65536 -> alloc 327680) +
#   handover-swap: olen>=65536 and popped freelist cap>=327680 -> result takes
#   worker buffer, worker adopts freelist buffer; no copy-out memcpy steady state.
# v2 (evidence, JEV C): cap-class only, memcpy kept.
# v3 (evidence, JEV B): mallopt trim/mmap thresholds 64MB at pread_par entry.
import hashlib, sys
BOX = "/media/vdb/sunny/sagrep-highresid"
src = open(f"{BOX}/translate-base.mjs").read()
assert hashlib.sha256(src.encode()).hexdigest().startswith("09b52fec"), "base sha mismatch"
v = sys.argv[1] if len(sys.argv) > 1 else "v1"

ANCHOR = """    small = ule olen, 1048576
    br small -> L_COPYOUT, L_HANDOVER
L_COPYOUT:
    !small
    csz0 = add olen, 1
"""
assert src.count(ANCHOR) == 1, src.count(ANCHOR)

CAPCLASS = """    hrbig = uge olen, 65536
    br hrbig -> L_HRCAP, L_HRSZ
L_HRCAP:
    !hrbig
    hrcsz = add olen, 1
    hrcmp = ult hrcsz, 327680
    br hrcmp -> L_HRCAP2, L_HRCAP3
L_HRCAP2:
    !hrcmp
    !hrcsz
    csz0 = add 327680, 0
    jmp L_HRSZDONE
L_HRCAP3:
    !hrcmp
    csz0 = add hrcsz, 0
    !hrcsz
    jmp L_HRSZDONE
L_HRSZ:
    !hrbig
    csz0 = add olen, 1
L_HRSZDONE:
"""

SWAP = """    hrswap0 = uge olen, 65536
    br hrswap0 -> L_HRSWCHK, L_HRNOSWAP0
L_HRNOSWAP0:
    !hrswap0
    jmp L_HRNOSWAP
L_HRSWCHK:
    !hrswap0
    hrfb = load freebuf_slot+0 as ptr
    hrfbv = ne hrfb, 0
    br hrfbv -> L_HRSWCAP, L_HRSWNO
L_HRSWNO:
    !hrfbv
    !hrfb
    jmp L_HRNOSWAP
L_HRSWCAP:
    !hrfbv
    hrfcap = load freecap_slot+0 as u64
    hrfok = uge hrfcap, 327680
    br hrfok -> L_HRSWGO, L_HRSWNO2
L_HRSWNO2:
    !hrfok
    !hrfcap
    !hrfb
    jmp L_HRNOSWAP
L_HRSWGO:
    !hrfok
    hrwobuf = load wobuf_slot+0 as ptr
    store rstate+0, hrwobuf as ptr
    !hrwobuf
    hrwcap = load wcap_slot+0 as u64
    store rstate+16, hrwcap as u64
    !hrwcap
    store wobuf_slot+0, hrfb as ptr
    !hrfb
    store wcap_slot+0, hrfcap as u64
    !hrfcap
    store freebuf_slot+0, 0 as u64
    store freecap_slot+0, 0 as u64
    !olen
    jmp L_CNT
L_HRNOSWAP:
"""

if v == "v1":
    out = src.replace(ANCHOR, ANCHOR.replace("    csz0 = add olen, 1\n", SWAP + CAPCLASS))
elif v == "v2":
    out = src.replace(ANCHOR, ANCHOR.replace("    csz0 = add olen, 1\n", CAPCLASS))
elif v == "v3":
    ext = "@extern malloc(n: u64) -> ptr\n"
    assert src.count(ext) == 1
    out = src.replace(ext, ext + "@extern mallopt(param: i32, value: i32) -> i32\n")
    entry = """@__ts_host_grep_fd_pread_par(fd: i32, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> i64:
L_ENTRY:
    nw0 = call @__ts_host_threads()
"""
    assert out.count(entry) == 1
    out = out.replace(entry, entry.replace("    nw0 =",
        "    hrmo1 = call @mallopt(-1, 67108864)\n    !hrmo1\n"
        "    hrmo2 = call @mallopt(-3, 67108864)\n    !hrmo2\n    nw0 ="))
elif v in ("v4", "v5"):
    cap = "327680" if v == "v4" else "262144"
    out = src.replace(ANCHOR, ANCHOR.replace("    csz0 = add olen, 1\n", CAPCLASS.replace("327680", cap)))
    if v == "v4":
        ext = "@extern malloc(n: u64) -> ptr\n"
        assert out.count(ext) == 1
        out = out.replace(ext, ext + "@extern mallopt(param: i32, value: i32) -> i32\n")
        entry = """@__ts_host_grep_fd_pread_par(fd: i32, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> i64:
L_ENTRY:
    nw0 = call @__ts_host_threads()
"""
        assert out.count(entry) == 1
        out = out.replace(entry, entry.replace("    nw0 =",
            "    hrmo1 = call @mallopt(-1, 67108864)\n    !hrmo1\n"
            "    hrmo2 = call @mallopt(-3, 67108864)\n    !hrmo2\n    nw0 ="))
else:
    raise SystemExit(f"unknown variant {v}")
open(f"{BOX}/wt/tssla/translate.mjs", "w").write(out)
open(f"{BOX}/translate-{v}.mjs", "w").write(out)
print(v, hashlib.sha256(out.encode()).hexdigest())
