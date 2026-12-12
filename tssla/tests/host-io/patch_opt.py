import pathlib, re, sys
p = pathlib.Path(__file__).parent / 'host_prelude.sa'
s = p.read_text()
def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, old[:80]
    s = s.replace(old, new, cnt)

rep('@extern munmap(addr: ptr, len: u64) -> i32\n',
    '@extern munmap(addr: ptr, len: u64) -> i32\n'
    '@extern opendir(&path: ptr) -> ptr\n'
    '@extern fdopendir(fd: i32) -> ptr\n'
    '@extern readdir(dir: ptr) -> ptr\n'
    '@extern closedir(dir: ptr) -> i32\n'
    '@extern dirfd(dir: ptr) -> i32\n'
    '@extern openat(dirfd: i32, &name: ptr, flags: i32) -> i32\n'
    '@extern read(fd: i32, &buf: ptr, n: u64) -> i64\n'
    '@extern strlen(&s: ptr) -> u64\n'
    '@extern fstatat(dirfd: i32, &name: ptr, &buf: ptr, flags: i32) -> i32\n')

# out_flush: skip zero-length write
rep('''@__ts_host_out_flush(state: ptr) -> void:
L_ENTRY:
    buf = load state+0 as ptr
    len = load state+8 as u64
    w = call @write(1, &buf, len)
    !w
    !buf
    !len
    store state+8, 0 as u64
    !state
    return
''','''@__ts_host_out_flush(state: ptr) -> void:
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
    w = call @write(1, &buf, len)
    !w
    !buf
    !len
    store state+8, 0 as u64
    !state
    return
''')

# grep_buf signature + state removal
rep('@__ts_host_grep_buf(data: ptr, dlen: u64, path: ptr, pat: ptr, prefix: ptr, flags: i64) -> i64:',
    '@__ts_host_grep_buf(data: ptr, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> i64:')
rep('''    plen = load pat+0 as u64
    patbody = ptr_add pat, 8
    prefbody = ptr_add prefix, 8
    preflen = load prefix+0 as u64
    state = stack_alloc 24
    obuf = stack_alloc 8192
    store state+0, obuf as ptr
    store state+8, 0 as u64
    store state+16, 8192 as u64
''','''    plen = load pat+0 as u64
    patbody = ptr_add pat, 8
''')
# EMIT colon
rep('''L_EMIT2:
    !binflag
    call @__ts_host_out(state, prefbody, preflen)
    isn2 = and flags, 1
''','''L_EMIT2:
    !binflag
    call @__ts_host_out(state, prefbody, preflen)
    pc = ne prefcolon, 0
    br pc -> L_EMITCOL, L_EMITNOCOL
L_EMITCOL:
    !pc
    call @__ts_host_out(state, &TSC_COLON, 1)
    jmp L_EMITNCHK
L_EMITNOCOL:
    !pc
    jmp L_EMITNCHK
L_EMITNCHK:
    isn2 = and flags, 1
''')
# EMITC colon
rep('''L_EMITC:
    !iscount2
    call @__ts_host_out(state, prefbody, preflen)
    cntu = bitcast cnt3 as u64
''','''L_EMITC:
    !iscount2
    call @__ts_host_out(state, prefbody, preflen)
    pc2 = ne prefcolon, 0
    br pc2 -> L_EMITCCOL, L_EMITCNOCOL
L_EMITCCOL:
    !pc2
    call @__ts_host_out(state, &TSC_COLON, 1)
    jmp L_EMITCNUM
L_EMITCNOCOL:
    !pc2
    jmp L_EMITCNUM
L_EMITCNUM:
    cntu = bitcast cnt3 as u64
''')
# BINMSG path raw
rep('''    w1 = call @write(2, &TSC_BIN_PRE, 12)
    !w1
    pathlen = load path+0 as u64
    pathbody = ptr_add path, 8
    w2 = call @write(2, &pathbody, pathlen)
    !w2
    !pathbody
    !pathlen
''','''    w1 = call @write(2, &TSC_BIN_PRE, 12)
    !w1
    w2 = call @write(2, &pathbody, pathlen)
    !w2
''')
# FLUSH2: no per-file flush, releases
rep('''L_FLUSH2:
    call @__ts_host_out_flush(state)
    !data
    !dlen
    !path
    !pat
    !prefix
    !flags
    !plen
    !patbody
    !prefbody
    !preflen
    return cnt3
''','''L_FLUSH2:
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
    return cnt3
''')

