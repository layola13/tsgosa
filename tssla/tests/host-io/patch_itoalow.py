#!/usr/bin/env python3
# sagrep -n itoa slot + low residual (muse DM 57448): variants on c53e52e.
# v1 fast itoa: __ts_host_out_num 2-digit table (divisions halved).
# v2 = v1 + fused -n emit: __ts_host_emit_hit_n single reserve, line-number
#    digits written directly into obuf slot; old (non-dyn) state keeps the
#    old call sequence. buf_core -n emit block becomes one call.
# v3 = v2 + futex trim: completion signal only when flusher waiting
#    (pread shared+296), window broadcast only when waiters exist
#    (pread shared+304, nwin shared+296). All flag access under mutex128.
# v4 = v3 + SWAR newline count in -n phase0 (was memchr per line) +
#    segbuf need page-rounded (64K -> 4K) in pread worker.
# Regenerates translate-<variant>.mjs from translate-base.mjs (main c53e52e).
import sys

variant = sys.argv[1]
assert variant in ("v1", "v2", "v3", "v4"), variant
src = open('translate-base.mjs').read()

def rep(old, new, n=1):
    global src
    c = src.count(old)
    assert c == n, (c, old[:80])
    src = src.replace(old, new)

def span(start_marker, end_marker, new_block, after=None):
    global src
    base = src.index(after) if after else 0
    i = src.index(start_marker, base)
    j = src.index(end_marker, i) + len(end_marker)
    src = src[:i] + new_block + src[j:]

DIGITS2 = "".join(f"{i:02d}" for i in range(100))

# ---------------- v1 fast itoa ----------------
rep('@const TSC_NL = utf8:"\\\\n"',
    '@const TSC_NL = utf8:"\\\\n"\n@const TSC_DIGITS2 = utf8:"' + DIGITS2 + '"')

OUT_NUM_NEW = """@__ts_host_out_num(state: ptr, v: u64) -> void:
L_ENTRY:
    tmp = stack_alloc 32
    pos_slot = stack_alloc 8
    store pos_slot+0, 32 as u64
    val_slot = stack_alloc 8
    store val_slot+0, v as u64
    !v
    jmp L_NCHK
L_NCHK:
    val = load val_slot+0 as u64
    big = uge val, 100
    br big -> L_NPAIR, L_NLAST
L_NPAIR:
    !big
    q = udiv val, 100
    r100 = mul q, 100
    r = sub val, r100
    !r100
    store val_slot+0, q as u64
    !q
    pos = load pos_slot+0 as u64
    np = sub pos, 2
    !pos
    store pos_slot+0, np as u64
    dp = ptr_add tmp, np
    !np
    r2 = mul r, 2
    !r
    tbl = &TSC_DIGITS2
    sp = ptr_add tbl, r2
    !r2
    b0 = load sp+0 as u8
    b1 = load sp+1 as u8
    !sp
    !tbl
    store dp+0, b0 as u8
    !b0
    store dp+1, b1 as u8
    !b1
    !dp
    !val
    jmp L_NCHK
L_NLAST:
    !big
    two = uge val, 10
    br two -> L_NTWO, L_NONE
L_NTWO:
    !two
    pos2 = load pos_slot+0 as u64
    np2 = sub pos2, 2
    !pos2
    store pos_slot+0, np2 as u64
    dp2 = ptr_add tmp, np2
    !np2
    r22 = mul val, 2
    tbl2 = &TSC_DIGITS2
    sp2 = ptr_add tbl2, r22
    !r22
    c0 = load sp2+0 as u8
    c1 = load sp2+1 as u8
    !sp2
    !tbl2
    store dp2+0, c0 as u8
    !c0
    store dp2+1, c1 as u8
    !c1
    !dp2
    !val
    jmp L_NDONE
L_NONE:
    !two
    pos3 = load pos_slot+0 as u64
    np3 = sub pos3, 1
    !pos3
    store pos_slot+0, np3 as u64
    dp3 = ptr_add tmp, np3
    !np3
    dch = add val, 48
    !val
    d8 = trunc dch as u8
    !dch
    store dp3+0, d8 as u8
    !d8
    !dp3
    jmp L_NDONE
L_NDONE:
    fpos = load pos_slot+0 as u64
    srcp = ptr_add tmp, fpos
    flen = sub 32, fpos
    !fpos
    call @__ts_host_out(state, srcp, flen)
    !srcp
    !flen
    !state
    return"""

