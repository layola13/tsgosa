#!/usr/bin/env python3
# sagrep C per-shard trim (muse DM 56775): variants on s256 base.
# v1 alignbuf: worker reads [noms, nome+8192) once, computes line-aligned
#    start/end from buffer (memchr), giant-line fallback to pread_align.
#    pread64/shard 3 -> 1.
# v2 = v1 + two-cond signal: completion signals cond_done(+176, flusher
#    only waiter); window waiters on cond_win(+240), flush/stall/bin
#    broadcast cond_win. shared alloc 256 -> 320.
# v3 = v2 + atomic claim: atomic_load window check + atomic_rmw_add claim
#    (window overshoot bounded nw-1, disclosed); mutex only for cond wait.
# Regenerates translate-<variant>.mjs from translate-base.mjs (task-s256).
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
    """Replace text from start_marker through end_marker (inclusive)."""
    global src
    base = src.index(after) if after else 0
    i = src.index(start_marker, base)
    j = src.index(end_marker, i) + len(end_marker)
    src = src[:i] + new_block + src[j:]

# ---------------- v1 alignbuf ----------------
V1_WORKER = """    results = load shared+80 as ptr
    eoff = mul idx, 32
    ep = ptr_add results, eoff
    !eoff
    !results
    dlen = load shared+8 as u64
    fdv = load shared+0 as i64
    fd = trunc fdv as i32
    !fdv
    abuf2 = load abuf_slot+0 as ptr
    noms_slot = stack_alloc 8
    nome_slot = stack_alloc 8
    rend_slot = stack_alloc 8
    isfirst = eq idx, 0
    br isfirst -> L_CNOMS0, L_CNOMS
L_CNOMS0:
    !isfirst
    store noms_slot+0, 0 as u64
    jmp L_CNOME
L_CNOMS:
    !isfirst
    prods = mul dlen, idx
    nomsv = udiv prods, ns
    !prods
    store noms_slot+0, nomsv as u64
    !nomsv
    jmp L_CNOME
L_CNOME:
    last = sub ns, 1
    islast = eq idx, last
    !last
    br islast -> L_CNOMELAST, L_CNOMECALC
L_CNOMELAST:
    !islast
    store nome_slot+0, dlen as u64
    store rend_slot+0, dlen as u64
    jmp L_CSEG
L_CNOMECALC:
    !islast
    nidx2 = add idx, 1
    prode = mul dlen, nidx2
    !nidx2
    nomev = udiv prode, ns
    !prode
    store nome_slot+0, nomev as u64
    !nomev
    nome2 = load nome_slot+0 as u64
    rend0 = add nome2, 8192
    !nome2
    rendbig = ugt rend0, dlen
    br rendbig -> L_CRENDDLEN, L_CRENDSET
L_CRENDDLEN:
    !rendbig
    !rend0
    store rend_slot+0, dlen as u64
    jmp L_CSEG
L_CRENDSET:
    !rendbig
    store rend_slot+0, rend0 as u64
    !rend0
    jmp L_CSEG
L_CSEG:
    noms = load noms_slot+0 as u64
    rend = load rend_slot+0 as u64
    readlen = sub rend, noms
    !rend
    segcap = load segcap_slot+0 as u64
    need0 = add readlen, 131071
    need1 = lshr need0, 16
    !need0
    need = shl need1, 16
    !need1
    capok = uge segcap, need
    br capok -> L_CCAPOK, L_CCAPGROW
L_CCAPGROW:
    !capok
    !segcap
    nsegbuf = call @malloc(need)
    store segbuf_slot+0, nsegbuf as ptr
    !nsegbuf
    store segcap_slot+0, need as u64
    !need
    jmp L_CFILLINIT
L_CCAPOK:
    !capok
    !segcap
    !need
    jmp L_CFILLINIT
L_CFILLINIT:
    got_slot = stack_alloc 8
    store got_slot+0, 0 as u64
    jmp L_CFILL
L_CFILL:
    got = load got_slot+0 as u64
    fmore = ult got, readlen
    br fmore -> L_CFILLREAD, L_CFILLDONE
L_CFILLREAD:
    !fmore
    segbuf = load segbuf_slot+0 as ptr
    dst = ptr_add segbuf, got
    !segbuf
    room = sub readlen, got
    offv = add noms, got
    !got
    offi = bitcast offv as i64
    !offv
    r = call @pread(fd, &dst, room, offi)
    !dst
    !room
    !offi
    rpos = sgt r, 0
    br rpos -> L_CFILLADD, L_CFILLERR
L_CFILLERR:
    !rpos
    !r
    jmp L_CFILLDONE2
L_CFILLADD:
    !rpos
    ru = bitcast r as u64
    !r
    got2 = load got_slot+0 as u64
    ngot = add got2, ru
    !got2
    !ru
    store got_slot+0, ngot as u64
    !ngot
    jmp L_CFILL
L_CFILLDONE:
    !fmore
    !got
    jmp L_CFILLDONE2
L_CFILLDONE2:
    !readlen
    gotv = load got_slot+0 as u64
    avail = add noms, gotv
    !gotv
    nome = load nome_slot+0 as u64
    segbuf2 = load segbuf_slot+0 as ptr
    islast2 = uge nome, dlen
    br islast2 -> L_CENDDLEN, L_CENDSCAN
L_CENDDLEN:
    !islast2
    end = add dlen, 0
    jmp L_CSTART
L_CENDSCAN:
    !islast2
    avle = ule avail, nome
    br avle -> L_CENDDLEN2, L_CENDSCAN2
L_CENDDLEN2:
    !avle
    end = add dlen, 0
    jmp L_CSTART
L_CENDSCAN2:
    !avle
    scanlen = sub avail, nome
    eoff2 = sub nome, noms
    esrc = ptr_add segbuf2, eoff2
    !eoff2
    nlp = call @memchr(&esrc, 10, scanlen)
    !esrc
    !scanlen
    hasnl = ne nlp, 0
    br hasnl -> L_CENDNL, L_CENDNONL
L_CENDNL:
    !hasnl
    nlpos = sub nlp, segbuf2
    !nlp
    end0 = add noms, nlpos
    !nlpos
    end = add end0, 1
    !end0
    jmp L_CSTART
L_CENDNONL:
    !hasnl
    !nlp
    rend2 = load rend_slot+0 as u64
    rendge = uge rend2, dlen
    !rend2
    br rendge -> L_CENDDLEN3, L_CENDFALL
L_CENDDLEN3:
    !rendge
    end = add dlen, 0
    jmp L_CSTART
L_CENDFALL:
    !rendge
    end = call @__ts_host_pread_align(fd, nome, dlen, abuf2)
    jmp L_CSTART
L_CSTART:
    !nome
    isfirst2 = eq idx, 0
    br isfirst2 -> L_CSTART0, L_CSTARTSCAN
L_CSTART0:
    !isfirst2
    start = add 0, 0
    jmp L_CLEN
L_CSTARTSCAN:
    !isfirst2
    nome3 = load nome_slot+0 as u64
    sscan0 = sub nome3, noms
    !nome3
    avlen = sub avail, noms
    sshort = ult avlen, sscan0
    br sshort -> L_CSSCANAV, L_CSSCANFULL
L_CSSCANAV:
    !sshort
    !sscan0
    sscanlen = add avlen, 0
    !avlen
    jmp L_CSSCAN
L_CSSCANFULL:
    !sshort
    !avlen
    sscanlen = add sscan0, 0
    !sscan0
    jmp L_CSSCAN
L_CSSCAN:
    nlp2 = call @memchr(&segbuf2, 10, sscanlen)
    !sscanlen
    hasnl2 = ne nlp2, 0
    br hasnl2 -> L_CSTARTNL, L_CSTARTNONE
L_CSTARTNL:
    !hasnl2
    nlpos2 = sub nlp2, segbuf2
    !nlp2
    start0 = add noms, nlpos2
    !nlpos2
    start = add start0, 1
    !start0
    jmp L_CLEN
L_CSTARTNONE:
    !hasnl2
    !nlp2
    start = add end, 0
    jmp L_CLEN
L_CLEN:
    !idx
    !ns
    !abuf2
    ege = uge end, start
    br ege -> L_CLENOK, L_CLENEMPTY
L_CLENEMPTY:
    !ege
    !end
    end = add start, 0
    jmp L_CLENOK2
L_CLENOK:
    !ege
    jmp L_CLENOK2
L_CLENOK2:
    store start_slot+0, start as u64
    store end_slot+0, end as u64
    seglen = sub end, start
    extneed = ugt end, avail
    br extneed -> L_CEXTSTARTCHK, L_CNOEXT
L_CNOEXT:
    !extneed
    jmp L_CSEGSET2
L_CEXTSTARTCHK:
    !extneed
    startlt = ult start, avail
    br startlt -> L_CEXTGO, L_CEMPTYSEG
L_CEMPTYSEG:
    !startlt
    seg = ptr_add segbuf2, 0
    !segbuf2
    !avail
    !noms
    flen = add 0, 0
    jmp L_CDONE
L_CEXTGO:
    !startlt
    extlen = sub end, noms
    need20 = add extlen, 65535
    !extlen
    need21 = lshr need20, 16
    !need20
    need2 = shl need21, 16
    !need21
    segcap2 = load segcap_slot+0 as u64
    capok2 = uge segcap2, need2
    br capok2 -> L_CEXTCAPOK, L_CEXTGROW
L_CEXTGROW:
    !capok2
    !segcap2
    nsegbuf2 = call @malloc(need2)
    cpylen = sub avail, noms
    cp2 = call @memcpy(&nsegbuf2, &segbuf2, cpylen)
    !cp2
    !cpylen
    store segbuf_slot+0, nsegbuf2 as ptr
    segbuf2 = ptr_add nsegbuf2, 0
    !nsegbuf2
    store segcap_slot+0, need2 as u64
    !need2
    jmp L_CEXTFILLINIT
L_CEXTCAPOK:
    !capok2
    !segcap2
    !need2
    jmp L_CEXTFILLINIT
L_CEXTFILLINIT:
    extgot0 = sub avail, noms
    store got_slot+0, extgot0 as u64
    !extgot0
    extreadlen = sub end, noms
    jmp L_CEXTFILL
L_CEXTFILL:
    extgot = load got_slot+0 as u64
    extmore = ult extgot, extreadlen
    br extmore -> L_CEXTREAD, L_CEXTDONE
L_CEXTREAD:
    !extmore
    extdst = ptr_add segbuf2, extgot
    extroom = sub extreadlen, extgot
    extoffv = add noms, extgot
    !extgot
    extoffi = bitcast extoffv as i64
    !extoffv
    extr = call @pread(fd, &extdst, extroom, extoffi)
    !extdst
    !extroom
    !extoffi
    extrpos = sgt extr, 0
    br extrpos -> L_CEXTADD, L_CEXTERR
L_CEXTERR:
    !extrpos
    !extr
    jmp L_CEXTDONE2
L_CEXTADD:
    !extrpos
    extru = bitcast extr as u64
    !extr
    extgot2 = load got_slot+0 as u64
    extngot = add extgot2, extru
    !extgot2
    !extru
    store got_slot+0, extngot as u64
    !extngot
    jmp L_CEXTFILL
L_CEXTDONE:
    !extmore
    !extgot
    jmp L_CEXTDONE2
L_CEXTDONE2:
    !extreadlen
    extgotv = load got_slot+0 as u64
    avail2 = add noms, extgotv
    !extgotv
    !avail
    avail = add avail2, 0
    !avail2
    jmp L_CSEGSET2
L_CSEGSET2:
    soff = sub start, noms
    !noms
    seg = ptr_add segbuf2, soff
    !soff
    !segbuf2
    avgt = ugt avail, start
    br avgt -> L_CFLEN1, L_CFLEN0
L_CFLEN0:
    !avgt
    !avail
    flen = add 0, 0
    jmp L_CDONE
L_CFLEN1:
    !avgt
    avlen2 = sub avail, start
    !avail
    flsmall = ult avlen2, seglen
    br flsmall -> L_CFLENAV, L_CFLENSEG
L_CFLENAV:
    !flsmall
    flen = add avlen2, 0
    !avlen2
    jmp L_CDONE
L_CFLENSEG:
    !flsmall
    !avlen2
    flen = add seglen, 0
    jmp L_CDONE
L_CDONE:
    !fd
    !dlen
    !start
    !end
"""
span("    results = load shared+80 as ptr\n",
     "    seg = load segbuf_slot+0 as ptr\n", V1_WORKER,
     after="@__ts_host_range_worker_pread(shared: ptr) -> i32:")