# Replace host_grep entirely with grep_fd + wrapper
start = s.index('@__ts_host_grep(path: ptr')
end = s.index('@__ts_host_grep_stdin')
new_grep = r'''@__ts_host_grep_fd(fd: i32, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr, readbuf: ptr, readcap: u64) -> i64:
L_ENTRY:
    total_slot = stack_alloc 8
    store total_slot+0, 0 as u64
    buf_slot = stack_alloc 8
    store buf_slot+0, readbuf as ptr
    cap_slot = stack_alloc 8
    store cap_slot+0, readcap as u64
    jmp L_RLOOP
L_RLOOP:
    total = load total_slot+0 as u64
    cap = load cap_slot+0 as u64
    full = uge total, cap
    br full -> L_FULL, L_RREAD
L_FULL:
    !full
    !total
    statbuf = stack_alloc 144
    st = call @fstat(fd, &statbuf)
    !st
    fsize = load statbuf+48 as u64
    mode32 = load statbuf+24 as u32
    mode = zext mode32 as u64
    !mode32
    fmt = and mode, 61440
    !mode
    isreg = eq fmt, 32768
    !fmt
    br isreg -> L_FULLREG, L_GROW
L_FULLREG:
    !isreg
    bigger = ugt fsize, cap
    !cap
    br bigger -> L_MMAP, L_GROW2
L_MMAP:
    !bigger
    mapped = call @mmap(0, fsize, 1, 2, fd, 0)
    mapok = ne mapped, -1
    br mapok -> L_SCANM, L_MAPERR
L_MAPERR:
    !mapok
    !mapped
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
    return -1
L_SCANM:
    !mapok
    r = call @__ts_host_grep_buf(mapped, fsize, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    um = call @munmap(mapped, fsize)
    !um
    !mapped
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
    return r
L_GROW:
    !isreg
    !fsize
    jmp L_GROWGO
L_GROW2:
    !bigger
    !fsize
    jmp L_GROWGO
L_GROWGO:
    ncap = mul cap, 2
    nbuf = alloc ncap
    store cap_slot+0, ncap as u64
    !ncap
    !cap
    obuf = load buf_slot+0 as ptr
    tot2 = load total_slot+0 as u64
    cp = call @memcpy(&nbuf, &obuf, tot2)
    !cp
    !obuf
    !tot2
    store buf_slot+0, nbuf as ptr
    !nbuf
    jmp L_RLOOP
L_RREAD:
    !full
    buf = load buf_slot+0 as ptr
    dst = ptr_add buf, total
    room = sub cap, total
    n = call @read(fd, &dst, room)
    !dst
    !buf
    !cap
    got = sgt n, 0
    br got -> L_RADD, L_REOF
L_RADD:
    !got
    nu = bitcast n as u64
    !n
    short = ult nu, room
    !room
    ntotal = add total, nu
    !nu
    !total
    store total_slot+0, ntotal as u64
    !ntotal
    br short -> L_RDONE2, L_RLOOP2
L_RLOOP2:
    !short
    jmp L_RLOOP
L_RDONE2:
    !short
    jmp L_RDONE
L_REOF:
    !got
    !n
    !room
    !total
    jmp L_RDONE
L_RDONE:
    finbuf = load buf_slot+0 as ptr
    finlen = load total_slot+0 as u64
    r2 = call @__ts_host_grep_buf(finbuf, finlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !finbuf
    !finlen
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
    return r2

@__ts_host_grep(path: ptr, pat: ptr, prefix: ptr, flags: i64) -> i64:
L_ENTRY:
    plen = load path+0 as u64
    csz = add plen, 1
    cpath = alloc csz
    !csz
    body = ptr_add path, 8
    cp = call @memcpy(&cpath, &body, plen)
    !cp
    endp = ptr_add cpath, plen
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    fd = call @open(&cpath, 0)
    !cpath
    okfd = sge fd, 0
    br okfd -> L_GO, L_ERR
L_ERR:
    !okfd
    !fd
    !body
    !plen
    !path
    !pat
    !prefix
    !flags
    return -1
L_GO:
    !okfd
    state = stack_alloc 24
    obuf = stack_alloc 8192
    store state+0, obuf as ptr
    store state+8, 0 as u64
    store state+16, 8192 as u64
    readbuf = alloc 262144
    prefbody = ptr_add prefix, 8
    preflen = load prefix+0 as u64
    r = call @__ts_host_grep_fd(fd, body, plen, pat, prefbody, preflen, 0, flags, state, readbuf, 262144)
    !prefbody
    !preflen
    !readbuf
    cl = call @close(fd)
    !cl
    !fd
    call @__ts_host_out_flush(state)
    !body
    !plen
    !path
    !pat
    !prefix
    !flags
    return r

'''
s = s[:start] + new_grep + s[end:]