span("@__ts_host_out_num(state: ptr, v: u64) -> void:",
     "    !state\n    return",
     OUT_NUM_NEW)

if variant == "v1":
    open(f'translate-{variant}.mjs', 'w').write(src)
    print("wrote", variant, len(src))
    sys.exit(0)

# ---------------- v2 fused -n emit ----------------
EMIT_N_FN = """
@__ts_host_emit_hit_n(state: ptr, pref: ptr, preflen: u64, prefcolon: i64, lno: u64, line: ptr, linelen: u64, neednl: i64) -> void:
L_ENTRY:
    dyn = load state+32 as u64
    isdyn = ne dyn, 0
    !dyn
    br isdyn -> L_DYN, L_OLD
L_OLD:
    !isdyn
    haspref = ugt preflen, 0
    br haspref -> L_OPREF, L_ONOPREF
L_OPREF:
    !haspref
    call @__ts_host_out(state, pref, preflen)
    jmp L_OPC
L_ONOPREF:
    !haspref
    jmp L_OPC
L_OPC:
    pc = ne prefcolon, 0
    br pc -> L_OCOL, L_ONOCOL
L_OCOL:
    !pc
    call @__ts_host_out(state, &TSC_COLON, 1)
    jmp L_ONUM
L_ONOCOL:
    !pc
    jmp L_ONUM
L_ONUM:
    call @__ts_host_out_num(state, lno)
    call @__ts_host_out(state, &TSC_COLON, 1)
    call @__ts_host_out(state, line, linelen)
    nn = ne neednl, 0
    br nn -> L_ONL, L_ODONE
L_ONL:
    !nn
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_RET
L_ODONE:
    !nn
    jmp L_RET
L_DYN:
    !isdyn
    ndig_slot = stack_alloc 8
    store ndig_slot+0, 1 as u64
    t10 = uge lno, 10
    br t10 -> L_D2, L_DDONE_t10
L_D2:
    !t10
    store ndig_slot+0, 2 as u64
    t100 = uge lno, 100
    br t100 -> L_D3, L_DDONE_t100
L_D3:
    !t100
    store ndig_slot+0, 3 as u64
    t1k = uge lno, 1000
    br t1k -> L_D4, L_DDONE_t1k
L_D4:
    !t1k
    store ndig_slot+0, 4 as u64
    t10k = uge lno, 10000
    br t10k -> L_D5, L_DDONE_t10k
L_D5:
    !t10k
    store ndig_slot+0, 5 as u64
    t100k = uge lno, 100000
    br t100k -> L_D6, L_DDONE_t100k
L_D6:
    !t100k
    store ndig_slot+0, 6 as u64
    t1m = uge lno, 1000000
    br t1m -> L_D7, L_DDONE_t1m
L_D7:
    !t1m
    store ndig_slot+0, 7 as u64
    t10m = uge lno, 10000000
    br t10m -> L_D8, L_DDONE_t10m
L_D8:
    !t10m
    store ndig_slot+0, 8 as u64
    t100m = uge lno, 100000000
    br t100m -> L_D9, L_DDONE_t100m
L_D9:
    !t100m
    store ndig_slot+0, 9 as u64
    t1g = uge lno, 1000000000
    br t1g -> L_D10, L_DDONE_t1g
L_D10:
    !t1g
    store ndig_slot+0, 10 as u64
    t10g = uge lno, 10000000000
    br t10g -> L_D11, L_DDONE_t10g
L_D11:
    !t10g
    store ndig_slot+0, 11 as u64
    t100g = uge lno, 100000000000
    br t100g -> L_D12, L_DDONE_t100g
L_D12:
    !t100g
    store ndig_slot+0, 12 as u64
    t1t = uge lno, 1000000000000
    br t1t -> L_D13, L_DDONE_t1t
L_D13:
    !t1t
    store ndig_slot+0, 13 as u64
    t10t = uge lno, 10000000000000
    br t10t -> L_D14, L_DDONE_t10t
L_D14:
    !t10t
    store ndig_slot+0, 14 as u64
    t100t = uge lno, 100000000000000
    br t100t -> L_D15, L_DDONE_t100t
L_D15:
    !t100t
    store ndig_slot+0, 15 as u64
    t1p = uge lno, 1000000000000000
    br t1p -> L_D16, L_DDONE_t1p
L_D16:
    !t1p
    store ndig_slot+0, 16 as u64
    t10p = uge lno, 10000000000000000
    br t10p -> L_D17, L_DDONE_t10p
L_D17:
    !t10p
    store ndig_slot+0, 17 as u64
    t100p = uge lno, 100000000000000000
    br t100p -> L_D18, L_DDONE_t100p
L_D18:
    !t100p
    store ndig_slot+0, 18 as u64
    t1e = uge lno, 1000000000000000000
    br t1e -> L_D19, L_DDONE_t1e
L_D19:
    !t1e
    store ndig_slot+0, 19 as u64
    t10e = uge lno, 10000000000000000000
    br t10e -> L_D20, L_DDONE_t10e
L_D20:
    !t10e
    store ndig_slot+0, 20 as u64
    jmp L_DDONE
L_DDONE_t10:
    !t10
    jmp L_DDONE
L_DDONE_t100:
    !t100
    jmp L_DDONE
L_DDONE_t1k:
    !t1k
    jmp L_DDONE
L_DDONE_t10k:
    !t10k
    jmp L_DDONE
L_DDONE_t100k:
    !t100k
    jmp L_DDONE
L_DDONE_t1m:
    !t1m
    jmp L_DDONE
L_DDONE_t10m:
    !t10m
    jmp L_DDONE
L_DDONE_t100m:
    !t100m
    jmp L_DDONE
L_DDONE_t1g:
    !t1g
    jmp L_DDONE
L_DDONE_t10g:
    !t10g
    jmp L_DDONE
L_DDONE_t100g:
    !t100g
    jmp L_DDONE
L_DDONE_t1t:
    !t1t
    jmp L_DDONE
L_DDONE_t10t:
    !t10t
    jmp L_DDONE
L_DDONE_t100t:
    !t100t
    jmp L_DDONE
L_DDONE_t1p:
    !t1p
    jmp L_DDONE
L_DDONE_t10p:
    !t10p
    jmp L_DDONE
L_DDONE_t100p:
    !t100p
    jmp L_DDONE
L_DDONE_t1e:
    !t1e
    jmp L_DDONE
L_DDONE_t10e:
    !t10e
    jmp L_DDONE
L_DDONE:
    ndig = load ndig_slot+0 as u64
    total_slot = stack_alloc 8
    tt0 = add preflen, linelen
    tt1 = add tt0, ndig
    !tt0
    tt2 = add tt1, 1
    !tt1
    store total_slot+0, tt2 as u64
    !tt2
    pc2 = ne prefcolon, 0
    br pc2 -> L_PC1, L_PC0
L_PC1:
    !pc2
    ta = load total_slot+0 as u64
    tb = add ta, 1
    !ta
    store total_slot+0, tb as u64
    !tb
    jmp L_NNCHK
L_PC0:
    !pc2
    jmp L_NNCHK
L_NNCHK:
    nn2 = ne neednl, 0
    br nn2 -> L_NN1, L_NN0
L_NN1:
    !nn2
    tc = load total_slot+0 as u64
    td = add tc, 1
    !tc
    store total_slot+0, td as u64
    !td
    jmp L_RESERVE
L_NN0:
    !nn2
    jmp L_RESERVE
L_RESERVE:
    curlen = load state+8 as u64
    total = load total_slot+0 as u64
    need = add curlen, total
    cap = load state+16 as u64
    fits = ule need, cap
    br fits -> L_APP0, L_GROW
L_GROW:
    !fits
    ncap = mul cap, 2
    !cap
    enough = uge ncap, need
    br enough -> L_G1, L_G2
L_G2:
    !enough
    !ncap
    ncap2 = add need, 0
    jmp L_GGO
L_G1:
    !enough
    ncap2 = add ncap, 0
    !ncap
    jmp L_GGO
L_GGO:
    nbuf = call @malloc(ncap2)
    store state+16, ncap2 as u64
    !ncap2
    obuf = load state+0 as ptr
    cp0 = call @memcpy(&nbuf, &obuf, curlen)
    !cp0
    !obuf
    store state+0, nbuf as ptr
    !nbuf
    jmp L_APP
L_APP0:
    !fits
    !cap
    jmp L_APP
L_APP:
    buf = load state+0 as ptr
    pos_slot = stack_alloc 8
    store pos_slot+0, curlen as u64
    haspref2 = ugt preflen, 0
    br haspref2 -> L_CPREF, L_CNOPREF
L_CPREF:
    !haspref2
    pos1 = load pos_slot+0 as u64
    dst1 = ptr_add buf, pos1
    cp1 = call @memcpy(&dst1, &pref, preflen)
    !cp1
    !dst1
    npos1 = add pos1, preflen
    store pos_slot+0, npos1 as u64
    !npos1
    !pos1
    jmp L_CPC
L_CNOPREF:
    !haspref2
    jmp L_CPC
L_CPC:
    pc3 = ne prefcolon, 0
    br pc3 -> L_CCOL, L_CNOCOL
L_CCOL:
    !pc3
    pos2 = load pos_slot+0 as u64
    dst2 = ptr_add buf, pos2
    c8 = trunc 58 as u8
    store dst2+0, c8 as u8
    !c8
    !dst2
    npos2 = add pos2, 1
    store pos_slot+0, npos2 as u64
    !npos2
    !pos2
    jmp L_CNUM
L_CNOCOL:
    !pc3
    jmp L_CNUM
L_CNUM:
    posn = load pos_slot+0 as u64
    slotend = add posn, ndig
    store pos_slot+0, slotend as u64
    val_slot = stack_alloc 8
    store val_slot+0, lno as u64
    wpos_slot = stack_alloc 8
    store wpos_slot+0, slotend as u64
    !slotend
    !posn
    jmp L_WCHK
L_WCHK:
    val = load val_slot+0 as u64
    big = uge val, 100
    br big -> L_WPAIR, L_WLAST
L_WPAIR:
    !big
    q = udiv val, 100
    r100 = mul q, 100
    r = sub val, r100
    !r100
    store val_slot+0, q as u64
    !q
    wpos = load wpos_slot+0 as u64
    nwpos = sub wpos, 2
    !wpos
    store wpos_slot+0, nwpos as u64
    dp = ptr_add buf, nwpos
    !nwpos
    r2 = mul r, 2
    !r
    tbl = &TSC_DIGITS2
    sp = ptr_add tbl, r2
    !r2
    b0 = load sp+0 as u8
    b1 = load sp+1 as u8
    !sp
    !tbl
    store dp+0, b0 as u8
    !b0
    store dp+1, b1 as u8
    !b1
    !dp
    !val
    jmp L_WCHK
L_WLAST:
    !big
    two = uge val, 10
    br two -> L_WTWO, L_WONE
L_WTWO:
    !two
    wpos2 = load wpos_slot+0 as u64
    nwpos2 = sub wpos2, 2
    !wpos2
    store wpos_slot+0, nwpos2 as u64
    dp2 = ptr_add buf, nwpos2
    !nwpos2
    r22 = mul val, 2
    tbl2 = &TSC_DIGITS2
    sp2 = ptr_add tbl2, r22
    !r22
    c0 = load sp2+0 as u8
    c1 = load sp2+1 as u8
    !sp2
    !tbl2
    store dp2+0, c0 as u8
    !c0
    store dp2+1, c1 as u8
    !c1
    !dp2
    !val
    jmp L_CCOL2
L_WONE:
    !two
    wpos3 = load wpos_slot+0 as u64
    nwpos3 = sub wpos3, 1
    !wpos3
    store wpos_slot+0, nwpos3 as u64
    dp3 = ptr_add buf, nwpos3
    !nwpos3
    dch = add val, 48
    !val
    d8 = trunc dch as u8
    !dch
    store dp3+0, d8 as u8
    !d8
    !dp3
    jmp L_CCOL2
L_CCOL2:
    !ndig
    posc = load pos_slot+0 as u64
    dstc = ptr_add buf, posc
    cc8 = trunc 58 as u8
    store dstc+0, cc8 as u8
    !cc8
    !dstc
    nposc = add posc, 1
    store pos_slot+0, nposc as u64
    !nposc
    !posc
    pos3 = load pos_slot+0 as u64
    dst3 = ptr_add buf, pos3
    cp3 = call @memcpy(&dst3, &line, linelen)
    !cp3
    !dst3
    npos3 = add pos3, linelen
    store pos_slot+0, npos3 as u64
    !npos3
    !pos3
    nn3 = ne neednl, 0
    br nn3 -> L_CNL, L_CNONL
L_CNL:
    !nn3
    pos4 = load pos_slot+0 as u64
    dst4 = ptr_add buf, pos4
    n8 = trunc 10 as u8
    store dst4+0, n8 as u8
    !n8
    !dst4
    npos4 = add pos4, 1
    store pos_slot+0, npos4 as u64
    !npos4
    !pos4
    jmp L_FIN
L_CNONL:
    !nn3
    jmp L_FIN
L_FIN:
    posf = load pos_slot+0 as u64
    store state+8, posf as u64
    !posf
    !buf
    !curlen
    !total
    !need
    jmp L_RET
L_RET:
    !state
    !pref
    !preflen
    !prefcolon
    !lno
    !line
    !linelen
    !neednl
    return
"""