if variant in ("v2", "v3", "v4"):
    # ---------------- v2 two-cond signal ----------------
    rep("@extern pthread_cond_broadcast(&c: ptr) -> i32\n",
        "@extern pthread_cond_broadcast(&c: ptr) -> i32\n"
        "@extern pthread_cond_signal(&c: ptr) -> i32\n")
    rep("    shared = alloc 256\n", "    shared = alloc 320\n")
    rep("    ms2 = call @memset(&shared, 0, 256)\n",
        "    ms2 = call @memset(&shared, 0, 320)\n")
    rep("    store shared+168, 1 as u64\n",
        "    store shared+168, 1 as u64\n"
        "    condw0 = ptr_add shared, 240\n"
        "    ciw = call @pthread_cond_init(&condw0, 0)\n"
        "    !ciw\n"
        "    !condw0\n")
    # worker window wait -> cond_win
    rep("""L_CWAIT:
    !winfull
    !idx
    !ns
    cond = ptr_add shared, 176
""", """L_CWAIT:
    !winfull
    !idx
    !ns
    cond = ptr_add shared, 240
""")
    # worker completion broadcast -> signal cond_done
    rep("""    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_broadcast(&cond2)
""", """    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_signal(&cond2)
""")
    # flusher flush advance / stall raise / binpath -> broadcast cond_win
    rep("    cond3 = ptr_add shared, 176\n", "    cond3 = ptr_add shared, 240\n")
    rep("    cond6 = ptr_add shared, 176\n", "    cond6 = ptr_add shared, 240\n")
    rep("    cond4 = ptr_add shared, 176\n", "    cond4 = ptr_add shared, 240\n")

