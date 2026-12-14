import sys
src = open("translate-base.mjs").read()
mode = sys.argv[1]  # nomfix | nomfix1 | pread128 | pread256 | pread512
out = sys.argv[2]
s = src

def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, (old[:90], s.count(old))
    s = s.replace(old, new, cnt)

if mode.startswith("nomfix"):
    rep("    nominal = udiv prod, nw", "    nominal = udiv prod, ns")
    if mode == "nomfix1":
        rep("    ns0 = udiv dlen, 2097152", "    ns0 = udiv dlen, 1048576")
        rep("    nshi = ugt ns0, 64", "    nshi = ugt ns0, 128")
        rep("    store ns_slot+0, 64 as u64", "    store ns_slot+0, 128 as u64")
    open(out, "w").write(s)
    print("patched", mode, len(s))
    raise SystemExit

align4k = mode.endswith("a")
if align4k:
    mode = mode[:-1]
copyout = mode.endswith("c")
if copyout:
    mode = mode[:-1]
shard_kb = int(mode[5:])
shard_bytes = shard_kb * 1024

rep("@extern lseek(fd: i32, off: i64, whence: i32) -> i64",
    "@extern lseek(fd: i32, off: i64, whence: i32) -> i64\n@extern pread(fd: i32, &buf: ptr, n: u64, off: i64) -> i64")

align_fn = """
@__ts_host_pread_align(fd: i32, nominal: u64, dlen: u64, abuf: ptr) -> u64:
L_ENTRY:
    pos_slot = stack_alloc 8
    store pos_slot+0, nominal as u64
    !nominal
    jmp L_ALOOP
L_ALOOP:
    pos = load pos_slot+0 as u64
    rem = sub dlen, pos
    hasrem = ugt rem, 0
    br hasrem -> L_AREAD, L_AEOF0
L_AEOF0:
    !hasrem
    !rem
    !pos
    !fd
    !dlen
    !abuf
    return dlen
L_AREAD:
    !hasrem
    bigwin = ugt rem, 65536
    br bigwin -> L_AW64, L_AWREM
L_AW64:
    !bigwin
    want = add 65536, 0
    jmp L_AGO
L_AWREM:
    !bigwin
    want = add rem, 0
    jmp L_AGO
L_AGO:
    !rem
    posi = bitcast pos as i64
    r = call @pread(fd, &abuf, want, posi)
    !posi
    got = sgt r, 0
    br got -> L_ASCAN, L_AEOF
L_AEOF:
    !got
    !r
    !want
    !pos
    !fd
    !dlen
    !abuf
    return dlen
L_ASCAN:
    !got
    ru = bitcast r as u64
    !r
    nlp = call @memchr(&abuf, 10, ru)
    hasnl = ne nlp, 0
    br hasnl -> L_ANL, L_ANONL
L_ANL:
    !hasnl
    nlpos = sub nlp, abuf
    !nlp
    res = add pos, nlpos
    !nlpos
    !pos
    res2 = add res, 1
    !res
    !ru
    !want
    !fd
    !dlen
    !abuf
    return res2
L_ANONL:
    !hasnl
    !nlp
    npos = add pos, ru
    !pos
    store pos_slot+0, npos as u64
    !npos
    short = ult ru, want
    !ru
    !want
    br short -> L_AEOF2, L_ALOOP2
L_AEOF2:
    !short
    !fd
    !dlen
    !abuf
    return dlen
L_ALOOP2:
    !short
    jmp L_ALOOP

"""