rep("\n@__ts_host_bin_notice(state: ptr, pathbody: ptr, pathlen: u64) -> void:",
    EMIT_N_FN + "\n@__ts_host_bin_notice(state: ptr, pathbody: ptr, pathlen: u64) -> void:")

EMIT_CALL = """L_EMITNOLD:
    lno = load lno_slot+0 as u64
    lend = add lstart, llen
    hasnl3 = ult lend, dlen
    !lend
    br hasnl3 -> L_EMITNMERGED, L_EMITNNONL
L_EMITNMERGED:
    !hasnl3
    llen1 = add llen, 1
    call @__ts_host_emit_hit_n(state, prefbody, preflen, prefcolon, lno, startp, llen1, 0)
    !llen1
    jmp L_EMITNDONE
L_EMITNNONL:
    !hasnl3
    call @__ts_host_emit_hit_n(state, prefbody, preflen, prefcolon, lno, startp, llen, 1)
    jmp L_EMITNDONE
L_EMITNDONE:
    !lno
    !isn2
    jmp L_ADV2"""

span("L_EMITNOLD:",
     "    call @__ts_host_out(state, &TSC_NL, 1)\n    jmp L_ADV2",
     EMIT_CALL)

if variant == "v2":
    open(f'translate-{variant}.mjs', 'w').write(src)
    print("wrote", variant, len(src))
    sys.exit(0)

