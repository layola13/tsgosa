#!/usr/bin/env python3
# sagrep residual-faults segment patch (muse 54353, JEV A 0.61).
# Regenerates translate.mjs from base 0e6c533e (task-highi).
# Modes: a = THP arena copy-out; a2 = a + gated direct arena
# emit/write (flags&15 in {0,4}, no prefix).
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "a"
src = open("translate-base.mjs").read()

def rep(old, new, n=1):
    global src
    c = src.count(old)
    assert c == n, f"anchor count {c} != {n}: {old[:80]!r}"
    src = src.replace(old, new)

if mode == "a":
    # madvise extern (mmap/munmap already declared).
    rep("@extern munmap(addr: ptr, len: u64) -> i32\n",
        "@extern munmap(addr: ptr, len: u64) -> i32\n"
        "@extern madvise(addr: ptr, len: u64, advice: i32) -> i32\n")

    # A1: arena mmap in pread_par setup. shared+176 arena ptr,
    # +184 bump offset, +192 cap. Cap 2*dlen+16M virtual; pages
    # fault only on touch. MADV_HUGEPAGE=14 (box THP=madvise).
    rep("""    store shared+168, 1 as u64
    call @__ts_host_range_run(shared, nw)""",
        """    store shared+168, 1 as u64
    arenacap0 = mul dlen, 2
    arenacap = add arenacap0, 16777216
    !arenacap0
    arena = call @mmap(0, arenacap, 3, 34, -1, 0)
    arenaok = ne arena, -1
    br arenaok -> L_ARENAOK, L_ARENAFAIL
L_ARENAFAIL:
    !arenaok
    !arena
    store shared+176, 0 as u64
    store shared+184, 0 as u64
    store shared+192, 0 as u64
    !arenacap
    jmp L_ARENADONE
L_ARENAOK:
    !arenaok
    madv = call @madvise(&arena, arenacap, 14)
    !madv
    store shared+176, arena as ptr
    !arena
    store shared+184, 0 as u64
    store shared+192, arenacap as u64
    !arenacap
    jmp L_ARENADONE
L_ARENADONE:
    call @__ts_host_range_run(shared, nw)""")

    # A2: worker copy-out bump-allocates arena slice under the
    # claim mutex (shared+128); malloc fallback if no arena/full.
    rep("""    small = ule olen, 1048576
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
    jmp L_CNT""",
        """    small = ule olen, 1048576
    br small -> L_COPYOUT, L_HANDOVER
L_COPYOUT:
    !small
    arena = load shared+176 as ptr
    arenanull = eq arena, 0
    br arenanull -> L_COPYMALLOC, L_COPYARENA
L_COPYARENA:
    !arenanull
    amutex = ptr_add shared, 128
    alk = call @pthread_mutex_lock(&amutex)
    !alk
    aoff = load shared+184 as u64
    aend = add aoff, olen
    acap = load shared+192 as u64
    afits = ule aend, acap
    br afits -> L_ABUMP, L_ANOFIT
L_ABUMP:
    !afits
    !acap
    aend63 = add aend, 63
    aendq = udiv aend63, 64
    !aend63
    aendal = mul aendq, 64
    !aendq
    store shared+184, aendal as u64
    !aendal
    aul = call @pthread_mutex_unlock(&amutex)
    !aul
    !amutex
    cbuf = ptr_add arena, aoff
    !arena
    !aoff
    store rstate+0, cbuf as ptr
    store rstate+16, olen as u64
    srcbuf = load wobuf_slot+0 as ptr
    cp = call @memcpy(&cbuf, &srcbuf, olen)
    !cp
    !cbuf
    !srcbuf
    !olen
    !aend
    jmp L_CNT
L_ANOFIT:
    !afits
    !acap
    !aend
    !aoff
    aul2 = call @pthread_mutex_unlock(&amutex)
    !aul2
    !amutex
    !arena
    jmp L_COPYMALLOC2
L_COPYMALLOC:
    !arenanull
    !arena
    jmp L_COPYMALLOC2
L_COPYMALLOC2:
    csz = add olen, 1
    cbuf2 = call @malloc(csz)
    store rstate+0, cbuf2 as ptr
    store rstate+16, csz as u64
    !csz
    srcbuf2 = load wobuf_slot+0 as ptr
    cp2 = call @memcpy(&cbuf2, &srcbuf2, olen)
    !cp2
    !cbuf2
    !srcbuf2
    !olen
    jmp L_CNT""")

    # A3: munmap arena after flush (slices dead by then).
    rep("""L_RET:
    !results
    !shared
    !nw
    !ns
    !fd
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    return total""",
        """L_RET:
    farena = load shared+176 as ptr
    farenanull = eq farena, 0
    br farenanull -> L_RETNOARENA, L_RETMUNMAP
L_RETMUNMAP:
    !farenanull
    fcap2 = load shared+192 as u64
    mm = call @munmap(&farena, fcap2)
    !mm
    !farena
    !fcap2
    jmp L_RETDONE
L_RETNOARENA:
    !farenanull
    !farena
    jmp L_RETDONE
L_RETDONE:
    !results
    !shared
    !nw
    !ns
    !fd
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    return total""")

