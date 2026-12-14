#!/usr/bin/env python3
# Residual fixes on translate.mjs (base 4deedea5, task-symlink):
# guard bin_notice with cnt>0 at the 3 defer-bin decode sites
# (grep_buf L_CWDEC, walk_rec L_RDEC, par_worker L_RDEC).
# rr/r = -1-cnt encoding; cnt=0 binary miss must stay silent
# (GNU). Other notice sites already guard cnt>0.
import hashlib, sys

SRC = sys.argv[1]
DST = sys.argv[2]
s = open(SRC).read()
orig = s

# 1. grep_buf L_CWDEC -> L_CWBINTRUNC (unique: cwcnt/cwisbin)
old1 = """L_CWDEC:
    !cwneg
    cwcnt = sub -1, r
    !r
    r = add cwcnt, 0
    !cwcnt
    jmp L_CWBINTRUNC
L_CWBINTRUNC:
    !cwisbin
    store state+8, cwsaved as u64
    !cwsaved
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET"""
new1 = """L_CWDEC:
    !cwneg
    cwcnt = sub -1, r
    !r
    r = add cwcnt, 0
    cwpos = sgt cwcnt, 0
    !cwcnt
    br cwpos -> L_CWBINTRUNC, L_CWBINSKIP
L_CWBINSKIP:
    !cwpos
    store state+8, cwsaved as u64
    !cwsaved
    jmp L_RET
L_CWBINTRUNC:
    !cwpos
    store state+8, cwsaved as u64
    !cwsaved
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET"""
# L_CWBINCHK path also jumps L_CWBINTRUNC with cwisbin live and
# r>0; it must land on a label that releases cwisbin. Keep a
# separate entry: retarget that jump to L_CWBINTRUNC2.
old1b = """    br cwisbin -> L_CWBINTRUNC, L_CWBINOK"""
new1b = """    br cwisbin -> L_CWBINTRUNC2, L_CWBINOK"""
new1 = new1.replace("""L_CWBINTRUNC:
    !cwpos""", """L_CWBINTRUNC2:
    !cwisbin
    store state+8, cwsaved as u64
    !cwsaved
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET
L_CWBINTRUNC:
    !cwpos""")
assert s.count(old1) == 1 and s.count(old1b) == 1
s = s.replace(old1, new1).replace(old1b, new1b)

# 2/3. walk_rec + par_worker L_RDEC (two identical blocks except
# notice arg disp/newlen vs sbody/slen)
for disp, dlen in [("disp", "newlen"), ("sbody", "slen")]:
    old = f"""L_RDEC:
    !rrneg
    !rlen
    rcnt = sub -1, rr
    !rr
    sub = add rcnt, 0
    !rcnt
    jmp L_RBINTRUNC2
L_RBINTRUNC:
    !risbin
    jmp L_RBINTRUNC2
L_RBINTRUNC2:
    store state+8, rsaved as u64
    !rsaved
    call @__ts_host_bin_notice(state, {disp}, {dlen})
    jmp L_GREPDONE"""
    new = f"""L_RDEC:
    !rrneg
    !rlen
    rcnt = sub -1, rr
    !rr
    sub = add rcnt, 0
    rpos = sgt rcnt, 0
    !rcnt
    br rpos -> L_RBINTRUNC3, L_RBINSKIP
L_RBINSKIP:
    !rpos
    store state+8, rsaved as u64
    !rsaved
    jmp L_GREPDONE
L_RBINTRUNC3:
    !rpos
    store state+8, rsaved as u64
    !rsaved
    call @__ts_host_bin_notice(state, {disp}, {dlen})
    jmp L_GREPDONE
L_RBINTRUNC:
    !risbin
    jmp L_RBINTRUNC2
L_RBINTRUNC2:
    store state+8, rsaved as u64
    !rsaved
    call @__ts_host_bin_notice(state, {disp}, {dlen})
    jmp L_GREPDONE"""
    assert s.count(old) == 1, disp
    s = s.replace(old, new)

assert s != orig
open(DST, "w").write(s)
print("base sha", hashlib.sha256(orig.encode()).hexdigest())
print("new  sha", hashlib.sha256(s.encode()).hexdigest())