worker_fn = """
@__ts_host_range_worker_pread(shared: ptr) -> i32:
L_ENTRY:
    wstate = alloc 56
    store wstate+40, -1 as i64
    store wstate+48, 0 as u64
    wobuf_slot = stack_alloc 8
    store wobuf_slot+0, 0 as u64
    wcap_slot = stack_alloc 8
    store wcap_slot+0, 0 as u64
    segbuf_slot = stack_alloc 8
    store segbuf_slot+0, 0 as u64
    segcap_slot = stack_alloc 8
    store segcap_slot+0, 0 as u64
    abuf = call @malloc(65536)
    abuf_slot = stack_alloc 8
    store abuf_slot+0, abuf as ptr
    !abuf
    jmp L_CLAIM
L_CLAIM:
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
    !ul
    !mutex
    results = load shared+80 as ptr
    eoff = mul idx, 32
    ep = ptr_add results, eoff
    !eoff
    !results
    dlen = load shared+8 as u64
    fdv = load shared+0 as i64
    fd = trunc fdv as i32
    !fdv
    abuf2 = load abuf_slot+0 as ptr
    isfirst = eq idx, 0
    br isfirst -> L_START0, L_STARTALIGN
L_START0:
    !isfirst
    start = add 0, 0
    jmp L_ENDCHK
L_STARTALIGN:
    !isfirst
    prods = mul dlen, idx
    noms = udiv prods, ns
    !prods
    start = call @__ts_host_pread_align(fd, noms, dlen, abuf2)
    !noms
    jmp L_ENDCHK
L_ENDCHK:
    last = sub ns, 1
    islast = eq idx, last
    !last
    br islast -> L_ENDDLEN, L_ENDALIGN
L_ENDDLEN:
    !islast
    end = add dlen, 0
    jmp L_LEN
L_ENDALIGN:
    !islast
    nidx2 = add idx, 1
    prode = mul dlen, nidx2
    !nidx2
    nome = udiv prode, ns
    !prode
    end = call @__ts_host_pread_align(fd, nome, dlen, abuf2)
    !nome
    jmp L_LEN
L_LEN:
    !abuf2
    !idx
    !ns
    ege = uge end, start
    br ege -> L_LENOK, L_LENEMPTY
L_LENEMPTY:
    !ege
    !end
    end = add start, 0
    jmp L_LENOK2
L_LENOK:
    !ege
    jmp L_LENOK2
L_LENOK2:
    seglen = sub end, start
    segcap = load segcap_slot+0 as u64
    need = add seglen, 4096
    capok = uge segcap, need
    br capok -> L_CAPOK, L_CAPGROW
L_CAPGROW:
    !capok
    !segcap
    nsegbuf = call @malloc(need)
    store segbuf_slot+0, nsegbuf as ptr
    !nsegbuf
    store segcap_slot+0, need as u64
    !need
    jmp L_FILLINIT
L_CAPOK:
    !capok
    !segcap
    !need
    jmp L_FILLINIT
L_FILLINIT:
    got_slot = stack_alloc 8
    store got_slot+0, 0 as u64
    jmp L_FILL
L_FILL:
    got = load got_slot+0 as u64
    fmore = ult got, seglen
    br fmore -> L_FILLREAD, L_FILLDONE
L_FILLREAD:
    !fmore
    segbuf = load segbuf_slot+0 as ptr
    dst = ptr_add segbuf, got
    !segbuf
    room = sub seglen, got
    offv = add start, got
    !got
    offi = bitcast offv as i64
    !offv
    r = call @pread(fd, &dst, room, offi)
    !dst
    !room
    !offi
    rpos = sgt r, 0
    br rpos -> L_FILLADD, L_FILLERR
L_FILLERR:
    !rpos
    !r
    jmp L_FILLDONE2
L_FILLADD:
    !rpos
    ru = bitcast r as u64
    !r
    got2 = load got_slot+0 as u64
    ngot = add got2, ru
    !got2
    !ru
    store got_slot+0, ngot as u64
    !ngot
    jmp L_FILL
L_FILLDONE:
    !fmore
    !got
    jmp L_FILLDONE2
L_FILLDONE2:
    !fd
    !dlen
    !start
    !end
    flen = load got_slot+0 as u64
    seg = load segbuf_slot+0 as ptr
    capv = add flen, CAPADD
    wobuf = load wobuf_slot+0 as ptr
    wcap = load wcap_slot+0 as u64
    needalloc = eq wobuf, 0
    br needalloc -> L_ALLOC, L_HAVEBUF
L_ALLOC:
    !needalloc
    !wobuf
    !wcap
    nwobuf = call @malloc(capv)
    store wobuf_slot+0, nwobuf as ptr
    !nwobuf
    store wcap_slot+0, capv as u64
    !capv
    jmp L_SETSTATE
L_HAVEBUF:
    !needalloc
    smallcap = ult wcap, capv
    br smallcap -> L_GROWBUF, L_KEEPBUF
L_GROWBUF:
    !smallcap
    !wobuf
    !wcap
    gwobuf = call @malloc(capv)
    store wobuf_slot+0, gwobuf as ptr
    !gwobuf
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
    flags2raw = load shared+48 as i64
    flags2 = add flags2raw, 16
    !flags2raw
    cnt = call @__ts_host_grep_buf_core(seg, flen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags2, wstate, 1, 0, 0)
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags2
    !seg
    !flen
    !seglen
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
    small = ule olen, COPYOUTMAX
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
    store ep+24, rstate as ptr
    !rstate
    !ep
    jmp L_CLAIM

"""