# ---------------- v3 futex trim ----------------
# pread path: flusher waiting flag shared+296, window waiters shared+304.
# worker completion: signal only if flusher waiting (under mutex128).
rep("""    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_signal(&cond2)
    !cb
    !cond2""",
"""    fwait = load shared+296 as u64
    fwaitv = ne fwait, 0
    !fwait
    br fwaitv -> L_SIGGO, L_SIGNO
L_SIGGO:
    !fwaitv
    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_signal(&cond2)
    !cb
    !cond2
    jmp L_SIGDONE
L_SIGNO:
    !fwaitv
    jmp L_SIGDONE
L_SIGDONE:""")

# flusher cond wait (stream): set/clear waiting flag around cond_wait.
rep("""L_CONDWAIT3:
    !claimed
    cond = ptr_add shared, 176
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond""",
"""L_CONDWAIT3:
    !claimed
    store shared+296, 1 as u64
    cond = ptr_add shared, 176
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    store shared+296, 0 as u64""")

# drain cond wait: same flag.
rep("""    cond5 = ptr_add shared, 176
    cw5 = call @pthread_cond_wait(&cond5, &mutex5)
    !cw5
    !cond5""",
"""    store shared+296, 1 as u64
    cond5 = ptr_add shared, 176
    cw5 = call @pthread_cond_wait(&cond5, &mutex5)
    !cw5
    !cond5
    store shared+296, 0 as u64""")

