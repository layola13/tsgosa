#!/usr/bin/env python3
# -i vs bgrep (JEV A_rare_icase 0.6): icase find dual-memchr
# on rarest pattern byte instead of first byte; verify via
# existing L_FTRY fold compare (failed candidate falls back
# to first-byte loop, hit returns to caller).
import sys
from pathlib import Path

OLD = """L_FICASE:
    !isic0
    pos_slot = stack_alloc 8
    store pos_slot+0, from as u64
    !from
    jmp L_FLOOP"""

NEW = """L_FICASE:
    !isic0
    pos_slot = stack_alloc 8
    store pos_slot+0, from as u64
    iplen = ult plen, 2
    br iplen -> L_IOLD, L_IREM
L_IOLD:
    !iplen
    !from
    jmp L_FLOOP
L_IREM:
    !iplen
    irem = sub dlen, from
    ismall = ult irem, 16384
    !irem
    br ismall -> L_IOLD2, L_IPICK
L_IOLD2:
    !ismall
    !from
    jmp L_FLOOP
L_IPICK:
    !ismall
    ihint = sge icase, 64
    br ihint -> L_IHINT, L_ISAMPLE
L_IHINT:
    !ihint
    ihintv = sub icase, 64
    ihintu = bitcast ihintv as u64
    !ihintv
    ibest0 = udiv ihintu, 64
    !ihintu
    ibest_slot = stack_alloc 8
    store ibest_slot+0, ibest0 as u64
    !ibest0
    jmp L_IGO
L_ISAMPLE:
    !ihint
    ipacked = call @__ts_host_rare_pick(data, dlen, from, pat, plen, 1)
    ipackedu = bitcast ipacked as u64
    !ipacked
    irare = uge ipackedu, 256
    br irare -> L_IGO2, L_IDENSE
L_IDENSE:
    !irare
    !ipackedu
    !from
    jmp L_FLOOP
L_IGO2:
    !irare
    ibest9 = sub ipackedu, 256
    !ipackedu
    ibest_slot = stack_alloc 8
    store ibest_slot+0, ibest9 as u64
    !ibest9
    jmp L_IGO
L_IGO:
    ibest = load ibest_slot+0 as u64
    ibp = ptr_add pat, ibest
    !ibest
    ibbraw = load ibp+0 as u8
    !ibp
    ibb = call @__ts_host_fold(ibbraw)
    !ibbraw
    ibb_slot = stack_alloc 8
    ibb64 = zext ibb as u64
    store ibb_slot+0, ibb64 as u64
    !ibb64
    ialt_slot = stack_alloc 8
    ialpha_slot = stack_alloc 8
    ialpha = uge ibb, 97
    br ialpha -> L_IALPHA, L_INONALPHA
L_IALPHA:
    !ialpha
    ialpha2 = ule ibb, 122
    br ialpha2 -> L_IALPHA2, L_INONALPHA2
L_IALPHA2:
    !ialpha2
    ialtb = sub ibb, 32
    !ibb
    ialt64 = zext ialtb as u64
    !ialtb
    store ialt_slot+0, ialt64 as u64
    !ialt64
    store ialpha_slot+0, 1 as i64
    jmp L_ILOOP
L_INONALPHA2:
    !ialpha2
    !ibb
    store ialt_slot+0, 0 as u64
    store ialpha_slot+0, 0 as i64
    jmp L_ILOOP
L_INONALPHA:
    !ialpha
    !ibb
    store ialt_slot+0, 0 as u64
    store ialpha_slot+0, 0 as i64
    jmp L_ILOOP
L_ILOOP:
    ipos = load pos_slot+0 as u64
    ibest2 = load ibest_slot+0 as u64
    istart = add ipos, ibest2
    !ipos
    !ibest2
    iwithin = ult istart, dlen
    br iwithin -> L_IFIND, L_IMISS
L_IMISS:
    !iwithin
    !istart
    !from
    !data
    !dlen
    !pat
    !plen
    !icase
    return -1
L_IFIND:
    !iwithin
    irem2 = sub dlen, istart
    istartp = ptr_add data, istart
    ibbv = load ibb_slot+0 as u64
    ibb32 = trunc ibbv as i32
    !ibbv
    ihit = call @memchr(&istartp, ibb32, irem2)
    !ibb32
    ialphav = load ialpha_slot+0 as i64
    ihasalpha = ne ialphav, 0
    !ialphav
    br ihasalpha -> L_IALT, L_IONE
L_IONE:
    !ihasalpha
    !irem2
    ihit2 = add ihit, 0
    !ihit
    jmp L_IPICKHIT
L_IALT:
    !ihasalpha
    ialtv = load ialt_slot+0 as u64
    ialt32 = trunc ialtv as i32
    !ialtv
    ihas1 = ne ihit, 0
    br ihas1 -> L_IALTLIM, L_IALTFULL
L_IALTLIM:
    !ihas1
    ilim = sub ihit, istartp
    ihit2 = call @memchr(&istartp, ialt32, ilim)
    !ilim
    !ialt32
    !irem2
    jmp L_IPICKHIT2
L_IALTFULL:
    !ihas1
    ihit2 = call @memchr(&istartp, ialt32, irem2)
    !ialt32
    !irem2
    jmp L_IPICKHIT2
L_IPICKHIT2:
    ihas2 = ne ihit2, 0
    br ihas2 -> L_IUSE2, L_IUSE1CHK
L_IUSE1CHK:
    !ihas2
    !ihit2
    ihas1b = ne ihit, 0
    br ihas1b -> L_IUSE1, L_IMISS2
L_IMISS2:
    !ihas1b
    !ihit
    !istartp
    !istart
    !from
    !data
    !dlen
    !pat
    !plen
    !icase
    return -1
L_IUSE1:
    !ihas1b
    icandpos = sub ihit, data
    !ihit
    jmp L_ICAND
L_IUSE2:
    !ihas2
    icandpos = sub ihit2, data
    !ihit2
    !ihit
    jmp L_ICAND
L_IPICKHIT:
    ihas2b = ne ihit2, 0
    br ihas2b -> L_IUSE2B, L_IMISS3
L_IMISS3:
    !ihas2b
    !ihit2
    !istartp
    !istart
    !from
    !data
    !dlen
    !pat
    !plen
    !icase
    return -1
L_IUSE2B:
    !ihas2b
    icandpos = sub ihit2, data
    !ihit2
    jmp L_ICAND
L_ICAND:
    ibest3 = load ibest_slot+0 as u64
    icand = sub icandpos, ibest3
    !icandpos
    !ibest3
    !istartp
    !istart
    store pos_slot+0, icand as u64
    !icand
    !from
    jmp L_FTRY"""

