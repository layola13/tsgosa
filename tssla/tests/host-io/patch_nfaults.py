#!/usr/bin/env python3
# sagrep -n faults route C: buf_par dyn-claim window streaming for flags&3==1.
# Regenerates translate.mjs from translate-base.mjs (main d61795bc, fda23435).
import sys

src = open('translate-base.mjs').read()

def rep(old, new, n=1):
    global src
    c = src.count(old)
    assert c == n, (c, old[:80])
    src = src.replace(old, new)

# 0. extern pthread_cond_destroy
rep("@extern pthread_cond_broadcast(&c: ptr) -> i32\n",
    "@extern pthread_cond_broadcast(&c: ptr) -> i32\n"
    "@extern pthread_cond_destroy(&c: ptr) -> i32\n")

# 1. range_worker dispatch: flags&3==1 -> nwin worker
rep("""L_PREADNO:
    !pdon
    dflags = load shared+48 as i64
    dplain = and dflags, 15
""",
"""L_PREADNO:
    !pdon
    dflags = load shared+48 as i64
    dn3 = and dflags, 3
    dnisn = eq dn3, 1
    !dn3
    br dnisn -> L_NWINGO, L_NWINNO
L_NWINGO:
    !dnisn
    !dflags
    nwr = call @__ts_host_range_worker_nwin(shared)
    !shared
    return nwr
L_NWINNO:
    !dnisn
    dplain = and dflags, 15
""")

# 2. buf_par shared 256 -> 320 (cond+208, next_flush+256, p0claim+264, mstate+272)
rep("""L_EDONE:
    !emore
    !ei
    ebytes = mul ns, 32
    results = alloc ebytes
    ms = call @memset(&results, 0, ebytes)
    !ebytes
    !ms
    shared = alloc 256
    ms2 = call @memset(&shared, 0, 256)
""",
"""L_EDONE:
    !emore
    !ei
    ebytes = mul ns, 32
    results = alloc ebytes
    ms = call @memset(&results, 0, ebytes)
    !ebytes
    !ms
    shared = alloc 320
    ms2 = call @memset(&shared, 0, 320)
""")

# 3. store main state into shared+272
rep("""    store shared+120, 0 as u64
    cwp0 = and flags, 3
""",
"""    store shared+120, 0 as u64
    store shared+272, state as ptr
    cwp0 = and flags, 3
""")

# 4. cond init/destroy alongside barrier (flags&3==1 gate already)
rep("""L_BINIT:
    !cwp0run
    barrier = ptr_add shared, 176
    nwu32 = trunc nw as u32
    bi = call @pthread_barrier_init(&barrier, 0, nwu32)
    !bi
    !nwu32
    !barrier
    jmp L_RUN1
""",
"""L_BINIT:
    !cwp0run
    barrier = ptr_add shared, 176
    nwu32 = trunc nw as u32
    bi = call @pthread_barrier_init(&barrier, 0, nwu32)
    !bi
    !nwu32
    !barrier
    cond0 = ptr_add shared, 208
    ci0 = call @pthread_cond_init(&cond0, 0)
    !ci0
    !cond0
    jmp L_RUN1
""")
rep("""L_BDESTROY:
    !cwp1run
    barrier2 = ptr_add shared, 176
    bd = call @pthread_barrier_destroy(&barrier2)
    !bd
    !barrier2
    jmp L_BDONE2
""",
"""L_BDESTROY:
    !cwp1run
    barrier2 = ptr_add shared, 176
    bd = call @pthread_barrier_destroy(&barrier2)
    !bd
    !barrier2
    cond3 = ptr_add shared, 208
    cd3 = call @pthread_cond_destroy(&cond3)
    !cd3
    !cond3
    jmp L_BDONE2
""")