# window waiters count in pread worker wait.
rep("""L_CWAITCOND:
    !winfullw
    cond = ptr_add shared, 240
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    jmp L_CWAITCHK""",
"""L_CWAITCOND:
    !winfullw
    wcnt = load shared+304 as u64
    nwcnt = add wcnt, 1
    !wcnt
    store shared+304, nwcnt as u64
    !nwcnt
    cond = ptr_add shared, 240
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    wcnt2 = load shared+304 as u64
    nwcnt2 = sub wcnt2, 1
    !wcnt2
    store shared+304, nwcnt2 as u64
    !nwcnt2
    jmp L_CWAITCHK""")

# broadcast cond_win only if waiters: flush advance / raise window / binpath.
for condn, cbn in (("cond3", "cb3"), ("cond6", "cb6"), ("cond4", "cb4")):
    rep(f"""    {condn} = ptr_add shared, 240
    {cbn} = call @pthread_cond_broadcast(&{condn})
    !{cbn}
    !{condn}""",
f"""    wcnt_{condn} = load shared+304 as u64
    whas_{condn} = ne wcnt_{condn}, 0
    !wcnt_{condn}
    br whas_{condn} -> L_BC_{condn}, L_BCNO_{condn}
L_BC_{condn}:
    !whas_{condn}
    {condn} = ptr_add shared, 240
    {cbn} = call @pthread_cond_broadcast(&{condn})
    !{cbn}
    !{condn}
    jmp L_BCDONE_{condn}
L_BCNO_{condn}:
    !whas_{condn}
    jmp L_BCDONE_{condn}
L_BCDONE_{condn}:""")

