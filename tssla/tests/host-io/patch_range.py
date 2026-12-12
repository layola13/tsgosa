import pathlib
p = pathlib.Path(__file__).parent / 'host_prelude.sa'
s = p.read_text()
def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, old[:120]
    s = s.replace(old, new, cnt)

rep('@extern sysconf(name: i32) -> i64',
    '@extern sysconf(name: i32) -> i64\n@extern getenv(&name: ptr) -> ptr')

# ---- threads helper (insert before grep_buf) ----
threads_fn = r'''
@__ts_host_threads() -> i64:
L_ENTRY:
    name = alloc 15
    src = &TSC_THREADS_ENV
    cp = call @memcpy(&name, &src, 14)
    !cp
    !src
    endp = ptr_add name, 14
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    env = call @getenv(&name)
    !name
    hasenv = ne env, 0
    br hasenv -> L_PARSE, L_SYSCONF0
L_PARSE:
    !hasenv
    val_slot = stack_alloc 8
    store val_slot+0, 0 as i64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_PLOOP
L_PLOOP:
    i = load i_slot+0 as u64
    pp = ptr_add env, i
    ch = load pp+0 as u8
    !pp
    chu = zext ch as u64
    !ch
    isdig = uge chu, 48
    br isdig -> L_DIGCHK, L_PDONE
L_DIGCHK:
    !isdig
    isdig2 = ule chu, 57
    br isdig2 -> L_DIG, L_PDONE2
L_DIG:
    !isdig2
    d = sub chu, 48
    !chu
    val = load val_slot+0 as i64
    v10 = mul val, 10
    !val
    di = bitcast d as i64
    !d
    nval = add v10, di
    !v10
    !di
    store val_slot+0, nval as i64
    !nval
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_PLOOP
L_PDONE:
    !isdig
    !chu
    jmp L_PFIN
L_PDONE2:
    !isdig2
    !chu
    jmp L_PFIN
L_PFIN:
    !i
    !env
    v = load val_slot+0 as i64
    vpos = sgt v, 0
    br vpos -> L_VCAP, L_SYSCONF2
L_VCAP:
    !vpos
    vbig = sgt v, 8
    br vbig -> L_V8, L_VRET
L_V8:
    !vbig
    !v
    return 8
L_VRET:
    !vbig
    return v
L_SYSCONF2:
    !vpos
    !v
    jmp L_SYSCONF
L_SYSCONF0:
    !hasenv
    !env
    jmp L_SYSCONF
L_SYSCONF:
    ncpu = call @sysconf(84)
    big = sgt ncpu, 8
    br big -> L_CAP8, L_CHKCPU
L_CAP8:
    !big
    !ncpu
    return 8
L_CHKCPU:
    !big
    pos = sgt ncpu, 1
    br pos -> L_RET, L_ONE
L_RET:
    !pos
    return ncpu
L_ONE:
    !pos
    !ncpu
    return 1

@const TSC_THREADS_ENV = utf8:"SAGREP_THREADS"

'''
rep('@__ts_host_grep_buf(data: ptr', threads_fn + '@__ts_host_grep_buf_core(data: ptr')
rep('flags: i64, state: ptr) -> i64:\nL_ENTRY:\n    plen = load pat+0 as u64',
    'flags: i64, state: ptr, lno_base: u64, bin_known: i64, emit_final: i64) -> i64:\nL_ENTRY:\n    plen = load pat+0 as u64')
rep('    store lno_slot+0, 1 as u64', '    store lno_slot+0, lno_base as u64')
rep('''    nul = call @memchr(&data, 0, dlen)
    isbin = ne nul, 0
    !nul
    br isbin -> L_SETBIN, L_SCAN
L_SETBIN:
    store bin_slot+0, 1 as i64
    jmp L_SCAN
L_SCAN:
    !isbin''',
'''    bink = sge bin_known, 0
    br bink -> L_BINUSE, L_BINSCAN
L_BINUSE:
    !bink
    store bin_slot+0, bin_known as i64
    jmp L_SCAN
L_BINSCAN:
    !bink
    nul = call @memchr(&data, 0, dlen)
    isbin = ne nul, 0
    !nul
    br isbin -> L_SETBIN, L_SCAN2
L_SETBIN:
    store bin_slot+0, 1 as i64
    !isbin
    jmp L_SCAN
L_SCAN2:
    !isbin
    jmp L_SCAN
L_SCAN:''')
rep('''L_DONE:
    cnt3 = load cnt_slot+0 as i64
    iscount2 = and flags, 2''',
'''L_DONE:
    cnt3 = load cnt_slot+0 as i64
    doemit = ne emit_final, 0
    br doemit -> L_EMITGO, L_NOEMIT
L_NOEMIT:
    !doemit
    jmp L_FLUSH2
L_EMITGO:
    !doemit
    iscount2 = and flags, 2''')
