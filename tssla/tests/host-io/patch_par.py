import pathlib
p = pathlib.Path(__file__).parent / 'host_prelude.sa'
s = p.read_text()
def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, old[:100]
    s = s.replace(old, new, cnt)

rep('@import "sa_std/fs.sai"',
    '@import "sa_std/fs.sai"\n@import "sa_std/task/spawn/thread.sai"')
rep('@extern fstatat(dirfd: i32, &name: ptr, &buf: ptr, flags: i32) -> i32',
    '@extern fstatat(dirfd: i32, &name: ptr, &buf: ptr, flags: i32) -> i32\n'
    '@extern pthread_mutex_lock(&m: ptr) -> i32\n'
    '@extern pthread_mutex_unlock(&m: ptr) -> i32\n'
    '@extern memset(&d: ptr, c: i32, n: u64) -> ptr\n'
    '@extern sysconf(name: i32) -> i64')

out_new = r'''@__ts_host_out_flush(state: ptr) -> void:
L_ENTRY:
    buf = load state+0 as ptr
    len = load state+8 as u64
    iszero = eq len, 0
    br iszero -> L_SKIP, L_WRITE
L_SKIP:
    !iszero
    !buf
    !len
    !state
    return
L_WRITE:
    !iszero
    mutex = load state+24 as ptr
    hasmutex = ne mutex, 0
    br hasmutex -> L_LOCK, L_NOLOCK
L_LOCK:
    !hasmutex
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    w = call @write(1, &buf, len)
    !w
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    jmp L_FDONE
L_NOLOCK:
    !hasmutex
    !mutex
    w2 = call @write(1, &buf, len)
    !w2
    jmp L_FDONE
L_FDONE:
    !buf
    !len
    store state+8, 0 as u64
    !state
    return

@__ts_host_out_maybe_flush(state: ptr) -> void:
L_ENTRY:
    len = load state+8 as u64
    big = ugt len, 4194304
    !len
    br big -> L_DO, L_SKIP2
L_DO:
    !big
    call @__ts_host_out_flush(state)
    !state
    return
L_SKIP2:
    !big
    !state
    return

@__ts_host_out(state: ptr, src: ptr, len: u64) -> void:
L_ENTRY:
    curlen = load state+8 as u64
    need = add curlen, len
    dyn = load state+32 as u64
    isdyn = ne dyn, 0
    !dyn
    br isdyn -> L_DYN, L_OLD
L_DYN:
    !isdyn
    cap = load state+16 as u64
    fits = ule need, cap
    br fits -> L_APP0, L_GROW
L_GROW:
    !fits
    ncap = mul cap, 2
    !cap
    enough = uge ncap, need
    br enough -> L_GROWGO, L_GROWNEED
L_GROWNEED:
    !enough
    !ncap
    ncap2 = add need, 0
    jmp L_GROWGO2
L_GROWGO:
    !enough
    ncap2 = add ncap, 0
    !ncap
    jmp L_GROWGO2
L_GROWGO2:
    nbuf = alloc ncap2
    store state+16, ncap2 as u64
    !ncap2
    obuf = load state+0 as ptr
    cp0 = call @memcpy(&nbuf, &obuf, curlen)
    !cp0
    !obuf
    store state+0, nbuf as ptr
    !nbuf
    jmp L_APPD
L_APP0:
    !fits
    jmp L_APPD
L_OLD:
    !isdyn
    big = ugt need, 8192
    br big -> L_FLUSH, L_APP1
L_FLUSH:
    call @__ts_host_out_flush(state)
    huge = ugt len, 8192
    br huge -> L_DIRECT, L_APP2
L_DIRECT:
    !huge
    !big
    w = call @write(1, &src, len)
    !w
    !state
    !src
    !len
    !curlen
    !need
    return
L_APP2:
    !huge
    !big
    jmp L_APP
L_APP1:
    !big
    jmp L_APP
L_APPD:
    curlen3 = load state+8 as u64
    buf3 = load state+0 as ptr
    dst3 = ptr_add buf3, curlen3
    cp3 = call @memcpy(&dst3, &src, len)
    !cp3
    !dst3
    !buf3
    newlen3 = add curlen3, len
    store state+8, newlen3 as u64
    !newlen3
    !curlen3
    !state
    !src
    !len
    !curlen
    !need
    return
L_APP:
    curlen2 = load state+8 as u64
    buf = load state+0 as ptr
    dst = ptr_add buf, curlen2
    cp = call @memcpy(&dst, &src, len)
    !cp
    !dst
    !buf
    newlen = add curlen2, len
    store state+8, newlen as u64
    !newlen
    !curlen2
    !state
    !src
    !len
    !curlen
    !need
    return

'''
i0 = s.index('@__ts_host_out_flush(state: ptr)')
i1 = s.index('@__ts_host_out_num(state: ptr')
s = s[:i0] + out_new + s[i1:]
# serial state allocs gain mutex/dyn zero fields
s = s.replace('    state = stack_alloc 24\n', '    state = stack_alloc 40\n')
s = s.replace('    store state+16, 8192 as u64\n',
              '    store state+16, 8192 as u64\n    store state+24, 0 as u64\n    store state+32, 0 as u64\n')
