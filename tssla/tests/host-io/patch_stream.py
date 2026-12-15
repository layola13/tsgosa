#!/usr/bin/env python3
# Formal patch (muse DM 55190, pricing RESULT-SAGREP-STREAMPRICE):
# lag-1 byte-checked ordered streaming flush for
# __ts_host_grep_fd_pread_par, plain (flags&15==0) and pure -i (==4)
# paths only; -c (flags&2) keeps the old join-then-flush tail verbatim
# (streaming regressed -c ~2x in pricing, gated out). -n/-l/stdin
# paths untouched.
#
# Exactness invariant: shard i is flushed only when the contiguous
# bin-free done frontier F (end of last contiguous done shard)
# satisfies F >= end_i + 98304, or all shards are done. Any future
# NUL p >= F has GNU chunk_start = floor(p/98304)*98304
# > p-98304 >= F-98304 >= end_i, so every flushed line ends
# <= chunk_start and GNU prints it: defer-binary semantics exact.
# Bin at shard k: held shards with end<=chunk flushed in order,
# [frontier, chunk) complete lines re-emitted via
# bin_prefix_from, rest suppressed, notice iff total hits > 0.
# Backpressure window 24 shards; flushed copy-out freed for malloc
# reuse (faults high ~13.5k -> ~4k in pricing).
#
# Deadlock fixes found in pricing, do not regress:
# (1) bin drain: shared+224 (flushed) set to ns + broadcast before
#     draining, else workers block on the window forever while the
#     flusher waits for their shards (backpressure underflow).
# (2) -c old tail: shared+224=ns + cond_init before the old tail,
#     else claim-window check blocks workers on an uninitialized
#     condvar with flushed=0.
# (3) free() returns void: call without assignment.
# (4) giant-line window stall (found in formal segment ftest_residual
#     big-text, 5MB single line): line alignment collapses >=24
#     shards to the same boundary, frontier F stalls at the window
#     edge with F < end_next+98304 and workers blocked on the window:
#     lag never satisfied, deadlock. Fix: dynamic window shared+232
#     (init 24); flusher lag-blocked with contig==claimed and
#     claimed-next>=window raises window by 24 + broadcast (extra
#     claimed shards span <=98304+alignment input bytes, copy-out
#     bound preserved); window reset to 24 on each flush.
# Regenerates translate.mjs from translate-base.mjs (task-fifo tip
# translate 8dac065f). Generated output is byte-identical to the
# pricing prototype translate-s1.mjs.
import sys

assert len(sys.argv) == 1, "usage: patch_stream.py (reads translate-base.mjs, writes translate.mjs)"
src = open("translate-base.mjs").read()

# 1. externs
old = "@extern pread(fd: i32, &buf: ptr, n: u64, off: i64) -> i64\n"
assert src.count(old) == 1
src = src.replace(old, old + """@extern free(&p: ptr) -> void
@extern pthread_cond_init(&c: ptr, attr: ptr) -> i32
@extern pthread_cond_wait(&c: ptr, &m: ptr) -> i32
@extern pthread_cond_broadcast(&c: ptr) -> i32
""")

# --- worker slice ---
w0 = src.index("\n@__ts_host_range_worker_pread(shared: ptr)")+1
w1 = src.index("\n@__ts_host_grep_fd_pread_par(fd: i32")+1
w = src[w0:w1]

old = """    segcap_slot = stack_alloc 8
    store segcap_slot+0, 0 as u64
"""
assert w.count(old) == 1
w = w.replace(old, old + """    start_slot = stack_alloc 8
    store start_slot+0, 0 as u64
    end_slot = stack_alloc 8
    store end_slot+0, 0 as u64
""")

old = """L_CLAIM:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    idx = load shared+120 as u64
    ns = load shared+112 as u64
    more = ult idx, ns
    br more -> L_TAKE, L_NOMORE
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
L_TAKE:
    !more
    nidx = add idx, 1
    store shared+120, nidx as u64
    !nidx
    ul = call @pthread_mutex_unlock(&mutex)
"""
assert w.count(old) == 1, "claim anchor"
new = """L_CLAIM:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    idx = load shared+120 as u64
    ns = load shared+112 as u64
    more = ult idx, ns
    br more -> L_CWIN, L_NOMORE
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
L_CWIN:
    !more
    flushed = load shared+224 as u64
    ahead = ugt flushed, idx
    br ahead -> L_CTAKE0, L_CWIN2
L_CTAKE0:
    !ahead
    !flushed
    winfull = eq 0, 1
    jmp L_TAKE
L_CWIN2:
    !ahead
    inflight = sub idx, flushed
    !flushed
    winsz = load shared+232 as u64
    winfull = uge inflight, winsz
    !winsz
    !inflight
    br winfull -> L_CWAIT, L_TAKE
L_CWAIT:
    !winfull
    !idx
    !ns
    cond = ptr_add shared, 176
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    ulw = call @pthread_mutex_unlock(&mutex)
    !ulw
    !mutex
    jmp L_CLAIM
L_TAKE:
    !winfull
    nidx = add idx, 1
    store shared+120, nidx as u64
    !nidx
    ul = call @pthread_mutex_unlock(&mutex)
"""
w = w.replace(old, new)