# 4b. free worker freelist after join (flags&3==1 path only; list empty else)
rep("""L_BDONE2:
    tot_slot = stack_alloc 8
""",
"""L_BDONE2:
    flhead_slot = stack_alloc 8
    flhead0 = load shared+280 as ptr
    store flhead_slot+0, flhead0 as ptr
    !flhead0
    jmp L_FLFREE
L_FLFREE:
    flcur = load flhead_slot+0 as ptr
    flmore = ne flcur, 0
    br flmore -> L_FLBODY, L_FLDONE
L_FLBODY:
    !flmore
    flnext = load flcur+0 as ptr
    store flhead_slot+0, flnext as ptr
    !flnext
    call @free(&flcur)
    !flcur
    jmp L_FLFREE
L_FLDONE:
    !flmore
    !flcur
    tot_slot = stack_alloc 8
""")

# 5. ranges nominal divisor: /ns for -n path, /nw otherwise (unchanged)
rep("""    prod = mul dlen, i
    nominal = udiv prod, nw
    !prod
""",
"""    prod = mul dlen, i
    dvf = and flags, 3
    dvisn = eq dvf, 1
    !dvf
    br dvisn -> L_RDVNS, L_RDVNW
L_RDVNS:
    !dvisn
    nominal = udiv prod, ns
    jmp L_RDVDONE
L_RDVNW:
    !dvisn
    nominal = udiv prod, nw
    jmp L_RDVDONE
L_RDVDONE:
    !prod
""")

# 6. grep_buf ns=64 for flags&3==1
rep("""    plain15 = and flags, 15
    br plain15 -> L_NSSTATIC, L_NSDYN
L_NSSTATIC:
    !plain15
    jmp L_PARGO
""",
"""    plain15 = and flags, 15
    br plain15 -> L_NSSTATIC, L_NSDYN
L_NSSTATIC:
    !plain15
    nsf3 = and flags, 3
    nsisn = eq nsf3, 1
    !nsf3
    br nsisn -> L_NS64, L_NSKEEP2
L_NS64:
    !nsisn
    store ns_slot+0, 128 as u64
    jmp L_PARGO
L_NSKEEP2:
    !nsisn
    jmp L_PARGO
""")

# 7. buf_par tail: -n already streamed out by workers; skip SPOUT
rep("""L_FDONE:
    !fmore
    !fi
    spcntf = and flags, 2
""",
"""L_FDONE:
    !fmore
    !fi
    spnf = and flags, 3
    spnisn = eq spnf, 1
    !spnf
    br spnisn -> L_SPNWIN, L_SPNORM
L_SPNWIN:
    !spnisn
    jmp L_SPFLUSH
L_SPNORM:
    !spnisn
    spcntf = and flags, 2
""")