# file-boundary flush in walk_rec (only occurrence in original text)
rep('L_ADD:\n    total = load total_slot+0 as i64',
    'L_ADD:\n    call @__ts_host_out_maybe_flush(state)\n    total = load total_slot+0 as i64')

worker = r'''
@__ts_host_par_worker(shared: ptr) -> i32:
L_ENTRY:
    mutex = ptr_add shared, 64
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    wid = load shared+56 as u64
    nwid = add wid, 1
    store shared+56, nwid as u64
    !nwid
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    disp = alloc 65536
    state = alloc 40
    obuf = alloc 65536
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, 65536 as u64
    wmutex = ptr_add shared, 64
    store state+24, wmutex as ptr
    !wmutex
    store state+32, 1 as u64
    readbuf = alloc 262144
    total_slot = stack_alloc 8
    store total_slot+0, 0 as i64
    jmp L_LOOP
L_LOOP:
    mutex2 = ptr_add shared, 64
    lk2 = call @pthread_mutex_lock(&mutex2)
    !lk2
    idx = load shared+16 as u64
    count = load shared+8 as u64
    more = ult idx, count
    br more -> L_CLAIM, L_NOMORE
L_CLAIM:
    !more
    nidx = add idx, 1
    store shared+16, nidx as u64
    !nidx
    ul2 = call @pthread_mutex_unlock(&mutex2)
    !ul2
    !mutex2
    !count
    jmp L_WORK
L_NOMORE:
    !more
    !idx
    !count
    ul3 = call @pthread_mutex_unlock(&mutex2)
    !ul3
    !mutex2
    jmp L_DONE
L_WORK:
    shards = load shared+0 as ptr
    off = mul idx, 8
    sp = ptr_add shards, off
    !off
    shard = load sp+0 as ptr
    !sp
    !shards
    !idx
    kind = load shard+0 as u64
    slen = load shard+8 as u64
    sbody = ptr_add shard, 16
    cp = call @memcpy(&disp, &sbody, slen)
    !cp
    !sbody
    endp = ptr_add disp, slen
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    pat = load shared+24 as ptr
    flags = load shared+32 as i64
    mode = load shared+40 as i64
    isdir = eq kind, 2
    br isdir -> L_DIR, L_FILE
L_DIR:
    !isdir
    !kind
    dir = call @opendir(&disp)
    isnull = eq dir, 0
    br isnull -> L_DIRERR, L_DIRGO
L_DIRERR:
    !isnull
    !dir
    !slen
    !shard
    !pat
    !flags
    !mode
    sub = add 0, -1
    jmp L_ADD
L_DIRGO:
    !isnull
    dfd = call @dirfd(dir)
    sub = call @__ts_host_walk_rec(dir, dfd, disp, slen, pat, flags, mode, state, readbuf)
    !dir
    !dfd
    !slen
    !shard
    !pat
    !flags
    !mode
    jmp L_ADD
L_FILE:
    !isdir
    !kind
    isfiles = eq mode, 1
    br isfiles -> L_PRINT, L_GREP
L_PRINT:
    !isfiles
    !mode
    !pat
    !flags
    call @__ts_host_out(state, disp, slen)
    call @__ts_host_out(state, &TSC_NL, 1)
    !slen
    !shard
    sub = add 1, 0
    jmp L_ADD
L_GREP:
    !isfiles
    !mode
    fd = call @open(&disp, 0)
    okfd = sge fd, 0
    br okfd -> L_GREPGO, L_GREPERR
L_GREPERR:
    !okfd
    !fd
    !slen
    !shard
    !pat
    !flags
    sub = add 0, -1
    jmp L_ADD
L_GREPGO:
    !okfd
    isl = and flags, 8
    islv = ne isl, 0
    !isl
    br islv -> L_NOCOLON, L_COLON
L_NOCOLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, slen, pat, disp, slen, 0, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_COLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, slen, pat, disp, slen, 1, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_GREPDONE:
    cl = call @close(fd)
    !cl
    !fd
    !slen
    !shard
    !pat
    !flags
    jmp L_ADD
L_ADD:
    total = load total_slot+0 as i64
    subneg = slt sub, 0
    br subneg -> L_ADDERR, L_ADDPOS
L_ADDERR:
    !subneg
    ntotal = sub total, 1000000000
    store total_slot+0, ntotal as i64
    !ntotal
    !total
    !sub
    jmp L_LOOP
L_ADDPOS:
    !subneg
    ntotal2 = add total, sub
    store total_slot+0, ntotal2 as i64
    !ntotal2
    !total
    !sub
    jmp L_LOOP
L_DONE:
    call @__ts_host_out_flush(state)
    !state
    !disp
    !readbuf
    results = load shared+48 as ptr
    roff = mul wid, 8
    rp = ptr_add results, roff
    !roff
    total2 = load total_slot+0 as i64
    store rp+0, total2 as i64
    !total2
    !rp
    !results
    !wid
    !shared
    return 0

@const TSC_PAR_VT = vtable { call = @__ts_host_par_worker }

@ffi_wrapper __ts_host_par_spawn(shared: ptr) -> i32:
L_ENTRY:
    vt = &TSC_PAR_VT
    f = load vt+0 as ptr
    !vt
    sf = assume_safe f
    h = call @pthread_spawn(*sf, *shared)
    !shared
    return h

'''

