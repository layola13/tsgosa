#!/usr/bin/env python3
# low/-c: count_buf always rare (density guard fallback),
# worker obuf via malloc (SA alloc zeroes), fused NUL
# span check in grep_buf_core for parallel plain emit
# (bit16 internal, bin encoded as negative cnt return),
# worker post-hoc NUL pass removed.
import sys
from pathlib import Path

def patch(s):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, (s.count(old), old[:70])
        s = s.replace(old, new)
    rep("@extern sysconf(name: i32) -> i64",
        "@extern sysconf(name: i32) -> i64\n@extern malloc(n: u64) -> ptr")
    rep("""    big = uge dlen, 65536
    br big -> L_SAMPLE, L_NOSAMPLE
L_SAMPLE:
    !big
    packed = call @__ts_host_rare_pick(data, dlen, 0, patbody, plen, 1)""",
        """    big = uge dlen, 65536
    br big -> L_SAMPLE, L_NOSAMPLE
L_SAMPLE:
    !big
    packed = call @__ts_host_rare_pick(data, dlen, 0, patbody, plen, 0)""")
    rep("    obuf = alloc capv", "    obuf = call @malloc(capv)")
    rep("""L_NOTFOUND:
    !found
    !hit
    !pos
    jmp L_DONE""",
        """L_NOTFOUND:
    !found
    !hit
    f16 = and flags, 16
    br f16 -> L_NULSPAN, L_NOTFOUND2
L_NOTFOUND2:
    !f16
    !pos
    jmp L_DONE
L_NULSPAN:
    !f16
    binv9 = load bin_slot+0 as i64
    br binv9 -> L_NOTFOUND2B, L_NULGO
L_NOTFOUND2B:
    !binv9
    !pos
    jmp L_DONE
L_NULGO:
    !binv9
    sp9 = ptr_add data, pos
    slen9 = sub dlen, pos
    nulp9 = call @memchr(&sp9, 0, slen9)
    !slen9
    !sp9
    has9 = ne nulp9, 0
    !nulp9
    br has9 -> L_NULSET, L_NULDONE
L_NULSET:
    !has9
    store bin_slot+0, 1 as i64
    !pos
    jmp L_DONE
L_NULDONE:
    !has9
    !pos
    jmp L_DONE""")
    rep("""L_ADV2:
    store pos_slot+0, nextpos2 as u64""",
        """L_ADV2:
    f16b = and flags, 16
    br f16b -> L_NULSPAN2, L_ADV2GO0
L_ADV2GO0:
    !f16b
    jmp L_ADV2GO
L_NULSPAN2:
    !f16b
    binv7 = load bin_slot+0 as i64
    br binv7 -> L_ADV2GO1, L_NULGO2
L_ADV2GO1:
    !binv7
    jmp L_ADV2GO
L_NULGO2:
    !binv7
    sp7 = ptr_add data, pos
    slen7 = sub nextpos2, pos
    nulp7 = call @memchr(&sp7, 0, slen7)
    !slen7
    !sp7
    has7 = ne nulp7, 0
    !nulp7
    br has7 -> L_NULSET2, L_ADV2GO2
L_NULSET2:
    !has7
    store bin_slot+0, 1 as i64
    jmp L_ADV2GO
L_ADV2GO2:
    !has7
    jmp L_ADV2GO
L_ADV2GO:
    store pos_slot+0, nextpos2 as u64""")
    rep("""L_FLUSH2:
    !data
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    !plen
    !patbody
    !lno_base
    !bin_known
    !emit_final
    return cnt3""",
        """L_FLUSH2:
    f16r = and flags, 16
    br f16r -> L_RETENC, L_RETPLAIN
L_RETPLAIN:
    !f16r
    jmp L_RETGO
L_RETENC:
    !f16r
    binv8 = load bin_slot+0 as i64
    br binv8 -> L_RETNEG, L_RETPLAIN2
L_RETPLAIN2:
    !binv8
    jmp L_RETGO
L_RETNEG:
    !binv8
    neg8 = sub -1, cnt3
    !cnt3
    !data
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    !plen
    !patbody
    !lno_base
    !bin_known
    !emit_final
    return neg8
L_RETGO:
    !data
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    !plen
    !patbody
    !lno_base
    !bin_known
    !emit_final
    return cnt3""")
    rep("""    flags2 = load shared+48 as i64
    lno_base = load lno_slot+0 as u64""",
        """    flags2raw = load shared+48 as i64
    f11w = and flags2raw, 11
    plainw = eq f11w, 0
    !f11w
    br plainw -> L_F16SET, L_F16NO
L_F16SET:
    !plainw
    flags2 = add flags2raw, 16
    !flags2raw
    jmp L_F16DONE
L_F16NO:
    !plainw
    flags2 = add flags2raw, 0
    !flags2raw
    jmp L_F16DONE
L_F16DONE:
    lno_base = load lno_slot+0 as u64""")
    rep("""    store ep+0, cnt as i64
    !cnt""",
        """    cntneg = slt cnt, 0
    br cntneg -> L_CNTDEC, L_CNTPLAIN
L_CNTDEC:
    !cntneg
    store ep+8, 1 as i64
    cnt2 = sub -1, cnt
    !cnt
    store ep+0, cnt2 as i64
    !cnt2
    jmp L_CNTDONE
L_CNTPLAIN:
    !cntneg
    store ep+0, cnt as i64
    !cnt
    jmp L_CNTDONE
L_CNTDONE:""")
    rep("""L_SPBINCHK:
    !spnonn
    spnul = call @memchr(&seg, 0, seglen)
    spisbin = ne spnul, 0
    !spnul
    br spisbin -> L_SPSETBIN, L_SPDONE2
L_SPSETBIN:
    store ep+8, 1 as i64
    !spisbin
    jmp L_SPDONE
L_SPDONE2:
    !spisbin
    jmp L_SPDONE""",
        """L_SPBINCHK:
    !spnonn
    jmp L_SPDONE""")
    return s

if __name__ == "__main__":
    for name in ("translate.mjs", "host_prelude.sa"):
        p = Path(__file__).resolve().parent / name
        p.write_text(patch(p.read_text()))
        print("patched", name)