# 8. new worker: phase0 dyn-claim NL/bin, barrier, window-8 dyn-claim emit,
#    ordered flush+free under mutex (bin known post-barrier, core suppresses
#    emit when bin, so flushed bufs are empty in bin case; bin_prefix tail
#    in buf_par unchanged).
worker = r'''
@__ts_host_range_worker_nwin(shared: ptr) -> i32:
L_ENTRY:
    wstate = alloc 56
    store wstate+40, -1 as i64
    store wstate+48, 0 as u64
    wobuf_slot = stack_alloc 8
    store wobuf_slot+0, 0 as u64
    wcap_slot = stack_alloc 8
    store wcap_slot+0, 0 as u64
    jmp L_P0CLAIM
L_P0CLAIM:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    idx = load shared+264 as u64
    ns = load shared+112 as u64
    more = ult idx, ns
    !ns
    br more -> L_P0TAKE, L_P0DONE0
L_P0DONE0:
    !more
    !idx
    ul0 = call @pthread_mutex_unlock(&mutex)
    !ul0
    !mutex
    jmp L_BARRIER
L_P0TAKE:
    !more
    nidx = add idx, 1
    store shared+264, nidx as u64
    !nidx
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    ranges = load shared+72 as ptr
    roff = mul idx, 16
    rp = ptr_add ranges, roff
    !roff
    start = load rp+0 as u64
    end = load rp+8 as u64
    !rp
    !ranges
    results = load shared+80 as ptr
    eoff = mul idx, 32
    ep = ptr_add results, eoff
    !eoff
    !results
    data = load shared+0 as ptr
    seg = ptr_add data, start
    seglen = sub end, start
    !data
    !start
    !end
    nul = call @memchr(&seg, 0, seglen)
    isbin = ne nul, 0
    !nul
    br isbin -> L_P0SETBIN, L_P0NL2
L_P0SETBIN:
    store ep+8, 1 as i64
    jmp L_P0NL2
L_P0NL2:
    !isbin
    scan_slot = stack_alloc 8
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
    jmp L_NLSTORE
L_NLSTORE:
    nlc2 = load nl_slot+0 as u64
    store ep+16, nlc2 as u64
    !nlc2
    !seg
    !seglen
    !ep
    !idx
    jmp L_P0CLAIM
L_BARRIER:
    barrier = ptr_add shared, 176
    bw = call @pthread_barrier_wait(&barrier)
    !bw
    !barrier
    jmp L_CLAIM
L_CLAIM:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    idx = load shared+120 as u64
    ns = load shared+112 as u64
    more = ult idx, ns
    br more -> L_WINCHK, L_NOMORE
L_NOMORE:
    !more
    !idx
    !ns
    ul0 = call @pthread_mutex_unlock(&mutex)
    !ul0
    !mutex
    !shared
    !wstate
    return 0
L_WINCHK:
    !more
    nf = load shared+256 as u64
    wlim = add nf, 8
    !nf
    inwin = ult idx, wlim
    !wlim
    br inwin -> L_TAKE, L_WAIT
L_WAIT:
    !inwin
    !idx
    !ns
    cond = ptr_add shared, 208
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    ulw = call @pthread_mutex_unlock(&mutex)
    !ulw
    !mutex
    jmp L_CLAIM
L_TAKE:
    !inwin
    !ns
    nidx = add idx, 1
    store shared+120, nidx as u64
    !nidx
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    ranges = load shared+72 as ptr
    roff = mul idx, 16
    rp = ptr_add ranges, roff
    !roff
    start = load rp+0 as u64
    end = load rp+8 as u64
    !rp
    !ranges
    results = load shared+80 as ptr
    eoff = mul idx, 32
    ep = ptr_add results, eoff
    !eoff
    data = load shared+0 as ptr
    seg = ptr_add data, start
    seglen = sub end, start
    !data
    !start
    !end
    bin_slot = stack_alloc 8
    store bin_slot+0, 0 as i64
    lno_slot = stack_alloc 8
    store lno_slot+0, 1 as u64
    k_slot = stack_alloc 8
    store k_slot+0, 0 as u64
    ns2 = load shared+112 as u64
    jmp L_KLOOP
L_KLOOP:
    k = load k_slot+0 as u64
    kmore = ult k, ns2
    br kmore -> L_KBODY, L_KDONE
L_KBODY:
    !kmore
    koff = mul k, 32
    kp = ptr_add results, koff
    !koff
    kb = load kp+8 as i64
    kbv = ne kb, 0
    !kb
    br kbv -> L_KBIN, L_KNL
L_KBIN:
    store bin_slot+0, 1 as i64
    jmp L_KNL2
L_KNL:
    jmp L_KNL2
L_KNL2:
    !kbv
    klt = ult k, idx
    br klt -> L_KADD, L_KNEXT
L_KADD:
    !klt
    knl = load kp+16 as u64
    lno = load lno_slot+0 as u64
    nlno = add lno, knl
    !lno
    !knl
    store lno_slot+0, nlno as u64
    !nlno
    jmp L_KNEXT2
L_KNEXT:
    !klt
    jmp L_KNEXT2
L_KNEXT2:
    !kp
    nk = add k, 1
    store k_slot+0, nk as u64
    !nk
    !k
    jmp L_KLOOP
L_KDONE:
    !kmore
    !k
    !ns2
    !results
    want = add seglen, 1048576
    toobig = ugt want, 33554432
    br toobig -> L_CAPMAX, L_CAPSET
L_CAPMAX:
    !toobig
    !want
    capv = add 33554432, 0
    jmp L_BUFGOT
L_CAPSET:
    !toobig
    capv = add want, 0
    !want
    jmp L_BUFGOT
L_BUFGOT:
    wobuf = load wobuf_slot+0 as ptr
    wcap = load wcap_slot+0 as u64
    needalloc = eq wobuf, 0
    br needalloc -> L_POPBUF, L_HAVEBUF
L_HAVEBUF:
    !needalloc
    smallcap = ult wcap, capv
    br smallcap -> L_POPBUF2, L_KEEPBUF
L_POPBUF2:
    !smallcap
    jmp L_POPBUF3
L_POPBUF:
    !needalloc
    jmp L_POPBUF3
L_POPBUF3:
    mutex3 = ptr_add shared, 128
    lk3 = call @pthread_mutex_lock(&mutex3)
    !lk3
    fhead = load shared+280 as ptr
    hasfree = ne fhead, 0
    br hasfree -> L_POPCHK, L_POPNONE
L_POPCHK:
    !hasfree
    fhcap = load fhead+8 as u64
    fhfit = uge fhcap, capv
    br fhfit -> L_POPGO, L_POPSMALL
L_POPSMALL:
    !fhfit
    !fhcap
    !fhead
    jmp L_POPNONE2
L_POPGO:
    !fhfit
    fnext = load fhead+0 as ptr
    store shared+280, fnext as ptr
    !fnext
    fcnt = load shared+288 as u64
    nfcnt = sub fcnt, 1
    !fcnt
    store shared+288, nfcnt as u64
    !nfcnt
    oldbuf = load wobuf_slot+0 as ptr
    hasold = ne oldbuf, 0
    br hasold -> L_PUSHOLD, L_NOOLD
L_PUSHOLD:
    store oldbuf+8, wcap as u64
    ohead = load shared+280 as ptr
    store oldbuf+0, ohead as ptr
    !ohead
    store shared+280, oldbuf as ptr
    ocnt = load shared+288 as u64
    nocnt = add ocnt, 1
    !ocnt
    store shared+288, nocnt as u64
    !nocnt
    jmp L_OLDDONE
L_NOOLD:
    jmp L_OLDDONE
L_OLDDONE:
    !hasold
    !oldbuf
    !wobuf
    store wobuf_slot+0, fhead as ptr
    !fhead
    store wcap_slot+0, fhcap as u64
    !fhcap
    !capv
    !wcap
    ul3 = call @pthread_mutex_unlock(&mutex3)
    !ul3
    !mutex3
    jmp L_SETSTATE
L_POPNONE:
    !hasfree
    !fhead
    jmp L_POPNONE2
L_POPNONE2:
    ul4 = call @pthread_mutex_unlock(&mutex3)
    !ul4
    !mutex3
    !wobuf
    !wcap
    nwobuf = call @malloc(capv)
    store wobuf_slot+0, nwobuf as ptr
    !nwobuf
    store wcap_slot+0, capv as u64
    !capv
    jmp L_SETSTATE
L_KEEPBUF:
    !smallcap
    !wobuf
    store wcap_slot+0, wcap as u64
    !wcap
    !capv
    jmp L_SETSTATE
L_SETSTATE:
    fobuf = load wobuf_slot+0 as ptr
    store wstate+0, fobuf as ptr
    !fobuf
    store wstate+8, 0 as u64
    fcap = load wcap_slot+0 as u64
    store wstate+16, fcap as u64
    !fcap
    store wstate+24, 0 as u64
    store wstate+32, 1 as u64
    pathbody = load shared+88 as ptr
    pathlen = load shared+96 as u64
    pat = load shared+16 as ptr
    prefbody = load shared+24 as ptr
    preflen = load shared+32 as u64
    prefcolon = load shared+40 as i64
    flags2 = load shared+48 as i64
    lno_base = load lno_slot+0 as u64
    bin_known = load bin_slot+0 as i64
    cnt = call @__ts_host_grep_buf_core(seg, seglen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags2, wstate, lno_base, bin_known, 0)
    !lno_base
    !bin_known
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags2
    gobuf = load wstate+0 as ptr
    store wobuf_slot+0, gobuf as ptr
    !gobuf
    gcap = load wstate+16 as u64
    store wcap_slot+0, gcap as u64
    !gcap
    rstate = alloc 56
    olen = load wstate+8 as u64
    store rstate+8, olen as u64
    binv = load wstate+24 as u64
    store rstate+24, binv as u64
    !binv
    store rstate+32, 1 as u64
    store rstate+40, -1 as i64
    store rstate+48, 0 as u64
    small = ule olen, 65536
    br small -> L_COPYOUT, L_HANDOVER
L_COPYOUT:
    !small
    csz = add olen, 1
    cbuf = call @malloc(csz)
    store rstate+0, cbuf as ptr
    store rstate+16, csz as u64
    !csz
    srcbuf = load wobuf_slot+0 as ptr
    cp = call @memcpy(&cbuf, &srcbuf, olen)
    !cp
    !cbuf
    !srcbuf
    !olen
    jmp L_CNT
L_HANDOVER:
    !small
    !olen
    hobuf = load wobuf_slot+0 as ptr
    store rstate+0, hobuf as ptr
    !hobuf
    hcap = load wcap_slot+0 as u64
    store rstate+16, hcap as u64
    !hcap
    store wobuf_slot+0, 0 as u64
    store wcap_slot+0, 0 as u64
    jmp L_CNT
L_CNT:
    cntneg = slt cnt, 0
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
L_CNTDONE:
    mutex2 = ptr_add shared, 128
    lk2 = call @pthread_mutex_lock(&mutex2)
    !lk2
    store ep+24, rstate as ptr
    !rstate
    jmp L_FLUSH
L_FLUSH:
    nf = load shared+256 as u64
    ns3 = load shared+112 as u64
    fmore = ult nf, ns3
    !ns3
    br fmore -> L_FCHK, L_FDONEA
L_FDONEA:
    !fmore
    !nf
    jmp L_FDONE
L_FCHK:
    !fmore
    results2 = load shared+80 as ptr
    foff = mul nf, 32
    fep = ptr_add results2, foff
    !foff
    !results2
    frstate = load fep+24 as ptr
    !fep
    fdone = ne frstate, 0
    br fdone -> L_FGO, L_FDONE2
L_FDONE2:
    !fdone
    !frstate
    !nf
    jmp L_FDONE
L_FGO:
    !fdone
    fbuf = load frstate+0 as ptr
    flen = load frstate+8 as u64
    fcap2 = load frstate+16 as u64
    !frstate
    mstate = load shared+272 as ptr
    call @__ts_host_out(mstate, fbuf, flen)
    !mstate
    !flen
    bigbuf = uge fcap2, 1048576
    br bigbuf -> L_FCNTCHK, L_FFREE
L_FCNTCHK:
    !bigbuf
    fcnt2 = load shared+288 as u64
    room = ult fcnt2, 16
    br room -> L_FPUSH, L_FFREE2
L_FPUSH:
    !room
    store fbuf+8, fcap2 as u64
    fhead2 = load shared+280 as ptr
    store fbuf+0, fhead2 as ptr
    !fhead2
    store shared+280, fbuf as ptr
    nfcnt2 = add fcnt2, 1
    !fcnt2
    store shared+288, nfcnt2 as u64
    !nfcnt2
    !fbuf
    !fcap2
    jmp L_FADV
L_FFREE2:
    !room
    !fcnt2
    jmp L_FFREE3
L_FFREE:
    !bigbuf
    jmp L_FFREE3
L_FFREE3:
    !fcap2
    call @free(&fbuf)
    !fbuf
    jmp L_FADV
L_FADV:
    nnf = add nf, 1
    store shared+256, nnf as u64
    !nnf
    !nf
    jmp L_FLUSH
L_FDONE:
    cond2 = ptr_add shared, 208
    cb = call @pthread_cond_broadcast(&cond2)
    !cb
    !cond2
    ul2 = call @pthread_mutex_unlock(&mutex2)
    !ul2
    !mutex2
    !ep
    !seg
    !seglen
    !idx
    jmp L_CLAIM


'''
rep("@__ts_host_range_worker_dyn(shared: ptr) -> i32:",
    worker.lstrip('\n') + "@__ts_host_range_worker_dyn(shared: ptr) -> i32:")

open('translate.mjs', 'w').write(src)
print('patch_nfaults OK', len(src))