walk = r'''@__ts_host_walk(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64) -> i64:
L_ENTRY:
    dlen = load display+0 as u64
    toobig = ugt dlen, 65535
    br toobig -> L_SLOWTOP, L_GO
L_SLOWTOP:
    !toobig
    !dlen
    r0 = call @__ts_host_walk_slow(path, display, pat, flags, mode)
    !path
    !display
    !pat
    !flags
    !mode
    return r0
L_GO:
    !toobig
    plen = load path+0 as u64
    csz = add plen, 1
    cpath = alloc csz
    !csz
    pbody = ptr_add path, 8
    cp = call @memcpy(&cpath, &pbody, plen)
    !cp
    !pbody
    endp = ptr_add cpath, plen
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    !plen
    dir = call @opendir(&cpath)
    !cpath
    isnull = eq dir, 0
    br isnull -> L_ERR, L_OPEN
L_ERR:
    !isnull
    !dir
    !dlen
    !path
    !display
    !pat
    !flags
    !mode
    return -1
L_OPEN:
    !isnull
    dfd = call @dirfd(dir)
    arr_slot = stack_alloc 8
    arr0 = alloc 512
    store arr_slot+0, arr0 as ptr
    !arr0
    cap_slot = stack_alloc 8
    store cap_slot+0, 64 as u64
    cnt_slot = stack_alloc 8
    store cnt_slot+0, 0 as u64
    jmp L_CLOOP
L_CLOOP:
    ent = call @readdir(dir)
    enull = eq ent, 0
    br enull -> L_CDONE, L_CBODY
L_CBODY:
    !enull
    name = ptr_add ent, 19
    c0 = load name+0 as u8
    isdot = eq c0, 46
    !c0
    br isdot -> L_DOTCHK, L_NOTDOT
L_DOTCHK:
    !isdot
    p1 = ptr_add name, 1
    c1 = load p1+0 as u8
    !p1
    isend = eq c1, 0
    br isend -> L_SKIPDOT, L_DOT2
L_DOT2:
    !isend
    isdot2 = eq c1, 46
    !c1
    br isdot2 -> L_DOTCHK2, L_NOTDOT2
L_DOTCHK2:
    !isdot2
    p2 = ptr_add name, 2
    c2 = load p2+0 as u8
    !p2
    isend2 = eq c2, 0
    !c2
    br isend2 -> L_SKIPDOT2, L_NOTDOT3
L_SKIPDOT:
    !isend
    !c1
    !name
    !ent
    jmp L_CLOOP
L_SKIPDOT2:
    !isend2
    !name
    !ent
    jmp L_CLOOP
L_NOTDOT:
    !isdot
    jmp L_ENTRYGO
L_NOTDOT2:
    !isdot2
    jmp L_ENTRYGO
L_NOTDOT3:
    !isend2
    jmp L_ENTRYGO
L_ENTRYGO:
    nlen = call @strlen(&name)
    dt8 = load ent+18 as u8
    dt = zext dt8 as u64
    !dt8
    kind_slot = stack_alloc 8
    isdir = eq dt, 4
    br isdir -> L_SETDIR, L_CHKREG
L_SETDIR:
    !isdir
    store kind_slot+0, 2 as u64
    jmp L_KIND
L_CHKREG:
    !isdir
    isreg = eq dt, 8
    br isreg -> L_SETREG, L_CHKUNK
L_SETREG:
    !isreg
    store kind_slot+0, 1 as u64
    jmp L_KIND
L_CHKUNK:
    !isreg
    isunk = eq dt, 0
    br isunk -> L_STATUNK, L_SETSKIP
L_SETSKIP:
    !isunk
    store kind_slot+0, 0 as u64
    jmp L_KIND
L_STATUNK:
    !isunk
    statbuf = stack_alloc 144
    st = call @fstatat(dfd, &name, &statbuf, 256)
    okst = eq st, 0
    !st
    br okst -> L_STATOK, L_STATBAD
L_STATBAD:
    !okst
    store kind_slot+0, 0 as u64
    jmp L_KIND
L_STATOK:
    !okst
    mode32 = load statbuf+24 as u32
    modev = zext mode32 as u64
    !mode32
    fmt = and modev, 61440
    !modev
    fdir = eq fmt, 16384
    br fdir -> L_SETDIR2, L_CHKFREG
L_SETDIR2:
    !fdir
    !fmt
    store kind_slot+0, 2 as u64
    jmp L_KIND
L_CHKFREG:
    !fdir
    freg = eq fmt, 32768
    !fmt
    br freg -> L_SETREG2, L_SETSKIP2
L_SETREG2:
    !freg
    store kind_slot+0, 1 as u64
    jmp L_KIND
L_SETSKIP2:
    !freg
    store kind_slot+0, 0 as u64
    jmp L_KIND
L_KIND:
    !dt
    kind = load kind_slot+0 as u64
    kzero = eq kind, 0
    br kzero -> L_SKIPENT, L_SHARD
L_SKIPENT:
    !kzero
    !kind
    !name
    !nlen
    !ent
    jmp L_CLOOP
L_SHARD:
    !kzero
    dbody = ptr_add display, 8
    lastpos = sub dlen, 1
    lp = ptr_add dbody, lastpos
    !lastpos
    lastch = load lp+0 as u8
    !lp
    hasslash = eq lastch, 47
    !lastch
    br hasslash -> L_NOSLASH, L_SLASH
L_SLASH:
    !hasslash
    slen = add dlen, nlen
    slen2 = add slen, 1
    !slen
    jmp L_ALLOC
L_NOSLASH:
    !hasslash
    slen2 = add dlen, nlen
    jmp L_ALLOC
L_ALLOC:
    asz = add slen2, 17
    shard = alloc asz
    !asz
    store shard+0, kind as u64
    !kind
    store shard+8, slen2 as u64
    sbody = ptr_add shard, 16
    cp2 = call @memcpy(&sbody, &dbody, dlen)
    !cp2
    !dbody
    wpos_slot = stack_alloc 8
    store wpos_slot+0, dlen as u64
    needslash = ugt slen2, dlen
    br needslash -> L_CHKSLASH, L_COPYNAME0
L_CHKSLASH:
    !needslash
    extra = sub slen2, dlen
    hassep = ugt extra, nlen
    !extra
    br hassep -> L_ADDSEP, L_COPYNAME1
L_ADDSEP:
    !hassep
    spp = ptr_add sbody, dlen
    slash8 = trunc 47 as u8
    store spp+0, slash8 as u8
    !slash8
    !spp
    wpos1 = add dlen, 1
    store wpos_slot+0, wpos1 as u64
    !wpos1
    jmp L_COPYNAME
L_COPYNAME0:
    !needslash
    jmp L_COPYNAME
L_COPYNAME1:
    !hassep
    jmp L_COPYNAME
L_COPYNAME:
    wpos = load wpos_slot+0 as u64
    dst = ptr_add sbody, wpos
    !wpos
    cp3 = call @memcpy(&dst, &name, nlen)
    !cp3
    !dst
    !name
    !nlen
    !ent
    endp2 = ptr_add sbody, slen2
    z82 = trunc 0 as u8
    store endp2+0, z82 as u8
    !z82
    !endp2
    !sbody
    !slen2
    cnt = load cnt_slot+0 as u64
    cap = load cap_slot+0 as u64
    full = uge cnt, cap
    br full -> L_GROW, L_STORE
L_GROW:
    ncap = mul cap, 2
    nbytes = mul ncap, 8
    narr = alloc nbytes
    !nbytes
    store cap_slot+0, ncap as u64
    !ncap
    !cap
    oarr = load arr_slot+0 as ptr
    bytes = mul cnt, 8
    cp4 = call @memcpy(&narr, &oarr, bytes)
    !cp4
    !bytes
    !oarr
    store arr_slot+0, narr as ptr
    !narr
    jmp L_STORE
L_STORE:
    !full
    !cap
    arr = load arr_slot+0 as ptr
    off = mul cnt, 8
    slotp = ptr_add arr, off
    !off
    store slotp+0, shard as ptr
    !slotp
    !arr
    !shard
    ncnt = add cnt, 1
    store cnt_slot+0, ncnt as u64
    !ncnt
    !cnt
    jmp L_CLOOP
L_CDONE:
    !enull
    !ent
    cd = call @closedir(dir)
    !cd
    !dir
    !dfd
    !dlen
    count = load cnt_slot+0 as u64
    iszero = eq count, 0
    br iszero -> L_EMPTY, L_SHARED
L_EMPTY:
    !iszero
    !count
    !path
    !display
    !pat
    !flags
    !mode
    return 0
L_SHARED:
    !iszero
    shared = alloc 192
    ms = call @memset(&shared, 0, 192)
    !ms
    arr2 = load arr_slot+0 as ptr
    store shared+0, arr2 as ptr
    !arr2
    store shared+8, count as u64
    store shared+24, pat as ptr
    store shared+32, flags as i64
    store shared+40, mode as i64
    results = alloc 64
    ms2 = call @memset(&results, 0, 64)
    !ms2
    store shared+48, results as ptr
    !results
    nw_slot = stack_alloc 8
    store nw_slot+0, 1 as u64
    thr_slot = stack_alloc 8
    store thr_slot+0, 8 as u64
    isfiles2 = eq mode, 1
    br isfiles2 -> L_FILETHR, L_MANYCHK
L_FILETHR:
    !isfiles2
    store thr_slot+0, 256 as u64
    jmp L_MANYCHK2
L_MANYCHK:
    !isfiles2
    jmp L_MANYCHK2
L_MANYCHK2:
    thr = load thr_slot+0 as u64
    many = uge count, thr
    !thr
    br many -> L_NCPU, L_SPAWN1
L_NCPU:
    !many
    ncpu = call @sysconf(84)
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
    jmp L_SPAWN
L_SPAWN1:
    !many
    jmp L_SPAWN
L_SPAWN:
    !count
    handles = alloc 64
    i_slot = stack_alloc 8
    store i_slot+0, 1 as u64
    jmp L_SLOOP
L_SLOOP:
    i = load i_slot+0 as u64
    nw = load nw_slot+0 as u64
    smore = ult i, nw
    !nw
    br smore -> L_SBODY, L_MAINWORK
L_SBODY:
    !smore
    h = call @__ts_host_par_spawn(shared)
    off2 = mul i, 8
    hp = ptr_add handles, off2
    !off2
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
    mw = call @__ts_host_par_worker(shared)
    !mw
    store i_slot+0, 1 as u64
    jmp L_JLOOP
L_JLOOP:
    j = load i_slot+0 as u64
    nw2 = load nw_slot+0 as u64
    jmore = ult j, nw2
    !nw2
    br jmore -> L_JBODY, L_SUM
L_JBODY:
    !jmore
    off3 = mul j, 8
    hp2 = ptr_add handles, off3
    !off3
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
L_SUM:
    !jmore
    !j
    !handles
    res = load shared+48 as ptr
    tot_slot = stack_alloc 8
    store tot_slot+0, 0 as i64
    k_slot = stack_alloc 8
    store k_slot+0, 0 as u64
    jmp L_SUMLOOP
L_SUMLOOP:
    k = load k_slot+0 as u64
    kmore = ult k, 8
    br kmore -> L_SUMBODY, L_SUMDONE
L_SUMBODY:
    !kmore
    off4 = mul k, 8
    rp = ptr_add res, off4
    !off4
    rv = load rp+0 as i64
    !rp
    tot = load tot_slot+0 as i64
    ntot = add tot, rv
    !tot
    !rv
    store tot_slot+0, ntot as i64
    !ntot
    nk = add k, 1
    store k_slot+0, nk as u64
    !nk
    !k
    jmp L_SUMLOOP
L_SUMDONE:
    !kmore
    !k
    !res
    !shared
    !path
    !display
    !pat
    !flags
    !mode
    r = load tot_slot+0 as i64
    return r
'''

idx = s.index('@__ts_host_walk(path: ptr')
s = s[:idx] + worker + walk
p.write_text(s)
print('patched', len(s))
