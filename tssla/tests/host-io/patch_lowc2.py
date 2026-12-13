#!/usr/bin/env python3
# low/-c remaining wall: count_buf inline verify for
# plen>=8 (u64 head+tail loads replace memcmp FFI call
# per candidate), SAGREP_THREADS env cap 8->16 for
# thread sweep (default sysconf cap unchanged).
import sys
from pathlib import Path

def patch(s):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, (s.count(old), old[:70])
        s = s.replace(old, new)
    # env thread cap 16 (sweep enabler)
    rep("""    vbig = sgt v, 8
    br vbig -> L_V8, L_VRET
L_V8:
    !vbig
    !v
    return 8""",
        """    vbig = sgt v, 16
    br vbig -> L_V8, L_VRET
L_V8:
    !vbig
    !v
    return 16""")
    # count_buf: precompute pat head/tail u64 at rare entry
    rep("""    bb32 = zext bb as i32
    !bb
    cand_slot = stack_alloc 8""",
        """    bb32 = zext bb as i32
    !bb
    patlo_slot = stack_alloc 8
    store patlo_slot+0, 0 as u64
    pathi_slot = stack_alloc 8
    store pathi_slot+0, 0 as u64
    plen8 = uge plen, 8
    br plen8 -> L_PATLOAD, L_PATSKIP
L_PATSKIP:
    !plen8
    jmp L_PATDONE
L_PATLOAD:
    !plen8
    plo = load patbody+0 as u64
    store patlo_slot+0, plo as u64
    !plo
    phoff = sub plen, 8
    php = ptr_add patbody, phoff
    !phoff
    phi = load php+0 as u64
    !php
    store pathi_slot+0, phi as u64
    !phi
    jmp L_PATDONE
L_PATDONE:
    cand_slot = stack_alloc 8""")
    # inline verify
    rep("""L_RVERIFY:
    !fits
    vp = ptr_add data, cstart
    cmp = call @memcmp(&vp, &patbody, plen)
    !vp
    eq0 = eq cmp, 0
    !cmp
    br eq0 -> L_RHIT, L_RADV
L_RHIT:
    !eq0
    !candpos""",
        """L_RVERIFY:
    !fits
    vp8 = uge plen, 8
    br vp8 -> L_RVINLINE, L_RVMEM
L_RVMEM:
    !vp8
    vp = ptr_add data, cstart
    cmp = call @memcmp(&vp, &patbody, plen)
    !vp
    eq0 = eq cmp, 0
    !cmp
    br eq0 -> L_RHITM, L_RADVM
L_RHITM:
    !eq0
    jmp L_RHIT
L_RADVM:
    !eq0
    jmp L_RADV
L_RVINLINE:
    !vp8
    vpp = ptr_add data, cstart
    vlo = load vpp+0 as u64
    !vpp
    plo2 = load patlo_slot+0 as u64
    loeq = eq vlo, plo2
    !vlo
    !plo2
    br loeq -> L_RVHI, L_RADV2
L_RADV2:
    !loeq
    jmp L_RADV
L_RVHI:
    !loeq
    vhoff = sub plen, 8
    vhp0 = add cstart, vhoff
    !vhoff
    vhp = ptr_add data, vhp0
    !vhp0
    vhi = load vhp+0 as u64
    !vhp
    phi2 = load pathi_slot+0 as u64
    hieq = eq vhi, phi2
    !vhi
    !phi2
    br hieq -> L_RHIT2, L_RADV3
L_RADV3:
    !hieq
    jmp L_RADV
L_RHIT2:
    !hieq
    jmp L_RHIT
L_RHIT:
    !candpos""")
    rep("""L_RADV:
    !eq0
    cand = load cand_slot+0 as u64
    ncand = add cand, 1
    !cand
    store cand_slot+0, ncand as u64
    npos2 = add cstart, 1""",
        """L_RADV:
    cand = load cand_slot+0 as u64
    ncand = add cand, 1
    !cand
    store cand_slot+0, ncand as u64
    npos2 = add cstart, 1""")
    return s

if __name__ == "__main__":
    for name in ("translate.mjs", "host_prelude.sa"):
        p = Path(__file__).resolve().parent / name
        p.write_text(patch(p.read_text()))
        print("patched", name)