if mode in ("a2", "a2e", "a2w"):
    # A2': gated direct emit + direct write flush (no arena).
    # Gate flags&15 in {0,4} and preflen==0 => olen<=flen+1.
    if mode in ("a2", "a2e"):
        # Worker slots for direct flag / slice ptr.
        rep("""    segbuf_slot = stack_alloc 8
    store segbuf_slot+0, 0 as u64
    segcap_slot = stack_alloc 8
    store segcap_slot+0, 0 as u64""",
            """    segbuf_slot = stack_alloc 8
    store segbuf_slot+0, 0 as u64
    segcap_slot = stack_alloc 8
    store segcap_slot+0, 0 as u64
    direct_slot = stack_alloc 8
    store direct_slot+0, 0 as u64
    slice_slot = stack_alloc 8
    store slice_slot+0, 0 as u64""")
        # Gate + slice alloc at L_FILLDONE2 (pread worker only:
        # anchor includes segbuf_slot load unique to pread worker).
        rep("""    flen = load got_slot+0 as u64
    seg = load segbuf_slot+0 as ptr
    capv = add flen, 65536""",
            """    flen = load got_slot+0 as u64
    seg = load segbuf_slot+0 as ptr
    gflags = load shared+48 as i64
    gplain = and gflags, 15
    !gflags
    g0 = eq gplain, 0
    br g0 -> L_GATEPREF, L_GATE4
L_GATE4:
    !g0
    g4 = eq gplain, 4
    br g4 -> L_GATEPREF2, L_GATEOFF
L_GATEPREF:
    !g0
    !gplain
    jmp L_GATEPREFCHK
L_GATEPREF2:
    !g4
    !gplain
    jmp L_GATEPREFCHK
L_GATEPREFCHK:
    gpreflen = load shared+32 as u64
    gpnz = ne gpreflen, 0
    !gpreflen
    br gpnz -> L_GATEOFF2, L_DIRECTALLOC
L_GATEOFF:
    !g4
    !gplain
    jmp L_GATEOFF3
L_GATEOFF2:
    !gpnz
    jmp L_GATEOFF3
L_GATEOFF3:
    store direct_slot+0, 0 as u64
    capv = add flen, 65536
    jmp L_WOBUFCHK
L_DIRECTALLOC:
    !gpnz
    dcap0 = add flen, 64
    dcapbig = ugt dcap0, 120000
    br dcapbig -> L_DCAPCLAMP, L_DCAPOK
L_DCAPCLAMP:
    !dcapbig
    !dcap0
    dcap = add 120000, 0
    jmp L_DALLOCGO
L_DCAPOK:
    !dcapbig
    dcap = add dcap0, 0
    !dcap0
    jmp L_DALLOCGO
L_DALLOCGO:
    dbuf = call @malloc(dcap)
    store slice_slot+0, dbuf as ptr
    store wobuf_slot+0, dbuf as ptr
    !dbuf
    store wcap_slot+0, dcap as u64
    !dcap
    store direct_slot+0, 1 as u64
    jmp L_SETSTATE
L_WOBUFCHK:""")
        # Direct handover decision after grep.
        rep("""    small = ule olen, 1048576
    br small -> L_COPYOUT, L_HANDOVER""",
            """    directv = load direct_slot+0 as u64
    isdirect = ne directv, 0
    !directv
    br isdirect -> L_DIRECTCHK, L_SMALLCHK
L_SMALLCHK:
    !isdirect
    small = ule olen, 1048576
    br small -> L_COPYOUT, L_HANDOVER
L_DIRECTCHK:
    !isdirect
    gbuf2 = load wstate+0 as ptr
    slice = load slice_slot+0 as ptr
    samebuf = eq gbuf2, slice
    !gbuf2
    !slice
    br samebuf -> L_DIRECTDONE, L_HANDOVER2
L_DIRECTDONE:
    !samebuf
    dbuf3 = load slice_slot+0 as ptr
    store rstate+0, dbuf3 as ptr
    !dbuf3
    dcap2 = load wcap_slot+0 as u64
    store rstate+16, dcap2 as u64
    !dcap2
    store wobuf_slot+0, 0 as u64
    store wcap_slot+0, 0 as u64
    store direct_slot+0, 0 as u64
    !olen
    jmp L_CNT
L_HANDOVER2:
    !samebuf
    hobuf2 = load wobuf_slot+0 as ptr
    store rstate+0, hobuf2 as ptr
    !hobuf2
    hcap2 = load wcap_slot+0 as u64
    store rstate+16, hcap2 as u64
    !hcap2
    store wobuf_slot+0, 0 as u64
    store wcap_slot+0, 0 as u64
    store direct_slot+0, 0 as u64
    !olen
    jmp L_CNT""")
    if mode in ("a2", "a2w"):
        # Flush: pending state first, then direct write per slice.
        rep("""    store shared+168, 1 as u64
    call @__ts_host_range_run(shared, nw)
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64""",
            """    store shared+168, 1 as u64
    call @__ts_host_range_run(shared, nw)
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64
    wptr_slot = stack_alloc 8
    store wptr_slot+0, 0 as u64
    wleft_slot = stack_alloc 8
    store wleft_slot+0, 0 as u64""")
        rep("""L_SPOUT:
    store i_slot+0, 0 as u64
    jmp L_SPOLOOP""",
            """L_SPOUT:
    call @__ts_host_out_flush(state)
    store i_slot+0, 0 as u64
    jmp L_SPOLOOP""", n=2)
        rep("""L_BDONE2:
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64""",
            """L_BDONE2:
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64
    wptr_slot = stack_alloc 8
    store wptr_slot+0, 0 as u64
    wleft_slot = stack_alloc 8
    store wleft_slot+0, 0 as u64""")
        rep("""    spfbuf = load spfstate+0 as ptr
    spflen = load spfstate+8 as u64
    call @__ts_host_out(state, spfbuf, spflen)
    !spfbuf
    !spflen
    !spfstate
    spni = add spi, 1""",
            """    spfbuf = load spfstate+0 as ptr
    spflen = load spfstate+8 as u64
    store wptr_slot+0, spfbuf as ptr
    !spfbuf
    store wleft_slot+0, spflen as u64
    !spflen
    !spfstate
    jmp L_SPWLOOP
L_SPWLOOP:
    wleft = load wleft_slot+0 as u64
    wmore = ugt wleft, 0
    br wmore -> L_SPWRITE, L_SPWDONE
L_SPWRITE:
    !wmore
    wptr = load wptr_slot+0 as ptr
    w = call @write(1, &wptr, wleft)
    wpos = sgt w, 0
    br wpos -> L_SPWADV, L_SPWERR
L_SPWADV:
    !wpos
    wu = bitcast w as u64
    !w
    nwptr = ptr_add wptr, wu
    !wptr
    store wptr_slot+0, nwptr as ptr
    !nwptr
    nwleft = sub wleft, wu
    !wu
    !wleft
    store wleft_slot+0, nwleft as u64
    !nwleft
    jmp L_SPWLOOP
L_SPWERR:
    !wpos
    !w
    !wptr
    !wleft
    jmp L_SPNEXT
L_SPWDONE:
    !wmore
    !wleft
    jmp L_SPNEXT
L_SPNEXT:
    spni = add spi, 1""", n=2)

open("translate.mjs", "w").write(src)
print("patched mode", mode)