par_fn = """
@__ts_host_grep_fd_pread_par(fd: i32, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> i64:
L_ENTRY:
    nw0 = call @__ts_host_threads()
    nwpos = sgt nw0, 1
    br nwpos -> L_NWOK, L_NWONE
L_NWONE:
    !nwpos
    !nw0
    nw = add 1, 0
    jmp L_NSDONE0
L_NWOK:
    !nwpos
    nw0u = bitcast nw0 as u64
    !nw0
    over8 = ugt nw0u, 8
    br over8 -> L_NW8, L_NWKEEP
L_NW8:
    !over8
    !nw0u
    nw = add 8, 0
    jmp L_NSDONE0
L_NWKEEP:
    !over8
    nw = add nw0u, 0
    !nw0u
    jmp L_NSDONE0
L_NSDONE0:
    ns0 = udiv dlen, SHARDBYTES
    nslow = ule ns0, nw
    br nslow -> L_NSKEEP, L_NSCHKHI
L_NSKEEP:
    !nslow
    !ns0
    ns = add nw, 0
    jmp L_SETUP
L_NSCHKHI:
    !nslow
    nshi = ugt ns0, 2048
    br nshi -> L_NSCAP, L_NSSET
L_NSCAP:
    !nshi
    !ns0
    ns = add 2048, 0
    jmp L_SETUP
L_NSSET:
    !nshi
    ns = add ns0, 0
    !ns0
    jmp L_SETUP
L_SETUP:
    ebytes = mul ns, 32
    results = alloc ebytes
    ms = call @memset(&results, 0, ebytes)
    !ebytes
    !ms
    shared = alloc 256
    ms2 = call @memset(&shared, 0, 256)
    !ms2
    fdi = sext fd as i64
    store shared+0, fdi as i64
    !fdi
    store shared+8, dlen as u64
    store shared+16, pat as ptr
    store shared+24, prefbody as ptr
    store shared+32, preflen as u64
    store shared+40, prefcolon as i64
    store shared+48, flags as i64
    store shared+56, nw as u64
    store shared+80, results as ptr
    store shared+88, pathbody as ptr
    store shared+96, pathlen as u64
    store shared+112, ns as u64
    store shared+120, 0 as u64
    store shared+168, 1 as u64
    call @__ts_host_range_run(shared, nw)
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64
    bin_slot = stack_alloc 8
    store bin_slot+0, 0 as i64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_FLOOP
L_FLOOP:
    fi = load i_slot+0 as u64
    fmore = ult fi, ns
    br fmore -> L_FBODY, L_FDONE
L_FBODY:
    !fmore
    foff = mul fi, 32
    fp = ptr_add results, foff
    !foff
    fcnt = load fp+0 as i64
    tot = load tot_slot+0 as i64
    ntot = add tot, fcnt
    !tot
    !fcnt
    store tot_slot+0, ntot as i64
    !ntot
    fbin = load fp+8 as i64
    fbinv = ne fbin, 0
    !fbin
    br fbinv -> L_FBIN, L_FOUT
L_FBIN:
    store bin_slot+0, 1 as i64
    jmp L_FOUT2
L_FOUT:
    jmp L_FOUT2
L_FOUT2:
    !fbinv
    !fp
    nfi = add fi, 1
    store i_slot+0, nfi as u64
    !nfi
    !fi
    jmp L_FLOOP
L_FDONE:
    !fmore
    !fi
    spbinv = load bin_slot+0 as i64
    spbin = ne spbinv, 0
    !spbinv
    br spbin -> L_SPCHK2, L_SPOUT0
L_SPOUT0:
    !spbin
    jmp L_SPOUT
L_SPCHK2:
    !spbin
    sptot = load tot_slot+0 as i64
    sphit = sgt sptot, 0
    !sptot
    br sphit -> L_SPFLUSH, L_SPOUT2
L_SPOUT2:
    !sphit
    jmp L_SPOUT
L_SPOUT:
    store i_slot+0, 0 as u64
    jmp L_SPOLOOP
L_SPOLOOP:
    spi = load i_slot+0 as u64
    spmore = ult spi, ns
    br spmore -> L_SPOBODY, L_SPODONE
L_SPOBODY:
    !spmore
    spoff = mul spi, 32
    spfp = ptr_add results, spoff
    !spoff
    spfstate = load spfp+24 as ptr
    !spfp
    spfbuf = load spfstate+0 as ptr
    spflen = load spfstate+8 as u64
    call @__ts_host_out(state, spfbuf, spflen)
    !spfbuf
    !spflen
    !spfstate
    spni = add spi, 1
    store i_slot+0, spni as u64
    !spni
    !spi
    jmp L_SPOLOOP
L_SPODONE:
    !spmore
    !spi
    jmp L_SPFLUSH
L_SPFLUSH:
    call @__ts_host_out_maybe_flush(state)
    total = load tot_slot+0 as i64
    isbin = load bin_slot+0 as i64
    binv = ne isbin, 0
    !isbin
    br binv -> L_BINCHK, L_RET2
L_BINCHK:
    !binv
    has = sgt total, 0
    br has -> L_BINMSG, L_RET3
L_BINMSG:
    !has
    call @__ts_host_out_flush(state)
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET
L_RET2:
    !binv
    jmp L_RET
L_RET3:
    !has
    jmp L_RET
L_RET:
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

""".replace("SHARDBYTES", str(shard_bytes))