if variant in ("v3", "v4"):
    # ---------------- v3 atomic claim ----------------
    V3_CLAIM = """L_CLAIM:
    idx0 = atomic_load shared+120 as u64 acquire
    ns0 = load shared+112 as u64
    more0 = ult idx0, ns0
    br more0 -> L_CWINCHK, L_CNOMORE
L_CNOMORE:
    !more0
    !idx0
    !ns0
    !shared
    !wstate
    return 0
L_CWINCHK:
    !more0
    flushed0 = atomic_load shared+224 as u64 acquire
    ahead0 = ugt flushed0, idx0
    br ahead0 -> L_CWINFREE, L_CWINCHK2
L_CWINFREE:
    !ahead0
    !flushed0
    winfull0 = eq 0, 1
    jmp L_CDECIDE
L_CWINCHK2:
    !ahead0
    inflight0 = sub idx0, flushed0
    !flushed0
    winsz0 = load shared+232 as u64
    winfull0 = uge inflight0, winsz0
    !winsz0
    !inflight0
    jmp L_CDECIDE
L_CDECIDE:
    br winfull0 -> L_CWAITLOCK, L_CTRYCLAIM
L_CTRYCLAIM:
    !winfull0
    !idx0
    !ns0
    idx = atomic_rmw_add shared+120, 1 as u64 acq_rel
    ns = load shared+112 as u64
    inrange = ult idx, ns
    br inrange -> L_CGOT, L_COVER
L_COVER:
    !inrange
    !idx
    !ns
    back = atomic_rmw_sub shared+120, 1 as u64 acq_rel
    !back
    !shared
    !wstate
    return 0
L_CGOT:
    !inrange
    jmp L_CLAIMED
L_CWAITLOCK:
    !winfull0
    !idx0
    !ns0
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    jmp L_CWAITCHK
L_CWAITCHK:
    idxw = load shared+120 as u64
    flushedw = load shared+224 as u64
    aheadw = ugt flushedw, idxw
    br aheadw -> L_CWAITFREE, L_CWAITCHK2
L_CWAITFREE:
    !aheadw
    !flushedw
    !idxw
    winfullw = eq 0, 1
    jmp L_CWAITDECIDE
L_CWAITCHK2:
    !aheadw
    inflightw = sub idxw, flushedw
    !flushedw
    !idxw
    winszw = load shared+232 as u64
    winfullw = uge inflightw, winszw
    !winszw
    !inflightw
    jmp L_CWAITDECIDE
L_CWAITDECIDE:
    br winfullw -> L_CWAITCOND, L_CWAITDONE
L_CWAITCOND:
    !winfullw
    cond = ptr_add shared, 240
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    jmp L_CWAITCHK
L_CWAITDONE:
    !winfullw
    ulw = call @pthread_mutex_unlock(&mutex)
    !ulw
    !mutex
    jmp L_CLAIM
L_CLAIMED:
"""
    # span from worker L_CLAIM to just before results load (v1 block head)
    i = src.index("@__ts_host_range_worker_pread(shared: ptr) -> i32:")
    j = src.index("L_CLAIM:\n", i)
    k = src.index("    results = load shared+80 as ptr\n", j)
    src = src[:j] + V3_CLAIM + src[k:]