# nwin path: window waiters shared+296 (buf_par layout), broadcast if waiters.
rep("""L_WAIT:
    !inwin
    !idx
    !ns
    cond = ptr_add shared, 208
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond""",
"""L_WAIT:
    !inwin
    !idx
    !ns
    wcnt = load shared+296 as u64
    nwcnt = add wcnt, 1
    !wcnt
    store shared+296, nwcnt as u64
    !nwcnt
    cond = ptr_add shared, 208
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    wcnt2 = load shared+296 as u64
    nwcnt2 = sub wcnt2, 1
    !wcnt2
    store shared+296, nwcnt2 as u64
    !nwcnt2""")

rep("""    cond2 = ptr_add shared, 208
    cb = call @pthread_cond_broadcast(&cond2)
    !cb
    !cond2""",
"""    wcnt3 = load shared+296 as u64
    whas3 = ne wcnt3, 0
    !wcnt3
    br whas3 -> L_NBC, L_NBCNO
L_NBC:
    !whas3
    cond2 = ptr_add shared, 208
    cb = call @pthread_cond_broadcast(&cond2)
    !cb
    !cond2
    jmp L_NBCDONE
L_NBCNO:
    !whas3
    jmp L_NBCDONE
L_NBCDONE:""")

if variant == "v3":
    open(f'translate-{variant}.mjs', 'w').write(src)
    print("wrote", variant, len(src))
    sys.exit(0)