old = """L_LENOK2:
    seglen = sub end, start
"""
assert w.count(old) == 1
w = w.replace(old, """L_LENOK2:
    store start_slot+0, start as u64
    store end_slot+0, end as u64
    seglen = sub end, start
""")

old = """    store rstate+40, -1 as i64
    store rstate+48, 0 as u64
"""
assert w.count(old) == 1
w = w.replace(old, """    rstart = load start_slot+0 as u64
    store rstate+40, rstart as u64
    !rstart
    rend = load end_slot+0 as u64
    store rstate+48, rend as u64
    !rend
""")

old = """L_CNTDONE:
    store ep+24, rstate as ptr
    !rstate
    !ep
    jmp L_CLAIM
"""
assert w.count(old) == 1
w = w.replace(old, """L_CNTDONE:
    store ep+24, rstate as ptr
    !rstate
    mutex2 = ptr_add shared, 128
    lk2 = call @pthread_mutex_lock(&mutex2)
    !lk2
    store ep+16, 1 as u64
    !ep
    cond2 = ptr_add shared, 176
    cb = call @pthread_cond_broadcast(&cond2)
    !cb
    !cond2
    ul2 = call @pthread_mutex_unlock(&mutex2)
    !ul2
    !mutex2
    jmp L_CLAIM
""")
src = src[:w0] + w + src[w1:]

# --- pread_par slice: replace run+flush tail ---
p0 = src.index("\n@__ts_host_grep_fd_pread_par(fd: i32")+1
p1 = src.index("@const TSC_RANGE_VT")
p = src[p0:p1]
cut = p.index("    call @__ts_host_range_run(shared, nw)")
head = p[:cut]
oldtail = p[cut:]
import re as _re
for lab in sorted(set(_re.findall(r'^(L_[A-Z0-9]+):', oldtail, _re.M)), key=len, reverse=True):
    oldtail = _re.sub(r'\b' + lab + r'\b', lab + '_OLD', oldtail)

lagcheck = """    contig = load contig_slot+0 as u64
    alldone = uge contig, ns
    !contig
    br alldone -> L_ALLDONE, L_LAGCHK
L_ALLDONE:
    !alldone
    jmp L_DOFLUSH
L_LAGCHK:
    !alldone
    contig2 = load contig_slot+0 as u64
    previdx = sub contig2, 1
    !contig2
    poff = mul previdx, 32
    !previdx
    pep = ptr_add results, poff
    !poff
    prstate = load pep+24 as ptr
    !pep
    fend = load prstate+48 as u64
    !prstate
    nextv2 = load next_slot+0 as u64
    noff = mul nextv2, 32
    !nextv2
    nep = ptr_add results, noff
    !noff
    nrstate = load nep+24 as ptr
    !nep
    nend = load nrstate+48 as u64
    !nrstate
    needend = add nend, 98304
    !nend
    lagok = uge fend, needend
    !fend
    !needend
    br lagok -> L_LAGOK, L_FWAIT0
L_LAGOK:
    !lagok
    jmp L_DOFLUSH
L_FWAIT0:
    !lagok
    jmp L_FWAIT
"""