if variant == "v4":
    # ---------------- v4 obuf freelist ----------------
    # shared+288 freelist head (alloc 320 from v2). Flusher pushes freed
    # copy-out bufs under mutex3 it already holds; worker pops into a
    # local slot under completion mutex2 it already holds; copy-out
    # reuses slot if cap fits. No extra locks. Drain at join.
    rep("""    segcap_slot = stack_alloc 8
    store segcap_slot+0, 0 as u64
""", """    segcap_slot = stack_alloc 8
    store segcap_slot+0, 0 as u64
    freebuf_slot = stack_alloc 8
    store freebuf_slot+0, 0 as u64
    freecap_slot = stack_alloc 8
    store freecap_slot+0, 0 as u64
""")
    # worker return paths free local slot
    rep("""L_CNOMORE:
    !more0
    !idx0
    !ns0
    !shared
    !wstate
    return 0
""", """L_CNOMORE:
    !more0
    !idx0
    !ns0
    fbret = load freebuf_slot+0 as ptr
    fbretv = ne fbret, 0
    br fbretv -> L_CFREERET, L_CRET0
L_CFREERET:
    !fbretv
    call @free(&fbret)
    !fbret
    jmp L_CRET
L_CRET0:
    !fbretv
    !fbret
    jmp L_CRET
L_CRET:
    !shared
    !wstate
    return 0
""")
    rep("""L_COVER:
    !inrange
    !idx
    !ns
    back = atomic_rmw_sub shared+120, 1 as u64 acq_rel
    !back
    !shared
    !wstate
    return 0
""", """L_COVER:
    !inrange
    !idx
    !ns
    back = atomic_rmw_sub shared+120, 1 as u64 acq_rel
    !back
    fbret2 = load freebuf_slot+0 as ptr
    fbretv2 = ne fbret2, 0
    br fbretv2 -> L_CFREERET2, L_CRET02
L_CFREERET2:
    !fbretv2
    call @free(&fbret2)
    !fbret2
    jmp L_CRET2
L_CRET02:
    !fbretv2
    !fbret2
    jmp L_CRET2
L_CRET2:
    !shared
    !wstate
    return 0
""")
    # copy-out reuse slot
    V4_COPYOUT = """L_COPYOUT:
    !small
    csz0 = add olen, 1
    cszsmall = ult csz0, 16
    br cszsmall -> L_CMIN16, L_CNEEDSET
L_CMIN16:
    !cszsmall
    !csz0
    needsz = add 16, 0
    jmp L_CPOPCHK
L_CNEEDSET:
    !cszsmall
    needsz = add csz0, 0
    !csz0
    jmp L_CPOPCHK
L_CPOPCHK:
    fbbuf = load freebuf_slot+0 as ptr
    fbhas2 = ne fbbuf, 0
    br fbhas2 -> L_CPOPCAP, L_CMALLOC0
L_CMALLOC0:
    !fbhas2
    !fbbuf
    jmp L_CMALLOC
L_CPOPCAP:
    !fbhas2
    fbcap = load freecap_slot+0 as u64
    fbok = uge fbcap, needsz
    br fbok -> L_CUSEFB, L_CFBSMALL
L_CFBSMALL:
    !fbok
    !fbcap
    !fbbuf
    jmp L_CMALLOC
L_CUSEFB:
    !fbok
    cbuf = ptr_add fbbuf, 0
    !fbbuf
    store freebuf_slot+0, 0 as u64
    store freecap_slot+0, 0 as u64
    store rstate+0, cbuf as ptr
    store rstate+16, fbcap as u64
    !fbcap
    jmp L_CMEMCPY
L_CMALLOC:
    cbuf = call @malloc(needsz)
    store rstate+0, cbuf as ptr
    store rstate+16, needsz as u64
    jmp L_CMEMCPY
L_CMEMCPY:
    !needsz
    srcbuf = load wobuf_slot+0 as ptr
    cp = call @memcpy(&cbuf, &srcbuf, olen)
    !cp
    !cbuf
    !srcbuf
    !olen
    jmp L_CNT
"""
    span("L_COPYOUT:\n", "    jmp L_CNT\n", V4_COPYOUT,
         after="@__ts_host_range_worker_pread(shared: ptr) -> i32:")
    # worker completion: pop freelist into slot under mutex2
    rep("""    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_signal(&cond2)
    !cb
    !cond2
    ul2 = call @pthread_mutex_unlock(&mutex2)
""", """    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_signal(&cond2)
    !cb
    !cond2
    fbcur = load freebuf_slot+0 as ptr
    fbhas = ne fbcur, 0
    !fbcur
    br fbhas -> L_FBSKIP, L_FBPOP
L_FBSKIP:
    !fbhas
    jmp L_FBDONE
L_FBPOP:
    !fbhas
    headp = load shared+288 as ptr
    headhas = ne headp, 0
    br headhas -> L_FBPOPGO, L_FBPOPNONE
L_FBPOPNONE:
    !headhas
    !headp
    jmp L_FBDONE
L_FBPOPGO:
    !headhas
    nextp = load headp+0 as ptr
    store shared+288, nextp as ptr
    !nextp
    headcap = load headp+8 as u64
    store freebuf_slot+0, headp as ptr
    !headp
    store freecap_slot+0, headcap as u64
    !headcap
    jmp L_FBDONE
L_FBDONE:
    ul2 = call @pthread_mutex_unlock(&mutex2)
""")
    # flusher: capture fcap, push instead of free under mutex3
    rep("""    frstate = load fep+24 as ptr
    !fep
    fbuf = load frstate+0 as ptr
    flen = load frstate+8 as u64
    fend2 = load frstate+48 as u64
    !frstate
""", """    frstate = load fep+24 as ptr
    !fep
    fbuf = load frstate+0 as ptr
    flen = load frstate+8 as u64
    fend2 = load frstate+48 as u64
    fcap = load frstate+16 as u64
    !frstate
""")
    V4_FREEB2 = """L_FREEB2:
    !flen
    mutex3 = ptr_add shared, 128
    lk3 = call @pthread_mutex_lock(&mutex3)
    !lk3
    pushok = uge fcap, 16
    br pushok -> L_FPUSH, L_FFREEIT
L_FPUSH:
    !pushok
    oldhead = load shared+288 as ptr
    store fbuf+0, oldhead as ptr
    !oldhead
    store fbuf+8, fcap as u64
    !fcap
    store shared+288, fbuf as ptr
    !fbuf
    jmp L_FADV
L_FFREEIT:
    !pushok
    !fcap
    call @free(&fbuf)
    !fbuf
    jmp L_FADV
L_FADV:
    nnext = add next4, 1
    !next4
    store next_slot+0, nnext as u64
    store shared+224, nnext as u64
    store shared+232, 24 as u64
    !nnext
    cond3 = ptr_add shared, 240
    cb3 = call @pthread_cond_broadcast(&cond3)
    !cb3
    !cond3
    ul3 = call @pthread_mutex_unlock(&mutex3)
    !ul3
    !mutex3
    jmp L_FLUSHLOOP
"""
    span("L_FREEB2:\n", "    jmp L_FLUSHLOOP\n", V4_FREEB2,
         after="@__ts_host_grep_fd_pread_par")
    # drain freelist at join (normal + bin paths, workers joined)
    rep("""L_JOINDONE:
    !jmore2
    !ji
    call @__ts_host_out_maybe_flush(state)
""", """L_JOINDONE:
    !jmore2
    !ji
    jmp L_FDRAIN
L_FDRAIN:
    dhead = load shared+288 as ptr
    dhas = ne dhead, 0
    br dhas -> L_FDRAINGO, L_FDRAINDONE
L_FDRAINGO:
    !dhas
    dnext = load dhead+0 as ptr
    store shared+288, dnext as ptr
    !dnext
    call @free(&dhead)
    !dhead
    jmp L_FDRAIN
L_FDRAINDONE:
    !dhas
    !dhead
    call @__ts_host_out_maybe_flush(state)
""")
    rep("""L_BINEMIT:
    !jmore3
    !ji2
    total2 = load total_slot+0 as i64
""", """L_BINEMIT:
    !jmore3
    !ji2
    jmp L_FDRAINB
L_FDRAINB:
    dheadb = load shared+288 as ptr
    dhasb = ne dheadb, 0
    br dhasb -> L_FDRAINBGO, L_FDRAINBDONE
L_FDRAINBGO:
    !dhasb
    dnextb = load dheadb+0 as ptr
    store shared+288, dnextb as ptr
    !dnextb
    call @free(&dheadb)
    !dheadb
    jmp L_FDRAINB
L_FDRAINBDONE:
    !dhasb
    !dheadb
    total2 = load total_slot+0 as i64
""")

open(f'translate-{variant}.mjs', 'w').write(src)
print(f"patch_cshard {variant} ok, {len(src)} bytes")