# ---------------- v4 SWAR NL count + segbuf page round ----------------
# phase0 NL count: 8-byte SWAR chunks, memchr tail for <8 bytes.
NL_OLD = """    scan_slot = stack_alloc 8
    store scan_slot+0, 0 as u64
    nl_slot = stack_alloc 8
    store nl_slot+0, 0 as u64
    jmp L_NLLOOP
L_NLLOOP:
    scan = load scan_slot+0 as u64
    nmore = ult scan, seglen
    br nmore -> L_NLFIND, L_NLDONE
L_NLFIND:
    !nmore
    scanp = ptr_add seg, scan
    rem = sub seglen, scan
    nlp = call @memchr(&scanp, 10, rem)
    !rem
    !scanp
    hasnl = ne nlp, 0
    br hasnl -> L_NLINC, L_NLDONE2
L_NLINC:
    !hasnl
    nlpos = sub nlp, seg
    !nlp
    nlc = load nl_slot+0 as u64
    nnlc = add nlc, 1
    store nl_slot+0, nnlc as u64
    !nnlc
    !nlc
    nscan = add nlpos, 1
    !nlpos
    store scan_slot+0, nscan as u64
    !nscan
    !scan
    jmp L_NLLOOP
L_NLDONE2:
    !hasnl
    !nlp
    !scan
    jmp L_NLSTORE
L_NLDONE:
    !nmore
    !scan
    jmp L_NLSTORE"""
NL_NEW = """    scan_slot = stack_alloc 8
    store scan_slot+0, 0 as u64
    nl_slot = stack_alloc 8
    store nl_slot+0, 0 as u64
    jmp L_NLLOOP
L_NLLOOP:
    scan = load scan_slot+0 as u64
    scan8 = add scan, 8
    nmore = ule scan8, seglen
    !scan8
    br nmore -> L_NLSWAR, L_NLTAIL
L_NLSWAR:
    !nmore
    wp = ptr_add seg, scan
    w = load wp+0 as u64
    !wp
    x = xor w, 723401728380766730
    !w
    t1 = sub x, 72340172838076673
    nx = xor x, -1
    !x
    t2 = and t1, nx
    !t1
    !nx
    hz = and t2, -9187201950435737472
    !t2
    bits = lshr hz, 7
    !hz
    prod = mul bits, 72340172838076673
    !bits
    cnt8 = lshr prod, 56
    !prod
    nlc = load nl_slot+0 as u64
    nnlc = add nlc, cnt8
    !nlc
    !cnt8
    store nl_slot+0, nnlc as u64
    !nnlc
    nscan = add scan, 8
    store scan_slot+0, nscan as u64
    !nscan
    !scan
    jmp L_NLLOOP
L_NLTAIL:
    !nmore
    !scan
    jmp L_NLTAILCHK
L_NLTAILCHK:
    scan = load scan_slot+0 as u64
    tmore = ult scan, seglen
    br tmore -> L_NLFIND, L_NLDONE
L_NLFIND:
    !tmore
    scanp = ptr_add seg, scan
    rem = sub seglen, scan
    nlp = call @memchr(&scanp, 10, rem)
    !rem
    !scanp
    hasnl = ne nlp, 0
    br hasnl -> L_NLINC, L_NLDONE2
L_NLINC:
    !hasnl
    nlpos = sub nlp, seg
    !nlp
    nlc2 = load nl_slot+0 as u64
    nnlc2 = add nlc2, 1
    store nl_slot+0, nnlc2 as u64
    !nnlc2
    !nlc2
    nscan2 = add nlpos, 1
    !nlpos
    store scan_slot+0, nscan2 as u64
    !nscan2
    !scan
    jmp L_NLTAILCHK
L_NLDONE2:
    !hasnl
    !nlp
    !scan
    jmp L_NLSTORE
L_NLDONE:
    !tmore
    !scan
    jmp L_NLSTORE"""
rep(NL_OLD, NL_NEW)

# segbuf need: 64K round -> 4K page round (initial + extension).
rep("""    need0 = add readlen, 131071
    need1 = lshr need0, 16""",
"""    need0 = add readlen, 4095
    need1 = lshr need0, 12""")
rep("""    need = shl need1, 16""",
"""    need = shl need1, 12""")
rep("""    need20 = add extlen, 65535
    !extlen
    need21 = lshr need20, 16
    !need20
    need2 = shl need21, 16""",
"""    need20 = add extlen, 4095
    !extlen
    need21 = lshr need20, 12
    !need20
    need2 = shl need21, 12""")

open(f'translate-{variant}.mjs', 'w').write(src)
print("wrote", variant, len(src))