HINT_OLD = """    isic9 = and flags, 4
    br isic9 -> L_HINTDONE, L_HINTCHK9
L_HINTDONE:
    !isic9
    jmp L_SLOOP
L_HINTCHK9:
    !isic9"""
HINT_NEW = """    isic9 = and flags, 4
    br isic9 -> L_HINTIC, L_HINTCHK9
L_HINTIC:
    !isic9
    big9i = uge dlen, 16384
    br big9i -> L_HINTIC2, L_HINTDONE
L_HINTDONE:
    !big9i
    jmp L_SLOOP
L_HINTIC2:
    !big9i
    packed9i = call @__ts_host_rare_pick(data, dlen, 0, patbody, plen, 0)
    best9i = sub packed9i, 256
    !packed9i
    hint9i = mul best9i, 64
    !best9i
    hint9j = add hint9i, 64
    !hint9i
    store hint_slot+0, hint9j as i64
    !hint9j
    jmp L_SLOOP
L_HINTCHK9:
    !isic9"""

def patch(s):
    assert s.count(OLD) == 1, s.count(OLD)
    assert s.count(HINT_OLD) == 1, s.count(HINT_OLD)
    return s.replace(OLD, NEW).replace(HINT_OLD, HINT_NEW)

if __name__ == "__main__":
    for name in ("translate.mjs", "host_prelude.sa"):
        p = Path(__file__).parent / name
        s = p.read_text()
        p.write_text(patch(s))
        print("patched", name)