# stdin caller
rep('''    finbuf = load buf_slot+0 as ptr
    finlen = load len_slot+0 as u64
    stdpath = call @__ts_str_const(TSC_STDIN_NAME, 16)
    r = call @__ts_host_grep_buf(finbuf, finlen, stdpath, pat, prefix, flags)
    !finbuf
    !finlen
    !stdpath
''','''    finbuf = load buf_slot+0 as ptr
    finlen = load len_slot+0 as u64
    state = stack_alloc 24
    obuf = stack_alloc 8192
    store state+0, obuf as ptr
    store state+8, 0 as u64
    store state+16, 8192 as u64
    prefbody = ptr_add prefix, 8
    preflen = load prefix+0 as u64
    r = call @__ts_host_grep_buf(finbuf, finlen, &TSC_STDIN_NAME, 16, pat, prefbody, preflen, 0, flags, state)
    !prefbody
    !preflen
    call @__ts_host_out_flush(state)
    !finbuf
    !finlen
''')

# rename old walk to slow (overflow fallback), keep join helpers
rep('@__ts_host_walk(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64) -> i64:',
    '@__ts_host_walk_slow(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64) -> i64:')
s = s.replace('sub = call @__ts_host_walk(child, childdisp, pat, flags, mode)',
              'sub = call @__ts_host_walk_slow(child, childdisp, pat, flags, mode)')