tail = """    cntgate = and flags, 2
    br cntgate -> L_OLDTAIL, L_STREAMGO
L_OLDTAIL:
    !cntgate
    store shared+224, ns as u64
    store shared+232, 24 as u64
    cond9 = ptr_add shared, 176
    ci9 = call @pthread_cond_init(&cond9, 0)
    !ci9
    !cond9
__OLDTAIL__
L_STREAMGO:
    !cntgate
    store shared+224, 0 as u64
    store shared+232, 24 as u64
    cond0 = ptr_add shared, 176
    ci = call @pthread_cond_init(&cond0, 0)
    !ci
    !cond0
    handles = alloc 64
    si_slot = stack_alloc 8
    store si_slot+0, 0 as u64
    jmp L_SPAWN
L_SPAWN:
    si = load si_slot+0 as u64
    smore = ult si, nw
    br smore -> L_SPAWNBODY, L_SPAWNDONE
L_SPAWNBODY:
    !smore
    h = call @__ts_host_range_spawn(shared)
    soff = mul si, 8
    shp = ptr_add handles, soff
    !soff
    store shp+0, h as i32
    !shp
    !h
    nsi = add si, 1
    store si_slot+0, nsi as u64
    !nsi
    !si
    jmp L_SPAWN
L_SPAWNDONE:
    !smore
    !si
    next_slot = stack_alloc 8
    store next_slot+0, 0 as u64
    total_slot = stack_alloc 8
    store total_slot+0, 0 as i64
    bink_slot = stack_alloc 8
    store bink_slot+0, -1 as i64
    frontier_slot = stack_alloc 8
    store frontier_slot+0, 0 as u64
    contig_slot = stack_alloc 8
    store contig_slot+0, 0 as u64
    j_slot = stack_alloc 8
    store j_slot+0, 0 as u64
    bk_slot = stack_alloc 8
    store bk_slot+0, -1 as i64
    jmp L_FLUSHLOOP
L_FLUSHLOOP:
    nextv = load next_slot+0 as u64
    fmore = ult nextv, ns
    !nextv
    br fmore -> L_FLOCK, L_JOIN
L_FLOCK:
    !fmore
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    jinit = load next_slot+0 as u64
    store j_slot+0, jinit as u64
    !jinit
    store bk_slot+0, -1 as i64
    jmp L_SCAN
L_SCAN:
    j = load j_slot+0 as u64
    jmore = ult j, ns
    br jmore -> L_SCANBODY, L_SCANEND
L_SCANBODY:
    !jmore
    joff = mul j, 32
    jep = ptr_add results, joff
    !joff
    jdone = load jep+16 as u64
    jdonev = ne jdone, 0
    !jdone
    br jdonev -> L_SCANBIN, L_SCANSTOP
L_SCANSTOP:
    !jdonev
    !jep
    !j
    jmp L_SCANDONE
L_SCANBIN:
    !jdonev
    jbin = load jep+8 as i64
    !jep
    jbinv = ne jbin, 0
    !jbin
    br jbinv -> L_SCANBIN2, L_SCANADV0
L_SCANBIN2:
    !jbinv
    bkcur = load bk_slot+0 as i64
    bkset = sge bkcur, 0
    !bkcur
    br bkset -> L_SCANADV2, L_SCANSETBK
L_SCANSETBK:
    !bkset
    jbk = bitcast j as i64
    store bk_slot+0, jbk as i64
    !jbk
    jmp L_SCANADV
L_SCANADV2:
    !bkset
    jmp L_SCANADV
L_SCANADV0:
    !jbinv
    jmp L_SCANADV
L_SCANADV:
    nj = add j, 1
    store j_slot+0, nj as u64
    !nj
    !j
    jmp L_SCAN
L_SCANEND:
    !jmore
    jmp L_SCANDONE
L_SCANDONE:
    contigv = load j_slot+0 as u64
    store contig_slot+0, contigv as u64
    !contigv
    bkfin = load bk_slot+0 as i64
    bkfound = sge bkfin, 0
    br bkfound -> L_BINCHKCOUNT, L_NOBIN
L_BINCHKCOUNT:
    cntchk = and flags, 2
    br cntchk -> L_NOBIN2, L_BINPATH0
L_NOBIN2:
    !cntchk
    jmp L_NOBIN
L_BINPATH0:
    !cntchk
    !bkfound
    store bink_slot+0, bkfin as i64
    !bkfin
    ulb = call @pthread_mutex_unlock(&mutex)
    !ulb
    !mutex
    jmp L_BINPATH
L_NOBIN:
    !bkfound
    !bkfin
    contig3 = load contig_slot+0 as u64
    next3 = load next_slot+0 as u64
    hasdone = ugt contig3, next3
    !contig3
    !next3
    br hasdone -> L_LAGORFLUSH, L_FWAIT1
L_LAGORFLUSH:
    !hasdone
    cntchk2 = and flags, 2
    br cntchk2 -> L_DOFLUSH2, L_LAGGO
L_DOFLUSH2:
    !cntchk2
    jmp L_DOFLUSH
L_LAGGO:
    !cntchk2
__LAGCHECK__
L_FWAIT1:
    !hasdone
    jmp L_FWAIT
L_FWAIT:
    claimed = load shared+120 as u64
    contig4 = load contig_slot+0 as u64
    caught = uge contig4, claimed
    !contig4
    br caught -> L_STALLCHK, L_CONDWAIT
L_STALLCHK:
    !caught
    next5 = load next_slot+0 as u64
    span5 = sub claimed, next5
    !next5
    winsz2 = load shared+232 as u64
    winfull2 = uge span5, winsz2
    !span5
    br winfull2 -> L_RAISEWIN, L_CONDWAIT2
L_RAISEWIN:
    !winfull2
    !claimed
    nwin = add winsz2, 24
    !winsz2
    store shared+232, nwin as u64
    !nwin
    cond6 = ptr_add shared, 176
    cb6 = call @pthread_cond_broadcast(&cond6)
    !cb6
    !cond6
    ul6 = call @pthread_mutex_unlock(&mutex)
    !ul6
    !mutex
    jmp L_FLUSHLOOP
L_CONDWAIT2:
    !winfull2
    !winsz2
    jmp L_CONDWAIT3
L_CONDWAIT:
    !caught
    jmp L_CONDWAIT3
L_CONDWAIT3:
    !claimed
    cond = ptr_add shared, 176
    cw = call @pthread_cond_wait(&cond, &mutex)
    !cw
    !cond
    ulw = call @pthread_mutex_unlock(&mutex)
    !ulw
    !mutex
    jmp L_FLUSHLOOP
L_DOFLUSH:
    next4 = load next_slot+0 as u64
    foff = mul next4, 32
    fep = ptr_add results, foff
    !foff
    fcnt = load fep+0 as i64
    tot0 = load total_slot+0 as i64
    ntot = add tot0, fcnt
    !tot0
    !fcnt
    store total_slot+0, ntot as i64
    !ntot
    frstate = load fep+24 as ptr
    !fep
    fbuf = load frstate+0 as ptr
    flen = load frstate+8 as u64
    fend2 = load frstate+48 as u64
    !frstate
    store frontier_slot+0, fend2 as u64
    !fend2
    ulf = call @pthread_mutex_unlock(&mutex)
    !ulf
    !mutex
    cntchk3 = and flags, 2
    br cntchk3 -> L_FREEB, L_WRITEB
L_WRITEB:
    !cntchk3
    call @__ts_host_out(state, fbuf, flen)
    call @__ts_host_out_maybe_flush(state)
    jmp L_FREEB2
L_FREEB:
    !cntchk3
    jmp L_FREEB2
L_FREEB2:
    !flen
    call @free(&fbuf)
    !fbuf
    mutex3 = ptr_add shared, 128
    lk3 = call @pthread_mutex_lock(&mutex3)
    !lk3
    nnext = add next4, 1
    !next4
    store next_slot+0, nnext as u64
    store shared+224, nnext as u64
    store shared+232, 24 as u64
    !nnext
    cond3 = ptr_add shared, 176
    cb3 = call @pthread_cond_broadcast(&cond3)
    !cb3
    !cond3
    ul3 = call @pthread_mutex_unlock(&mutex3)
    !ul3
    !mutex3
    jmp L_FLUSHLOOP
L_BINPATH:
    mutex4 = ptr_add shared, 128
    lk4 = call @pthread_mutex_lock(&mutex4)
    !lk4
    store shared+224, ns as u64
    cond4 = ptr_add shared, 176
    cb4 = call @pthread_cond_broadcast(&cond4)
    !cb4
    !cond4
    ul4 = call @pthread_mutex_unlock(&mutex4)
    !ul4
    !mutex4
    di_slot = stack_alloc 8
    dinit = load next_slot+0 as u64
    store di_slot+0, dinit as u64
    !dinit
    jmp L_DRAIN
L_DRAIN:
    di = load di_slot+0 as u64
    dmore = ult di, ns
    br dmore -> L_DRAINWAIT, L_JOIN2
L_DRAINWAIT:
    !dmore
    mutex5 = ptr_add shared, 128
    lk5 = call @pthread_mutex_lock(&mutex5)
    !lk5
    jmp L_DRAINCHK
L_DRAINCHK:
    doff = mul di, 32
    dep = ptr_add results, doff
    !doff
    ddone = load dep+16 as u64
    ddonev = ne ddone, 0
    !ddone
    br ddonev -> L_DRAINGO, L_DRAINCOND
L_DRAINCOND:
    !ddonev
    !dep
    cond5 = ptr_add shared, 176
    cw5 = call @pthread_cond_wait(&cond5, &mutex5)
    !cw5
    !cond5
    jmp L_DRAINCHK
L_DRAINGO:
    !ddonev
    dcnt = load dep+0 as i64
    tot1 = load total_slot+0 as i64
    ntot1 = add tot1, dcnt
    !tot1
    !dcnt
    store total_slot+0, ntot1 as i64
    !ntot1
    drstate = load dep+24 as ptr
    !dep
    dbuf = load drstate+0 as ptr
    !drstate
    ul5 = call @pthread_mutex_unlock(&mutex5)
    !ul5
    !mutex5
    binkv = load bink_slot+0 as i64
    dii = bitcast di as i64
    held = slt dii, binkv
    !binkv
    !dii
    br held -> L_DRAINADV, L_DRAINFREE
L_DRAINFREE:
    !held
    call @free(&dbuf)
    !dbuf
    jmp L_DRAINADV2
L_DRAINADV:
    !held
    !dbuf
    jmp L_DRAINADV2
L_DRAINADV2:
    ndi = add di, 1
    store di_slot+0, ndi as u64
    !ndi
    !di
    jmp L_DRAIN
L_JOIN2:
    !dmore
    !di
    jmp L_JOINBIN
L_JOIN:
    !fmore
    jmp L_JOINALL
L_JOINBIN:
    ji_slot = stack_alloc 8
    store ji_slot+0, 0 as u64
    jmp L_JOINLOOP2
L_JOINALL:
    ji_slot = stack_alloc 8
    store ji_slot+0, 0 as u64
    jmp L_JOINLOOP
L_JOINLOOP:
    ji = load ji_slot+0 as u64
    jmore2 = ult ji, nw
    br jmore2 -> L_JOINBODY, L_JOINDONE
L_JOINBODY:
    !jmore2
    joff2 = mul ji, 8
    jhp = ptr_add handles, joff2
    !joff2
    jh = load jhp+0 as i32
    !jhp
    out_slot = stack_alloc 8
    store out_slot+0, 0 as u64
    jst = call @sa_pthread_join(jh, *out_slot)
    !jst
    !jh
    nji = add ji, 1
    store ji_slot+0, nji as u64
    !nji
    !ji
    jmp L_JOINLOOP
L_JOINDONE:
    !jmore2
    !ji
    call @__ts_host_out_maybe_flush(state)
    total = load total_slot+0 as i64
    iscount = and flags, 2
    br iscount -> L_EMITC, L_RETCOUNT
L_EMITC:
    !iscount
    call @__ts_host_out(state, prefbody, preflen)
    pc = ne prefcolon, 0
    br pc -> L_EMITCCOL, L_EMITCNOCOL
L_EMITCCOL:
    !pc
    call @__ts_host_out(state, &TSC_COLON, 1)
    jmp L_EMITCNUM
L_EMITCNOCOL:
    !pc
    jmp L_EMITCNUM
L_EMITCNUM:
    totu = bitcast total as u64
    call @__ts_host_out_num(state, totu)
    !totu
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_RET
L_JOINLOOP2:
    ji2 = load ji_slot+0 as u64
    jmore3 = ult ji2, nw
    br jmore3 -> L_JOINBODY2, L_BINEMIT
L_JOINBODY2:
    !jmore3
    joff3 = mul ji2, 8
    jhp2 = ptr_add handles, joff3
    !joff3
    jh2 = load jhp2+0 as i32
    !jhp2
    out_slot2 = stack_alloc 8
    store out_slot2+0, 0 as u64
    jst2 = call @sa_pthread_join(jh2, *out_slot2)
    !jst2
    !jh2
    nji2 = add ji2, 1
    store ji_slot+0, nji2 as u64
    !nji2
    !ji2
    jmp L_JOINLOOP2
L_BINEMIT:
    !jmore3
    !ji2
    total2 = load total_slot+0 as i64
    has = sgt total2, 0
    br has -> L_BINMAP, L_BINSKIP
L_BINSKIP:
    !has
    total = add total2, 0
    !total2
    jmp L_RET
L_BINMAP:
    !has
    bmap = call @mmap(0, dlen, 1, 2, fd, 0)
    bmapbad = eq bmap, -1
    br bmapbad -> L_BINNOMAP, L_BINMAPOK
L_BINNOMAP:
    !bmapbad
    !bmap
    total = add total2, 0
    !total2
    jmp L_BINFLUSH
L_BINMAPOK:
    !bmapbad
    bnul = call @memchr(&bmap, 0, dlen)
    bhasnul = ne bnul, 0
    br bhasnul -> L_BINPREFIX, L_BINNOMAP2
L_BINNOMAP2:
    !bhasnul
    !bnul
    bmun = call @munmap(bmap, dlen)
    !bmun
    !bmap
    total = add total2, 0
    !total2
    jmp L_BINFLUSH
L_BINPREFIX:
    !bhasnul
    bnulpos = sub bnul, bmap
    !bnul
    bnuli = bitcast bnulpos as i64
    chunkq = sdiv bnuli, 98304
    !bnuli
    chunkm = mul chunkq, 98304
    !chunkq
    chunk = bitcast chunkm as u64
    !chunkm
    hi_slot = stack_alloc 8
    hinit = load next_slot+0 as u64
    store hi_slot+0, hinit as u64
    !hinit
    jmp L_HELD
L_HELD:
    hi = load hi_slot+0 as u64
    binkv2 = load bink_slot+0 as i64
    hii = bitcast hi as i64
    hmore = slt hii, binkv2
    !binkv2
    !hii
    br hmore -> L_HELDBODY, L_HELDDONE
L_HELDBODY:
    !hmore
    hoff = mul hi, 32
    hep = ptr_add results, hoff
    !hoff
    hrstate = load hep+24 as ptr
    !hep
    hbuf = load hrstate+0 as ptr
    hlen = load hrstate+8 as u64
    hend = load hrstate+48 as u64
    !hrstate
    hfits = ule hend, chunk
    br hfits -> L_HELDWRITE, L_HELDFREE
L_HELDWRITE:
    !hfits
    call @__ts_host_out(state, hbuf, hlen)
    store frontier_slot+0, hend as u64
    !hend
    jmp L_HELDFREE2
L_HELDFREE:
    !hfits
    !hend
    jmp L_HELDFREE2
L_HELDFREE2:
    !hlen
    call @free(&hbuf)
    !hbuf
    nhi = add hi, 1
    store hi_slot+0, nhi as u64
    !nhi
    !hi
    jmp L_HELD
L_HELDDONE:
    !hmore
    !hi
    frontierv = load frontier_slot+0 as u64
    call @__ts_host_bin_prefix_from(bmap, frontierv, bnulpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !frontierv
    !bnulpos
    !chunk
    bmun2 = call @munmap(bmap, dlen)
    !bmun2
    !bmap
    total = add total2, 0
    !total2
    jmp L_BINFLUSH
L_BINFLUSH:
    call @__ts_host_out_flush(state)
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET
L_RETCOUNT:
    !iscount
    jmp L_RET
L_RET:
    !handles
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
    return total

"""
tail = tail.replace("__LAGCHECK__", lagcheck).replace("__OLDTAIL__", oldtail.rstrip())
src = src[:p0] + head + tail + src[p1:]