rep('''    !state
    !plen
    !patbody
    return cnt3''',
'''    !state
    !plen
    !patbody
    !lno_base
    !bin_known
    !emit_final
    return cnt3''')

# ---- range worker + par + wrapper, inserted before grep_fd ----
range_fns = r'''
@__ts_host_range_worker(shared: ptr) -> i32:
L_ENTRY:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    wid = load shared+104 as u64
    nwid = add wid, 1
    store shared+104, nwid as u64
    !nwid
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    ranges = load shared+72 as ptr
    roff = mul wid, 16
    rp = ptr_add ranges, roff
    !roff
    start = load rp+0 as u64
    end = load rp+8 as u64
    !rp
    !ranges
    results = load shared+80 as ptr
    eoff = mul wid, 32
    ep = ptr_add results, eoff
    !eoff
    data = load shared+0 as ptr
    seg = ptr_add data, start
    seglen = sub end, start
    phase = load shared+64 as i64
    isphase0 = eq phase, 0
    br isphase0 -> L_PHASE0, L_PHASE1
L_PHASE0:
    !isphase0
    !phase
    nul = call @memchr(&seg, 0, seglen)
    isbin = ne nul, 0
    !nul
    br isbin -> L_SETBIN, L_NLCHK
L_SETBIN:
    store ep+8, 1 as i64
    jmp L_NLCHK2
L_NLCHK:
    jmp L_NLCHK2
L_NLCHK2:
    !isbin
    flags = load shared+48 as i64
    isn = and flags, 1
    !flags
    br isn -> L_NLCOUNT, L_P0DONE0
L_NLCOUNT:
    !isn
    scan_slot = stack_alloc 8
    store scan_slot+0, 0 as u64
    nl_slot = stack_alloc 8
    store nl_slot+0, 0 as u64
    jmp L_NLLOOP
L_NLLOOP:
    scan = load scan_slot+0 as u64
    more = ult scan, seglen
    br more -> L_NLFIND, L_NLDONE
L_NLFIND:
    !more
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
    !more
    !scan
    jmp L_NLSTORE
L_NLSTORE:
    nlc2 = load nl_slot+0 as u64
    store ep+16, nlc2 as u64
    !nlc2
    jmp L_P0DONE
L_P0DONE0:
    !isn
    jmp L_P0DONE
L_P0DONE:
    !seg
    !seglen
    !start
    !end
    !ep
    !results
    !data
    !wid
    !shared
    return 0
L_PHASE1:
    !isphase0
    !phase
    nw = load shared+56 as u64
    bin_slot = stack_alloc 8
    store bin_slot+0, 0 as i64
    lno_slot = stack_alloc 8
    store lno_slot+0, 1 as u64
    k_slot = stack_alloc 8
    store k_slot+0, 0 as u64
    jmp L_KLOOP
L_KLOOP:
    k = load k_slot+0 as u64
    kmore = ult k, nw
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
    klt = ult k, wid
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
    !nw
    state = alloc 40
    obuf = alloc 65536
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, 65536 as u64
    store state+24, 0 as u64
    store state+32, 1 as u64
    pathbody = load shared+88 as ptr
    pathlen = load shared+96 as u64
    pat = load shared+16 as ptr
    prefbody = load shared+24 as ptr
    preflen = load shared+32 as u64
    prefcolon = load shared+40 as i64
    flags2 = load shared+48 as i64
    lno_base = load lno_slot+0 as u64
    bin_known = load bin_slot+0 as i64
    cnt = call @__ts_host_grep_buf_core(seg, seglen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags2, state, lno_base, bin_known, 0)
    !lno_base
    !bin_known
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags2
    store ep+0, cnt as i64
    !cnt
    store ep+24, state as ptr
    !state
    !seg
    !seglen
    !start
    !end
    !ep
    !results
    !data
    !wid
    !shared
    return 0

@const TSC_RANGE_VT = vtable { call = @__ts_host_range_worker }

@ffi_wrapper __ts_host_range_spawn(shared: ptr) -> i32:
L_ENTRY:
    vt = &TSC_RANGE_VT
    f = load vt+0 as ptr
    !vt
    sf = assume_safe f
    h = call @pthread_spawn(*sf, *shared)
    !shared
    return h

@__ts_host_range_run(shared: ptr, nw: u64) -> void:
L_ENTRY:
    store shared+104, 0 as u64
    handles = alloc 64
    i_slot = stack_alloc 8
    store i_slot+0, 1 as u64
    jmp L_SLOOP
L_SLOOP:
    i = load i_slot+0 as u64
    smore = ult i, nw
    br smore -> L_SBODY, L_MAINWORK
L_SBODY:
    !smore
    h = call @__ts_host_range_spawn(shared)
    off = mul i, 8
    hp = ptr_add handles, off
    !off
    store hp+0, h as i32
    !hp
    !h
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_SLOOP
L_MAINWORK:
    !smore
    !i
    mw = call @__ts_host_range_worker(shared)
    !mw
    store i_slot+0, 1 as u64
    jmp L_JLOOP
L_JLOOP:
    j = load i_slot+0 as u64
    jmore = ult j, nw
    br jmore -> L_JBODY, L_DONE
L_JBODY:
    !jmore
    off2 = mul j, 8
    hp2 = ptr_add handles, off2
    !off2
    hh = load hp2+0 as i32
    !hp2
    out_slot = stack_alloc 8
    store out_slot+0, 0 as u64
    jst = call @sa_pthread_join(hh, *out_slot)
    !jst
    !hh
    nj = add j, 1
    store i_slot+0, nj as u64
    !nj
    !j
    jmp L_JLOOP
L_DONE:
    !jmore
    !j
    !handles
    !shared
    !nw
    return

@__ts_host_grep_buf_par(data: ptr, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr, nw: u64) -> i64:
L_ENTRY:
    rbytes = mul nw, 16
    ranges = alloc rbytes
    !rbytes
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_RLOOP
L_RLOOP:
    i = load i_slot+0 as u64
    more = ult i, nw
    br more -> L_RBODY, L_RDONE
L_RBODY:
    !more
    isfirst = eq i, 0
    br isfirst -> L_RFIRST, L_RALIGN
L_RFIRST:
    !isfirst
    startv = add 0, 0
    jmp L_RSTORE
L_RALIGN:
    !isfirst
    prod = mul dlen, i
    nominal = udiv prod, nw
    !prod
    past = uge nominal, dlen
    br past -> L_RPAST, L_RFIND
L_RPAST:
    !past
    !nominal
    startv = add dlen, 0
    jmp L_RSTORE
L_RFIND:
    !past
    np = ptr_add data, nominal
    rem = sub dlen, nominal
    !nominal
    nlp = call @memchr(&np, 10, rem)
    !rem
    hasnl = ne nlp, 0
    br hasnl -> L_RNL, L_RNONL
L_RNL:
    !hasnl
    nlpos = sub nlp, data
    !nlp
    !np
    startv = add nlpos, 1
    !nlpos
    jmp L_RSTORE
L_RNONL:
    !hasnl
    !nlp
    !np
    startv = add dlen, 0
    jmp L_RSTORE
L_RSTORE:
    off = mul i, 16
    rp = ptr_add ranges, off
    !off
    store rp+0, startv as u64
    !startv
    !rp
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_RLOOP
L_RDONE:
    !more
    !i
    store i_slot+0, 0 as u64
    jmp L_ELOOP
L_ELOOP:
    ei = load i_slot+0 as u64
    emore = ult ei, nw
    br emore -> L_EBODY, L_EDONE
L_EBODY:
    !emore
    eoff = mul ei, 16
    ep = ptr_add ranges, eoff
    !eoff
    last = sub nw, 1
    islast = eq ei, last
    !last
    br islast -> L_ELAST, L_ENEXT
L_ELAST:
    !islast
    store ep+8, dlen as u64
    jmp L_ENEXT2
L_ENEXT:
    !islast
    nei = add ei, 1
    noff = mul nei, 16
    !nei
    np2 = ptr_add ranges, noff
    !noff
    nstart = load np2+0 as u64
    !np2
    store ep+8, nstart as u64
    !nstart
    jmp L_ENEXT2
L_ENEXT2:
    !ep
    nei2 = add ei, 1
    store i_slot+0, nei2 as u64
    !nei2
    !ei
    jmp L_ELOOP
L_EDONE:
    !emore
    !ei
    ebytes = mul nw, 32
    results = alloc ebytes
    ms = call @memset(&results, 0, ebytes)
    !ebytes
    !ms
    shared = alloc 256
    ms2 = call @memset(&shared, 0, 256)
    !ms2
    store shared+0, data as ptr
    store shared+8, dlen as u64
    store shared+16, pat as ptr
    store shared+24, prefbody as ptr
    store shared+32, preflen as u64
    store shared+40, prefcolon as i64
    store shared+48, flags as i64
    store shared+56, nw as u64
    store shared+64, 0 as i64
    store shared+72, ranges as ptr
    store shared+80, results as ptr
    store shared+88, pathbody as ptr
    store shared+96, pathlen as u64
    call @__ts_host_range_run(shared, nw)
    store shared+64, 1 as i64
    call @__ts_host_range_run(shared, nw)
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64
    bin_slot = stack_alloc 8
    store bin_slot+0, 0 as i64
    store i_slot+0, 0 as u64
    jmp L_FLOOP
L_FLOOP:
    fi = load i_slot+0 as u64
    fmore = ult fi, nw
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
    fstate = load fp+24 as ptr
    !fp
    fbuf = load fstate+0 as ptr
    flen = load fstate+8 as u64
    call @__ts_host_out(state, fbuf, flen)
    !fbuf
    !flen
    !fstate
    nfi = add fi, 1
    store i_slot+0, nfi as u64
    !nfi
    !fi
    jmp L_FLOOP
L_FDONE:
    !fmore
    !fi
    call @__ts_host_out_maybe_flush(state)
    total = load tot_slot+0 as i64
    iscount = and flags, 2
    br iscount -> L_EMITC, L_CHKBIN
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
L_CHKBIN:
    !iscount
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
    w1 = call @write(2, &TSC_BIN_PRE, 12)
    !w1
    w2 = call @write(2, &pathbody, pathlen)
    !w2
    w3 = call @write(2, &TSC_BIN_POST, 9)
    !w3
    jmp L_RET
L_RET2:
    !binv
    jmp L_RET
L_RET3:
    !has
    jmp L_RET
L_RET:
    !ranges
    !results
    !shared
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
    !nw
    return total

@__ts_host_grep_buf(data: ptr, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> i64:
L_ENTRY:
    big = uge dlen, 4194304
    br big -> L_CHKL, L_SERIAL0
L_CHKL:
    !big
    isl = and flags, 8
    br isl -> L_SERIAL2, L_NW
L_NW:
    !isl
    nw0 = call @__ts_host_threads()
    nwpos = sgt nw0, 1
    br nwpos -> L_CAPNW, L_SERIAL3
L_CAPNW:
    !nwpos
    maxnw = udiv dlen, 2097152
    nw0u = bitcast nw0 as u64
    !nw0
    over = ugt nw0u, maxnw
    br over -> L_USENW2, L_USENW
L_USENW2:
    !over
    !nw0u
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, maxnw)
    !maxnw
    jmp L_RET
L_USENW:
    !over
    !maxnw
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, nw0u)
    !nw0u
    jmp L_RET
L_SERIAL3:
    !nwpos
    !nw0
    jmp L_SERIAL
L_SERIAL2:
    !isl
    jmp L_SERIAL
L_SERIAL0:
    !big
    jmp L_SERIAL
L_SERIAL:
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, -1, 1)
    jmp L_RET
L_RET:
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
    return r

'''
rep('@__ts_host_grep_fd(fd: i32', range_fns + '@__ts_host_grep_fd(fd: i32')

# walk: use threads() instead of sysconf block
rep('''    ncpu = call @sysconf(84)
    big = sgt ncpu, 8
    br big -> L_CAP8, L_CHKCPU
L_CAP8:
    !big
    !ncpu
    store nw_slot+0, 8 as u64
    jmp L_SPAWN
L_CHKCPU:
    !big
    pos = sgt ncpu, 1
    br pos -> L_SETCPU, L_SPAWN0
L_SETCPU:
    !pos
    ncpuu = bitcast ncpu as u64
    !ncpu
    store nw_slot+0, ncpuu as u64
    !ncpuu
    jmp L_SPAWN
L_SPAWN0:
    !pos
    !ncpu
    jmp L_SPAWN''',
'''    ncpu = call @__ts_host_threads()
    pos = sgt ncpu, 1
    br pos -> L_SETCPU, L_SPAWN0
L_SETCPU:
    !pos
    ncpuu = bitcast ncpu as u64
    !ncpu
    store nw_slot+0, ncpuu as u64
    !ncpuu
    jmp L_SPAWN
L_SPAWN0:
    !pos
    !ncpu
    jmp L_SPAWN''')

p.write_text(s)
print('patched', len(s))