# append new walk_rec + walk at end
s += r'''
@__ts_host_walk_rec(dir: ptr, dfd: i32, disp: ptr, displen: u64, pat: ptr, flags: i64, mode: i64, state: ptr, readbuf: ptr) -> i64:
L_ENTRY:
    total_slot = stack_alloc 8
    store total_slot+0, 0 as i64
    jmp L_LOOP
L_LOOP:
    ent = call @readdir(dir)
    isnull = eq ent, 0
    br isnull -> L_DONE, L_BODY
L_BODY:
    !isnull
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
    jmp L_LOOP
L_SKIPDOT2:
    !isend2
    !name
    !ent
    jmp L_LOOP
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
    need = add displen, nlen
    need2 = add need, 1
    !need
    over = ugt need2, 65535
    br over -> L_SLOW, L_APPEND
L_SLOW:
    !over
    !need2
    !dt
    call @__ts_host_out_flush(state)
    pathstr = call @__ts_host_str_from(disp, displen)
    child = call @__ts_host_join(pathstr, name, nlen)
    !pathstr
    !name
    !nlen
    !ent
    sub = call @__ts_host_walk_slow(child, child, pat, flags, mode)
    !child
    jmp L_ADD
L_APPEND:
    !over
    !need2
    lastpos = sub displen, 1
    lp = ptr_add disp, lastpos
    !lastpos
    lastch = load lp+0 as u8
    !lp
    hasslash = eq lastch, 47
    !lastch
    br hasslash -> L_NOSLASH, L_SLASH
L_SLASH:
    !hasslash
    sp = ptr_add disp, displen
    slash8 = trunc 47 as u8
    store sp+0, slash8 as u8
    !slash8
    !sp
    wpos = add displen, 1
    jmp L_COPYNAME
L_NOSLASH:
    !hasslash
    wpos = add displen, 0
    jmp L_COPYNAME
L_COPYNAME:
    dst = ptr_add disp, wpos
    cp = call @memcpy(&dst, &name, nlen)
    !cp
    !dst
    newlen = add wpos, nlen
    !wpos
    endp = ptr_add disp, newlen
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    kind_slot = stack_alloc 8
    isdir = eq dt, 4
    br isdir -> L_SETDIR, L_CHKREG
L_SETDIR:
    !isdir
    store kind_slot+0, 2 as u64
    jmp L_DISPATCH
L_CHKREG:
    !isdir
    isreg = eq dt, 8
    br isreg -> L_SETREG, L_CHKUNK
L_SETREG:
    !isreg
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH
L_CHKUNK:
    !isreg
    isunk = eq dt, 0
    br isunk -> L_STATUNK, L_SETSKIP
L_SETSKIP:
    !isunk
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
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
    jmp L_DISPATCH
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
    jmp L_DISPATCH
L_CHKFREG:
    !fdir
    freg = eq fmt, 32768
    !fmt
    br freg -> L_SETREG2, L_SETSKIP2
L_SETREG2:
    !freg
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH
L_SETSKIP2:
    !freg
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
L_DISPATCH:
    !dt
    kind = load kind_slot+0 as u64
    kdir = eq kind, 2
    br kdir -> L_DIR, L_CHKFILE
L_DIR:
    !kdir
    !kind
    cfd = call @openat(dfd, &name, 0)
    !name
    !nlen
    !ent
    okfd = sge cfd, 0
    br okfd -> L_DIROPEN, L_DIRERR
L_DIRERR:
    !okfd
    !cfd
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_DIROPEN:
    !okfd
    cdir = call @fdopendir(cfd)
    isnull2 = eq cdir, 0
    br isnull2 -> L_DIRERR2, L_DIRGO
L_DIRERR2:
    !isnull2
    !cdir
    cl = call @close(cfd)
    !cl
    !cfd
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_DIRGO:
    !isnull2
    sub = call @__ts_host_walk_rec(cdir, cfd, disp, newlen, pat, flags, mode, state, readbuf)
    !cdir
    !cfd
    !newlen
    jmp L_ADD
L_CHKFILE:
    !kdir
    kfile = eq kind, 1
    !kind
    br kfile -> L_FILE, L_SKIPENT
L_SKIPENT:
    !kfile
    !name
    !nlen
    !ent
    !newlen
    sub = add 0, 0
    jmp L_ADD
L_FILE:
    !kfile
    isfiles = eq mode, 1
    br isfiles -> L_PRINT, L_GREP
L_PRINT:
    !isfiles
    !name
    !nlen
    !ent
    call @__ts_host_out(state, disp, newlen)
    call @__ts_host_out(state, &TSC_NL, 1)
    !newlen
    sub = add 1, 0
    jmp L_ADD
L_GREP:
    !isfiles
    fd = call @openat(dfd, &name, 0)
    !name
    !nlen
    !ent
    okfd2 = sge fd, 0
    br okfd2 -> L_GREPGO, L_GREPERR
L_GREPERR:
    !okfd2
    !fd
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_GREPGO:
    !okfd2
    isl = and flags, 8
    islv = ne isl, 0
    !isl
    br islv -> L_NOCOLON, L_COLON
L_NOCOLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, newlen, 0, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_COLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, newlen, 1, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_GREPDONE:
    cl2 = call @close(fd)
    !cl2
    !fd
    !newlen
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
    !isnull
    !ent
    cd = call @closedir(dir)
    !cd
    !dir
    !dfd
    !disp
    !displen
    !pat
    !flags
    !mode
    !state
    !readbuf
    r = load total_slot+0 as i64
    return r

@__ts_host_walk(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64) -> i64:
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
    disp = alloc 65536
    dbody = ptr_add display, 8
    cp = call @memcpy(&disp, &dbody, dlen)
    !cp
    !dbody
    endp = ptr_add disp, dlen
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    plen = load path+0 as u64
    csz = add plen, 1
    cpath = alloc csz
    !csz
    pbody = ptr_add path, 8
    cp2 = call @memcpy(&cpath, &pbody, plen)
    !cp2
    !pbody
    endp2 = ptr_add cpath, plen
    z82 = trunc 0 as u8
    store endp2+0, z82 as u8
    !z82
    !endp2
    !plen
    dir = call @opendir(&cpath)
    !cpath
    isnull = eq dir, 0
    br isnull -> L_ERR, L_OPEN
L_ERR:
    !isnull
    !dir
    !disp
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
    state = alloc 24
    obuf = alloc 65536
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, 65536 as u64
    readbuf = alloc 262144
    r = call @__ts_host_walk_rec(dir, dfd, disp, dlen, pat, flags, mode, state, readbuf)
    !dir
    !dfd
    !disp
    !dlen
    !readbuf
    call @__ts_host_out_flush(state)
    !state
    !path
    !display
    !pat
    !flags
    !mode
    return r
'''
p.write_text(s)
print('patched', len(s))