# bin_prefix_from helper, inserted before __ts_host_bin_prefix
helper = """@__ts_host_bin_prefix_from(data: ptr, frontier: u64, nulpos: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> void:
L_ENTRY:
    nuli = bitcast nulpos as i64
    chunkq = sdiv nuli, 98304
    !nuli
    chunkm = mul chunkq, 98304
    !chunkq
    chunk = bitcast chunkm as u64
    !chunkm
    hasroom = ugt chunk, frontier
    br hasroom -> L_FINDNL, L_DONE0
L_DONE0:
    !hasroom
    !chunk
    !data
    !frontier
    !nulpos
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    return
L_FINDNL:
    !hasroom
    span = sub chunk, frontier
    !chunk
    base = ptr_add data, frontier
    nlp = call @memrchr(&base, 10, span)
    !span
    hasnl = ne nlp, 0
    br hasnl -> L_EMIT, L_DONE1
L_DONE1:
    !hasnl
    !nlp
    !base
    !data
    !frontier
    !nulpos
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    return
L_EMIT:
    !hasnl
    rel = sub nlp, base
    !nlp
    endpos = add rel, 1
    !rel
    r = call @__ts_host_grep_buf_core(base, endpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, 0, 1)
    !r
    !endpos
    !base
    !data
    !frontier
    !nulpos
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    return

"""
anchor = "@__ts_host_bin_prefix(data: ptr, nulpos: u64"
assert src.count(anchor) == 1
src = src.replace(anchor, helper + anchor)

open("translate.mjs", "w").write(src)
print("wrote translate.mjs", len(src))