if align4k:
    align_fn = align_fn.replace("65536", "4096")
    worker_fn = worker_fn.replace("call @malloc(65536)", "call @malloc(4096)")
worker_fn = worker_fn.replace("CAPADD", "65536" if copyout else "1048576").replace("COPYOUTMAX", "1048576" if copyout else "65536")
rep("@const TSC_RANGE_VT = vtable { call = @__ts_host_range_worker }",
    align_fn + worker_fn + par_fn + "@const TSC_RANGE_VT = vtable { call = @__ts_host_range_worker }")

# range_worker dispatch: pread mode flag shared+168
rep("""@__ts_host_range_worker(shared: ptr) -> i32:
L_ENTRY:
    dflags = load shared+48 as i64""",
"""@__ts_host_range_worker(shared: ptr) -> i32:
L_ENTRY:
    pdmode = load shared+168 as u64
    pdon = ne pdmode, 0
    !pdmode
    br pdon -> L_PREADGO, L_PREADNO
L_PREADGO:
    !pdon
    pdr = call @__ts_host_range_worker_pread(shared)
    !shared
    return pdr
L_PREADNO:
    !pdon
    dflags = load shared+48 as i64""")

# grep_fd L_FDMMAP dispatch
rep("""L_FDMMAP:
    !big0
    mapped0 = call @mmap(0, fsize0, 1, 2, fd, 0)""",
"""L_FDMMAP:
    !big0
    pdplain = and flags, 15
    br pdplain -> L_FDMMAPGO0, L_FDPREADCHK
L_FDPREADCHK:
    !pdplain
    pdbig = uge fsize0, 4194304
    br pdbig -> L_FDPREAD, L_FDMMAPGO2
L_FDPREAD:
    !pdbig
    rp0 = call @__ts_host_grep_fd_pread_par(fd, fsize0, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !fsize0
    !fd
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    !readbuf
    !readcap
    return rp0
L_FDMMAPGO2:
    !pdbig
    jmp L_FDMMAPGO
L_FDMMAPGO0:
    !pdplain
    jmp L_FDMMAPGO
L_FDMMAPGO:
    mapped0 = call @mmap(0, fsize0, 1, 2, fd, 0)""")

# grep_fd L_MMAP dispatch (dyn state path)
rep("""L_MMAP:
    !bigger
    mapped = call @mmap(0, fsize, 1, 2, fd, 0)""",
"""L_MMAP:
    !bigger
    pdplain2 = and flags, 15
    br pdplain2 -> L_MMAPGO0, L_MPREADCHK
L_MPREADCHK:
    !pdplain2
    pdbig2 = uge fsize, 4194304
    br pdbig2 -> L_MPREAD, L_MMAPGO2
L_MPREAD:
    !pdbig2
    rp = call @__ts_host_grep_fd_pread_par(fd, fsize, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !fsize
    !fd
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    !readbuf
    !readcap
    return rp
L_MMAPGO2:
    !pdbig2
    jmp L_MMAPGO
L_MMAPGO0:
    !pdplain2
    jmp L_MMAPGO
L_MMAPGO:
    mapped = call @mmap(0, fsize, 1, 2, fd, 0)""")

open(out, "w").write(s)
print("patched", mode, len(s))
