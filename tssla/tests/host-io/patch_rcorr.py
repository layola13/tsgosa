#!/usr/bin/env python3
# sagrep correctness residuals: GNU -R follow + big-bin 98304 alignment.
# Transforms translate-base.mjs (0e6c533e, task-highi) -> translate.mjs.
import re, sys
src = open("translate-base.mjs").read()
def rep(old, new, n=1):
    global src
    c = src.count(old)
    assert c == n, f"anchor count {c} != {n}: {old[:90]!r}"
    src = src.replace(old, new)

HELPERS = r'''
@const TSC_ERR_PRE = utf8:"sagrep: "
@const TSC_ERR_NOSUCH = utf8:": No such file or directory\\n"
@const TSC_ERR_LOOP = utf8:": warning: recursive directory loop\\n"
@const TSC_SLASH = utf8:"/"

@__ts_host_walk_err(pathbody: ptr, pathlen: u64, kind: i64, mutex: ptr) -> void:
L_ENTRY:
    hasmutex = ne mutex, 0
    br hasmutex -> L_LOCK, L_WRITE
L_LOCK:
    !hasmutex
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    jmp L_WRITE2
L_WRITE:
    !hasmutex
    jmp L_WRITE2
L_WRITE2:
    w1 = call @write(2, &TSC_ERR_PRE, 8)
    !w1
    w2 = call @write(2, &pathbody, pathlen)
    !w2
    !pathbody
    !pathlen
    isloop = eq kind, 1
    !kind
    br isloop -> L_LOOP, L_NOSUCH
L_LOOP:
    !isloop
    w3 = call @write(2, &TSC_ERR_LOOP, 36)
    !w3
    jmp L_UNLOCK
L_NOSUCH:
    !isloop
    w4 = call @write(2, &TSC_ERR_NOSUCH, 28)
    !w4
    jmp L_UNLOCK
L_UNLOCK:
    hasmutex2 = ne mutex, 0
    br hasmutex2 -> L_UNLOCKGO, L_RET
L_UNLOCKGO:
    !hasmutex2
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    return
L_RET:
    !hasmutex2
    !mutex
    return

@__ts_host_walk_err2(dbody: ptr, dlen: u64, name: ptr, nlen: u64, kind: i64) -> void:
L_ENTRY:
    w1 = call @write(2, &TSC_ERR_PRE, 8)
    !w1
    hasd = ugt dlen, 0
    br hasd -> L_DIR, L_NAME
L_DIR:
    !hasd
    w2 = call @write(2, &dbody, dlen)
    !w2
    lastpos = sub dlen, 1
    lp = ptr_add dbody, lastpos
    !lastpos
    lastch = load lp+0 as u8
    !lp
    hasslash = eq lastch, 47
    !lastch
    br hasslash -> L_NAME3, L_SLASH
L_NAME3:
    !hasslash
    jmp L_NAME2
L_SLASH:
    !hasslash
    w3 = call @write(2, &TSC_SLASH, 1)
    !w3
    jmp L_NAME2
L_NAME:
    !hasd
    jmp L_NAME2
L_NAME2:
    !dbody
    !dlen
    w4 = call @write(2, &name, nlen)
    !w4
    !name
    !nlen
    isloop = eq kind, 1
    !kind
    br isloop -> L_LOOP, L_NOSUCH
L_LOOP:
    !isloop
    w5 = call @write(2, &TSC_ERR_LOOP, 36)
    !w5
    return
L_NOSUCH:
    !isloop
    w6 = call @write(2, &TSC_ERR_NOSUCH, 28)
    !w6
    return

@__ts_host_anc_has(anc: ptr, depth: u64, dev: u64, ino: u64) -> i64:
L_ENTRY:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_LOOP
L_LOOP:
    i = load i_slot+0 as u64
    more = ult i, depth
    br more -> L_BODY, L_NOTFOUND
L_BODY:
    !more
    off = mul i, 16
    ep = ptr_add anc, off
    !off
    edev = load ep+0 as u64
    eino = load ep+8 as u64
    !ep
    deq = eq edev, dev
    !edev
    ieq = eq eino, ino
    !eino
    both = and deq, ieq
    !deq
    !ieq
    br both -> L_FOUND, L_NEXT
L_FOUND:
    !both
    !i
    !anc
    !depth
    !dev
    !ino
    return 1
L_NEXT:
    !both
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_LOOP
L_NOTFOUND:
    !more
    !i
    !anc
    !depth
    !dev
    !ino
    return 0

@__ts_host_bin_prefix(data: ptr, nulpos: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr) -> void:
L_ENTRY:
    nuli = bitcast nulpos as i64
    chunkq = sdiv nuli, 98304
    !nuli
    chunkm = mul chunkq, 98304
    !chunkq
    chunk = bitcast chunkm as u64
    !chunkm
    haschunk = ugt chunk, 0
    br haschunk -> L_FINDNL, L_DONE0
L_DONE0:
    !haschunk
    !chunk
    !data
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
    !haschunk
    nlp = call @memrchr(&data, 10, chunk)
    !chunk
    hasnl = ne nlp, 0
    br hasnl -> L_EMIT, L_DONE1
L_DONE1:
    !hasnl
    !nlp
    !data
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
    rel = sub nlp, data
    !nlp
    endpos = add rel, 1
    !rel
    r = call @__ts_host_grep_buf_core(data, endpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, 0, 1)
    !r
    !endpos
    !data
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

@__ts_host_bin_decode(state: ptr, saved: u64, data: ptr, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64) -> void:
L_ENTRY:
    store state+8, saved as u64
    !saved
    nul = call @memchr(&data, 0, dlen)
    isbin = ne nul, 0
    br isbin -> L_PREFIX, L_DONE
L_DONE:
    !isbin
    !nul
    !state
    !data
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    return
L_PREFIX:
    !isbin
    nulpos = sub nul, data
    !nul
    call @__ts_host_bin_prefix(data, nulpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !nulpos
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    !state
    !data
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    return

'''
rep("@__ts_host_join(a: ptr, b: ptr, blen: u64) -> ptr:\n",
    HELPERS + "@__ts_host_join(a: ptr, b: ptr, blen: u64) -> ptr:\n")

# join: empty a -> copy of b only
rep("""    alen0 = load a+0 as u64
    abody0 = ptr_add a, 8""",
"""    alen0 = load a+0 as u64
    aempty = eq alen0, 0
    br aempty -> L_JEMPTY, L_JNORM
L_JEMPTY:
    !aempty
    !alen0
    tot0 = add blen, 9
    s0 = alloc tot0
    !tot0
    store s0+0, blen as u64
    sbody0 = ptr_add s0, 8
    cp0 = call @memcpy(&sbody0, &b, blen)
    !cp0
    !sbody0
    !a
    !b
    !blen
    return s0
L_JNORM:
    !aempty
    abody0 = ptr_add a, 8""")

# ---- walk_slow: follow mode, anc chain, files bit ----
WALK_SLOW = r'''@__ts_host_walk_slow(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64, anc: ptr, depth0: u64) -> i64:
L_ENTRY:
    followv = and mode, 2
    isfollow = ne followv, 0
    !followv
    depth_slot = stack_alloc 8
    store depth_slot+0, depth0 as u64
    !depth0
    br isfollow -> L_SELFSTAT, L_LIST
L_SELFSTAT:
    !isfollow
    plen0 = load path+0 as u64
    csz0 = add plen0, 1
    cpath0 = alloc csz0
    !csz0
    body0 = ptr_add path, 8
    cp0 = call @memcpy(&cpath0, &body0, plen0)
    !cp0
    !body0
    endp0 = ptr_add cpath0, plen0
    z80 = trunc 0 as u8
    store endp0+0, z80 as u8
    !z80
    !endp0
    !plen0
    statbuf0 = stack_alloc 144
    st0 = call @fstatat(-100, &cpath0, &statbuf0, 0)
    !cpath0
    ok0 = eq st0, 0
    !st0
    br ok0 -> L_SELFOK, L_SELFERR
L_SELFERR:
    !ok0
    dlen0 = load display+0 as u64
    dbody0 = ptr_add display, 8
    call @__ts_host_walk_err(dbody0, dlen0, 0, 0)
    !dbody0
    !dlen0
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return -1
L_SELFOK:
    !ok0
    mode320 = load statbuf0+24 as u32
    modev0 = zext mode320 as u64
    !mode320
    fmt0 = and modev0, 61440
    !modev0
    fdir0 = eq fmt0, 16384
    br fdir0 -> L_SELFDIR, L_SELFREGCHK
L_SELFREGCHK:
    !fdir0
    freg0 = eq fmt0, 32768
    !fmt0
    br freg0 -> L_SELFREG, L_SELFOTHER
L_SELFOTHER:
    !freg0
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return 0
L_SELFREG:
    !freg0
    fbit0 = and mode, 1
    isfiles0 = ne fbit0, 0
    !fbit0
    br isfiles0 -> L_SELFPRINT, L_SELFGREP
L_SELFPRINT:
    !isfiles0
    dlen1 = load display+0 as u64
    dbody1 = ptr_add display, 8
    w0 = call @write(1, &dbody1, dlen1)
    !w0
    !dbody1
    !dlen1
    w20 = call @write(1, &TSC_NL, 1)
    !w20
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return 1
L_SELFGREP:
    !isfiles0
    isl0 = and flags, 8
    br isl0 -> L_SELFPREFL, L_SELFPREF
L_SELFPREFL:
    !isl0
    rself = call @__ts_host_grep(path, pat, display, flags)
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return rself
L_SELFPREF:
    !isl0
    pref0 = call @__ts_host_join2(display)
    rself2 = call @__ts_host_grep(path, pat, pref0, flags)
    !pref0
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return rself2
L_SELFDIR:
    !fdir0
    !fmt0
    dev0 = load statbuf0+0 as u64
    ino0 = load statbuf0+8 as u64
    depthv0 = load depth_slot+0 as u64
    has0 = call @__ts_host_anc_has(anc, depthv0, dev0, ino0)
    has0v = ne has0, 0
    !has0
    br has0v -> L_SELFLOOP, L_SELFPUSH
L_SELFLOOP:
    !has0v
    !dev0
    !ino0
    !depthv0
    dlen2 = load display+0 as u64
    dbody2 = ptr_add display, 8
    call @__ts_host_walk_err(dbody2, dlen2, 1, 0)
    !dbody2
    !dlen2
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return -1
L_SELFPUSH:
    !has0v
    full0 = uge depthv0, 1024
    br full0 -> L_SELFLOOP2, L_SELFPUSHGO
L_SELFLOOP2:
    !full0
    !dev0
    !ino0
    !depthv0
    dlen3 = load display+0 as u64
    dbody3 = ptr_add display, 8
    call @__ts_host_walk_err(dbody3, dlen3, 1, 0)
    !dbody3
    !dlen3
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return -1
L_SELFPUSHGO:
    !full0
    aoff0 = mul depthv0, 16
    aep0 = ptr_add anc, aoff0
    !aoff0
    store aep0+0, dev0 as u64
    !dev0
    store aep0+8, ino0 as u64
    !ino0
    !aep0
    ndepth0 = add depthv0, 1
    !depthv0
    store depth_slot+0, ndepth0 as u64
    !ndepth0
    jmp L_LIST
L_LIST:
    plen = load path+0 as u64
    body = ptr_add path, 8
    hslot = stack_alloc 8
    st = call @sa_std_fs_read_dir_entries(&body, plen, 1000000, &hslot)
    !body
    !plen
    ok = eq st, 0
    !st
    br ok -> L_WLIST, L_WERR
L_WERR:
    !ok
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    return -1
L_WLIST:
    !ok
    entries = load hslot+0 as u64
    n = call @sa_fs_dir_entries_len(entries)
    total_slot = stack_alloc 8
    store total_slot+0, 0 as i64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_WLOOP
L_WLOOP:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_WBODY, L_WDONE
L_WBODY:
    !more
    eslot = stack_alloc 8
    st2 = call @sa_std_fs_dir_entries_get(entries, i, &eslot)
    !st2
    entry = load eslot+0 as u64
    kind = call @sa_fs_dir_entry_kind(entry)
    np = call @sa_fs_dir_entry_name_ptr(entry)
    nl = call @sa_fs_dir_entry_name_len(entry)
    child = call @__ts_host_join(path, np, nl)
    childdisp = call @__ts_host_join(display, np, nl)
    !np
    !nl
    followv2 = and mode, 2
    isfollow2 = ne followv2, 0
    !followv2
    br isfollow2 -> L_WFOLLOW, L_WKIND
L_WKIND:
    !isfollow2
    isdir = eq kind, 2
    br isdir -> L_WDIR, L_WFILECHK
L_WFOLLOW:
    !isfollow2
    !kind
    depthv = load depth_slot+0 as u64
    sub = call @__ts_host_walk_slow(child, childdisp, pat, flags, mode, anc, depthv)
    !depthv
    !child
    !childdisp
    jmp L_WADD
L_WDIR:
    !isdir
    !kind
    depthv2 = load depth_slot+0 as u64
    sub = call @__ts_host_walk_slow(child, childdisp, pat, flags, mode, anc, depthv2)
    !depthv2
    !child
    !childdisp
    jmp L_WADD
L_WFILECHK:
    !isdir
    isfile = eq kind, 1
    !kind
    br isfile -> L_WFILE, L_WSKIP
L_WSKIP:
    !isfile
    !child
    !childdisp
    sub = add 0, 0
    jmp L_WADD
L_WFILE:
    !isfile
    fbit = and mode, 1
    isfiles = ne fbit, 0
    !fbit
    br isfiles -> L_WPRINT, L_WGREP
L_WPRINT:
    !isfiles
    dlen = load childdisp+0 as u64
    dbody = ptr_add childdisp, 8
    w = call @write(1, &dbody, dlen)
    !w
    !dbody
    !dlen
    w2 = call @write(1, &TSC_NL, 1)
    !w2
    !child
    !childdisp
    sub = add 1, 0
    jmp L_WADD
L_WGREP:
    !isfiles
    isl = and flags, 8
    br isl -> L_WPREFIXL, L_WPREFIX
L_WPREFIXL:
    !isl
    sub = call @__ts_host_grep(child, pat, childdisp, flags)
    !child
    !childdisp
    jmp L_WADD
L_WPREFIX:
    !isl
    pref = call @__ts_host_join2(childdisp)
    sub = call @__ts_host_grep(child, pat, pref, flags)
    !pref
    !child
    !childdisp
    jmp L_WADD
L_WADD:
    total = load total_slot+0 as i64
    subneg = slt sub, 0
    br subneg -> L_WADDERR, L_WADDPOS
L_WADDERR:
    !subneg
    ntotal = sub total, 1000000000
    store total_slot+0, ntotal as i64
    !ntotal
    !total
    !sub
    jmp L_WNEXT
L_WADDPOS:
    !subneg
    ntotal2 = add total, sub
    store total_slot+0, ntotal2 as i64
    !ntotal2
    !total
    !sub
    jmp L_WNEXT
L_WNEXT:
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_WLOOP
L_WDONE:
    !more
    !i
    !n
    !entries
    !path
    !display
    !pat
    !flags
    !mode
    !anc
    r = load total_slot+0 as i64
    return r

'''
pat_slow = re.compile(r"@__ts_host_walk_slow\(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64\) -> i64:\n.*?\n(?=@__ts_host_join2)", re.S)
assert len(pat_slow.findall(src)) == 1
src = pat_slow.sub(WALK_SLOW.replace("\\", "\\\\"), src, count=1)
rep("    br isfollow -> L_SELFSTAT, L_LIST\n",
    "    br isfollow -> L_SELFSTAT, L_LIST0\nL_LIST0:\n    !isfollow\n    jmp L_LIST\n")

# ---- walk_rec: signature, slow call, empty disp, follow classify, dir anc, files bit, bin decode ----
rep("@__ts_host_walk_rec(dir: ptr, dfd: i32, disp: ptr, displen: u64, pat: ptr, flags: i64, mode: i64, state: ptr, readbuf: ptr) -> i64:",
    "@__ts_host_walk_rec(dir: ptr, dfd: i32, disp: ptr, displen: u64, pat: ptr, flags: i64, mode: i64, state: ptr, readbuf: ptr, anc: ptr, depth: u64) -> i64:")
rep("    sub = call @__ts_host_walk_slow(child, child, pat, flags, mode)",
    "    sub = call @__ts_host_walk_slow(child, child, pat, flags, mode, anc, depth)")
rep("""L_APPEND:
    !over
    !need2
    lastpos = sub displen, 1""",
"""L_APPEND:
    !over
    !need2
    dispempty = eq displen, 0
    br dispempty -> L_EMPTYDISP, L_DISPNORM
L_EMPTYDISP:
    !dispempty
    wpos = add 0, 0
    jmp L_COPYNAME
L_DISPNORM:
    !dispempty
    lastpos = sub displen, 1""")
# classification: dt=10 follow, dt=0 symlink follow
rep("""L_CHKUNK:
    !isreg
    isunk = eq dt, 0
    br isunk -> L_STATUNK, L_SETSKIP
L_SETSKIP:
    !isunk
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""",
"""L_CHKUNK:
    !isreg
    isunk = eq dt, 0
    br isunk -> L_STATUNK, L_CHKLINK
L_CHKLINK:
    !isunk
    islink = eq dt, 10
    br islink -> L_LINKCHK, L_SETSKIP
L_LINKCHK:
    !islink
    followv = and mode, 2
    isfollow = ne followv, 0
    !followv
    br isfollow -> L_FOLLOWSTAT, L_SETSKIP2B
L_SETSKIP2B:
    !isfollow
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
L_SETSKIP:
    !islink
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""")
rep("""L_STATOK:
    !okst
    mode32 = load statbuf+24 as u32
    modev = zext mode32 as u64
    !mode32
    fmt = and modev, 61440
    !modev
    fdir = eq fmt, 16384
    br fdir -> L_SETDIR2, L_CHKFREG""",
"""L_STATOK:
    !okst
    mode32 = load statbuf+24 as u32
    modev = zext mode32 as u64
    !mode32
    fmt = and modev, 61440
    !modev
    flink = eq fmt, 40960
    br flink -> L_LINKCHK2, L_CHKDIR2
L_LINKCHK2:
    !flink
    !fmt
    followv2 = and mode, 2
    isfollow2 = ne followv2, 0
    !followv2
    br isfollow2 -> L_FOLLOWSTAT2, L_SETSKIP3
L_SETSKIP3:
    !isfollow2
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
L_CHKDIR2:
    !flink
    fdir = eq fmt, 16384
    br fdir -> L_SETDIR2, L_CHKFREG""")
# insert follow-stat blocks before L_DISPATCH (walk_rec occurrence: kind load)
rep("""L_DISPATCH:
    !dt
    kind = load kind_slot+0 as u64
    kdir = eq kind, 2
    br kdir -> L_DIR, L_CHKFILE""",
"""L_FOLLOWSTAT:
    !isfollow
    jmp L_FOLLOWGO
L_FOLLOWSTAT2:
    !isfollow2
    jmp L_FOLLOWGO
L_FOLLOWGO:
    statbuf2 = stack_alloc 144
    st2 = call @fstatat(dfd, &name, &statbuf2, 0)
    okst2 = eq st2, 0
    !st2
    br okst2 -> L_FOLLOWOK, L_FOLLOWERR
L_FOLLOWERR:
    !okst2
    !dt
    wmutex9 = load state+24 as ptr
    call @__ts_host_walk_err(disp, newlen, 0, wmutex9)
    !wmutex9
    !name
    !nlen
    !ent
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_FOLLOWOK:
    !okst2
    mode32b = load statbuf2+24 as u32
    modevb = zext mode32b as u64
    !mode32b
    fmtb = and modevb, 61440
    !modevb
    fdirb = eq fmtb, 16384
    br fdirb -> L_SETDIR3, L_CHKFREGB
L_SETDIR3:
    !fdirb
    !fmtb
    store kind_slot+0, 2 as u64
    jmp L_DISPATCH
L_CHKFREGB:
    !fdirb
    fregb = eq fmtb, 32768
    !fmtb
    br fregb -> L_SETREG3, L_SETSKIP4
L_SETREG3:
    !fregb
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH
L_SETSKIP4:
    !fregb
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
L_DISPATCH:
    !dt
    kind = load kind_slot+0 as u64
    kdir = eq kind, 2
    br kdir -> L_DIR, L_CHKFILE""")
# dir descend: anc check in follow mode
rep("""L_DIRGO:
    !isnull2
    sub = call @__ts_host_walk_rec(cdir, cfd, disp, newlen, pat, flags, mode, state, readbuf)
    !cdir
    !cfd
    !newlen
    jmp L_ADD""",
"""L_DIRGO:
    !isnull2
    followv3 = and mode, 2
    isfollow3 = ne followv3, 0
    !followv3
    br isfollow3 -> L_DIRANC, L_DIRREC
L_DIRREC:
    !isfollow3
    sub = call @__ts_host_walk_rec(cdir, cfd, disp, newlen, pat, flags, mode, state, readbuf, anc, depth)
    !cdir
    !cfd
    !newlen
    jmp L_ADD
L_DIRANC:
    !isfollow3
    statbuf3 = stack_alloc 144
    st3 = call @fstat(cfd, &statbuf3)
    okst3 = eq st3, 0
    !st3
    br okst3 -> L_DIRANCOK, L_DIRANCERR
L_DIRANCERR:
    !okst3
    cd2 = call @closedir(cdir)
    !cd2
    !cdir
    !cfd
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_DIRANCOK:
    !okst3
    dev3 = load statbuf3+0 as u64
    ino3 = load statbuf3+8 as u64
    has3 = call @__ts_host_anc_has(anc, depth, dev3, ino3)
    has3v = ne has3, 0
    !has3
    br has3v -> L_DIRLOOP, L_DIRPUSH
L_DIRLOOP:
    !has3v
    !dev3
    !ino3
    wmutex9 = load state+24 as ptr
    call @__ts_host_walk_err(disp, newlen, 1, wmutex9)
    !wmutex9
    cd3 = call @closedir(cdir)
    !cd3
    !cdir
    !cfd
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_DIRPUSH:
    !has3v
    full3 = uge depth, 1024
    br full3 -> L_DIRLOOP2, L_DIRPUSHGO
L_DIRLOOP2:
    !full3
    !dev3
    !ino3
    wmutex9 = load state+24 as ptr
    call @__ts_host_walk_err(disp, newlen, 1, wmutex9)
    !wmutex9
    cd4 = call @closedir(cdir)
    !cd4
    !cdir
    !cfd
    !newlen
    sub = add 0, -1
    jmp L_ADD
L_DIRPUSHGO:
    !full3
    aoff3 = mul depth, 16
    aep3 = ptr_add anc, aoff3
    !aoff3
    store aep3+0, dev3 as u64
    !dev3
    store aep3+8, ino3 as u64
    !ino3
    !aep3
    ndepth3 = add depth, 1
    sub = call @__ts_host_walk_rec(cdir, cfd, disp, newlen, pat, flags, mode, state, readbuf, anc, ndepth3)
    !ndepth3
    !cdir
    !cfd
    !newlen
    jmp L_ADD""")
# files bit (walk_rec + par_worker identical text, n=2)
rep("""    isfiles = eq mode, 1
    br isfiles -> L_PRINT, L_GREP""",
"""    fbit = and mode, 1
    isfiles = ne fbit, 0
    !fbit
    br isfiles -> L_PRINT, L_GREP""", n=2)

# bin decode at walk_rec / par_worker small-file sites
rep("""L_RDEC:
    !rrneg
    !rlen
    rcnt = sub -1, rr""",
"""L_RDEC:
    !rrneg
    rcnt = sub -1, rr""", n=2)
for P, L in [("disp", "newlen"), ("sbody", "slen")]:
    rep(f"""L_RBINTRUNC3:
    !rpos
    store state+8, rsaved as u64
    !rsaved
    call @__ts_host_bin_notice(state, {P}, {L})
    jmp L_GREPDONE
L_RBINTRUNC:
    !risbin
    jmp L_RBINTRUNC2
L_RBINTRUNC2:
    store state+8, rsaved as u64
    !rsaved
    call @__ts_host_bin_notice(state, {P}, {L})
    jmp L_GREPDONE""",
f"""L_RBINTRUNC3:
    !rpos
    jmp L_RBINDECODE
L_RBINTRUNC:
    !risbin
    jmp L_RBINDECODE
L_RBINDECODE:
    isl9 = and flags, 8
    br isl9 -> L_RPF0, L_RPF1
L_RPF0:
    !isl9
    rpf = add {L}, 0
    jmp L_RPFGO
L_RPF1:
    !isl9
    rpf = add {L}, 1
    jmp L_RPFGO
L_RPFGO:
    call @__ts_host_bin_decode(state, rsaved, readbuf, rlen, {P}, {L}, pat, {P}, rpf, 0, flags)
    !rsaved
    !rlen
    !rpf
    jmp L_GREPDONE""")
rep("""    rnul = call @memchr(&readbuf, 0, rlen)
    !rlen
    risbin = ne rnul, 0""",
"""    rnul = call @memchr(&readbuf, 0, rlen)
    risbin = ne rnul, 0""", n=2)
rep("""L_RBINOK:
    !risbin
    !rsaved""",
"""L_RBINOK:
    !risbin
    !rlen
    !rsaved""", n=2)
rep("""L_RBINSKIP:
    !rpos
    store state+8, rsaved as u64
    !rsaved""",
"""L_RBINSKIP:
    !rpos
    !rlen
    store state+8, rsaved as u64
    !rsaved""", n=2)


# walk_rec return frees +anc +depth
rep("""    !pat
    !flags
    !mode
    !state
    !readbuf
    r = load total_slot+0 as i64
    return r""",
"""    !pat
    !flags
    !mode
    !state
    !readbuf
    !anc
    !depth
    r = load total_slot+0 as i64
    return r""")

# ---- par_worker: anc alloc, dir anc seeding, walk_rec args ----
rep("""    readbuf = ptr_add blk, 327680
    !blk""",
"""    readbuf = ptr_add blk, 327680
    !blk
    anc = call @malloc(16384)""")
rep("""L_DIRGO:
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
    jmp L_ADD""",
"""L_DIRGO:
    !isnull
    dfd = call @dirfd(dir)
    followv = and mode, 2
    isfollow = ne followv, 0
    !followv
    br isfollow -> L_DIRANC, L_DIRREC
L_DIRREC:
    !isfollow
    sub = call @__ts_host_walk_rec(dir, dfd, disp, slen, pat, flags, mode, state, readbuf, anc, 0)
    !dir
    !dfd
    !slen
    !shard
    !pat
    !flags
    !mode
    jmp L_ADD
L_DIRANC:
    !isfollow
    statbuf = stack_alloc 144
    st = call @fstat(dfd, &statbuf)
    okst = eq st, 0
    !st
    br okst -> L_DIRANCOK, L_DIRANCERR
L_DIRANCERR:
    !okst
    cd = call @closedir(dir)
    !cd
    !dir
    !dfd
    !slen
    !shard
    !pat
    !flags
    !mode
    sub = add 0, -1
    jmp L_ADD
L_DIRANCOK:
    !okst
    dev = load statbuf+0 as u64
    ino = load statbuf+8 as u64
    rootdev = load shared+104 as u64
    rootino = load shared+112 as u64
    store anc+0, rootdev as u64
    !rootdev
    aep1 = ptr_add anc, 8
    store aep1+0, rootino as u64
    !rootino
    !aep1
    has = call @__ts_host_anc_has(anc, 1, dev, ino)
    hasv = ne has, 0
    !has
    br hasv -> L_DIRLOOP, L_DIRPUSH
L_DIRLOOP:
    !hasv
    !dev
    !ino
    wmutex9 = load state+24 as ptr
    call @__ts_host_walk_err(disp, slen, 1, wmutex9)
    !wmutex9
    cd2 = call @closedir(dir)
    !cd2
    !dir
    !dfd
    !slen
    !shard
    !pat
    !flags
    !mode
    sub = add 0, -1
    jmp L_ADD
L_DIRPUSH:
    !hasv
    aep2 = ptr_add anc, 16
    store aep2+0, dev as u64
    !dev
    aep3 = ptr_add anc, 24
    store aep3+0, ino as u64
    !ino
    !aep2
    !aep3
    sub = call @__ts_host_walk_rec(dir, dfd, disp, slen, pat, flags, mode, state, readbuf, anc, 2)
    !dir
    !dfd
    !slen
    !shard
    !pat
    !flags
    !mode
    jmp L_ADD""")
rep("""L_DONE:
    call @__ts_host_out_flush(state)
    !state
    !disp
    !readbuf""",
"""L_DONE:
    call @__ts_host_out_flush(state)
    !state
    !disp
    !readbuf
    !anc""")

# ---- collect: mode param, follow classify + broken err, empty dlen ----
rep("@__ts_host_collect(dir: ptr, dfd: i32, dbody: ptr, dlen: u64, arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, arena: ptr) -> void:",
    "@__ts_host_collect(dir: ptr, dfd: i32, dbody: ptr, dlen: u64, arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, arena: ptr, mode: i64) -> void:")
rep("""L_CCHKUNK:
    !isreg
    isunk = eq dt, 0
    br isunk -> L_CSTATUNK, L_CSETSKIP
L_CSETSKIP:
    !isunk
    store kind_slot+0, 0 as u64
    jmp L_CKIND""",
"""L_CCHKUNK:
    !isreg
    isunk = eq dt, 0
    br isunk -> L_CSTATUNK, L_CCHKLINK
L_CCHKLINK:
    !isunk
    islink = eq dt, 10
    br islink -> L_CLINKCHK, L_CSETSKIP
L_CLINKCHK:
    !islink
    followv = and mode, 2
    isfollow = ne followv, 0
    !followv
    br isfollow -> L_CFOLLOWSTAT, L_CSETSKIP2B
L_CSETSKIP2B:
    !isfollow
    store kind_slot+0, 0 as u64
    jmp L_CKIND
L_CSETSKIP:
    !islink
    store kind_slot+0, 0 as u64
    jmp L_CKIND""")
rep("""L_CSTATOK:
    !okst
    mode32 = load statbuf+24 as u32
    modev = zext mode32 as u64
    !mode32
    fmt = and modev, 61440
    !modev
    fdir = eq fmt, 16384
    br fdir -> L_CSETDIR2, L_CCHKFREG""",
"""L_CSTATOK:
    !okst
    mode32 = load statbuf+24 as u32
    modev = zext mode32 as u64
    !mode32
    fmt = and modev, 61440
    !modev
    flink = eq fmt, 40960
    br flink -> L_CLINKCHK2, L_CCHKDIR2
L_CLINKCHK2:
    !flink
    !fmt
    followv2 = and mode, 2
    isfollow2 = ne followv2, 0
    !followv2
    br isfollow2 -> L_CFOLLOWSTAT2, L_CSETSKIP3
L_CSETSKIP3:
    !isfollow2
    store kind_slot+0, 0 as u64
    jmp L_CKIND
L_CCHKDIR2:
    !flink
    fdir = eq fmt, 16384
    br fdir -> L_CSETDIR2, L_CCHKFREG""")
rep("""L_CKIND:
    !dt
    kind = load kind_slot+0 as u64""",
"""L_CFOLLOWSTAT:
    !isfollow
    jmp L_CFOLLOWGO
L_CFOLLOWSTAT2:
    !isfollow2
    jmp L_CFOLLOWGO
L_CFOLLOWGO:
    statbuf2 = stack_alloc 144
    st2 = call @fstatat(dfd, &name, &statbuf2, 0)
    okst2 = eq st2, 0
    !st2
    br okst2 -> L_CFOLLOWOK, L_CFOLLOWERR
L_CFOLLOWERR:
    !okst2
    !dt
    call @__ts_host_walk_err2(dbody, dlen, name, nlen, 0)
    ecnt = load arena+24 as u64
    necnt = add ecnt, 1
    !ecnt
    store arena+24, necnt as u64
    !necnt
    !name
    !nlen
    !ent
    jmp L_CCLOOP
L_CFOLLOWOK:
    !okst2
    mode32b = load statbuf2+24 as u32
    modevb = zext mode32b as u64
    !mode32b
    fmtb = and modevb, 61440
    !modevb
    fdirb = eq fmtb, 16384
    br fdirb -> L_CSETDIR3, L_CCHKFREGB
L_CSETDIR3:
    !fdirb
    !fmtb
    store kind_slot+0, 2 as u64
    jmp L_CKIND
L_CCHKFREGB:
    !fdirb
    fregb = eq fmtb, 32768
    !fmtb
    br fregb -> L_CSETREG3, L_CSETSKIP4
L_CSETREG3:
    !fregb
    store kind_slot+0, 1 as u64
    jmp L_CKIND
L_CSETSKIP4:
    !fregb
    store kind_slot+0, 0 as u64
    jmp L_CKIND
L_CKIND:
    !dt
    kind = load kind_slot+0 as u64""")
# collect empty dlen shard path = name only
rep("""L_CSHARDGO:
    lastpos = sub dlen, 1""",
"""L_CSHARDGO:
    dempty = eq dlen, 0
    br dempty -> L_CEMPTY, L_CNORM
L_CEMPTY:
    !dempty
    slen2 = add nlen, 0
    jmp L_CALLOC
L_CNORM:
    !dempty
    lastpos = sub dlen, 1""")
rep("""    !cnt_slot
    !arena
    return""",
"""    !cnt_slot
    !arena
    !mode
    return""")

# ---- walk: arena err, root id, collect mode, expand skip follow, empty/sum err ----
rep("""    r0 = call @__ts_host_walk_slow(path, display, pat, flags, mode)""",
"""    anc0 = call @malloc(16384)
    r0 = call @__ts_host_walk_slow(path, display, pat, flags, mode, anc0, 0)
    !anc0""")
rep("""L_OPEN:
    !isnull
    dfd = call @dirfd(dir)""",
"""L_OPEN:
    !isnull
    dfd = call @dirfd(dir)
    rootdev_slot = stack_alloc 8
    store rootdev_slot+0, 0 as u64
    rootino_slot = stack_alloc 8
    store rootino_slot+0, 0 as u64
    statbuf = stack_alloc 144
    st = call @fstat(dfd, &statbuf)
    okst = eq st, 0
    !st
    br okst -> L_ROOTID, L_ROOTIDSKIP
L_ROOTID:
    !okst
    rdev = load statbuf+0 as u64
    store rootdev_slot+0, rdev as u64
    !rdev
    rino = load statbuf+8 as u64
    store rootino_slot+0, rino as u64
    !rino
    jmp L_COLLECTGO
L_ROOTIDSKIP:
    !okst
    jmp L_COLLECTGO
L_COLLECTGO:""")
rep("""    arena = alloc 24
    store arena+0, 0 as ptr
    store arena+8, 0 as ptr
    store arena+16, 0 as u64
    dbody0 = ptr_add display, 8
    call @__ts_host_collect(dir, dfd, dbody0, dlen, arr_slot, cap_slot, cnt_slot, arena)""",
"""    arena = alloc 32
    store arena+0, 0 as ptr
    store arena+8, 0 as ptr
    store arena+16, 0 as u64
    store arena+24, 0 as u64
    dbody0 = ptr_add display, 8
    call @__ts_host_collect(dir, dfd, dbody0, dlen, arr_slot, cap_slot, cnt_slot, arena, mode)""")
rep("""    count0 = load cnt_slot+0 as u64
    isgrep = eq mode, 0
    br isgrep -> L_EXPCHK, L_NOEXP""",
"""    count0 = load cnt_slot+0 as u64
    fbit = and mode, 1
    isgrep = eq fbit, 0
    !fbit
    followv = and mode, 2
    isfollow = ne followv, 0
    !followv
    br isgrep -> L_EXPCHK, L_NOEXP""")
rep("""L_EMPTY:
    !iszero
    !count
    !arena
    !path
    !display
    !pat
    !flags
    !mode
    return 0""",
"""L_EMPTY:
    !iszero
    !count
    ecnt0 = load arena+24 as u64
    !arena
    !path
    !display
    !pat
    !flags
    !mode
    ecnt0i = bitcast ecnt0 as i64
    !ecnt0
    epen0 = mul ecnt0i, -1000000000
    !ecnt0i
    return epen0""")
rep("""    store shared+40, mode as i64""",
"""    store shared+40, mode as i64
    rootdev = load rootdev_slot+0 as u64
    store shared+104, rootdev as u64
    !rootdev
    rootino = load rootino_slot+0 as u64
    store shared+112, rootino as u64
    !rootino""")
rep("""    isfiles2 = eq mode, 1
    br isfiles2 -> L_FILETHR, L_MANYCHK""",
"""    fbit2 = and mode, 1
    isfiles2 = ne fbit2, 0
    !fbit2
    br isfiles2 -> L_FILETHR, L_MANYCHK""")
rep("""    !res
    !shared
    !arena
    !path""",
"""    !res
    !shared
    ecnt = load arena+24 as u64
    !arena
    !path""")
rep("""    r = load tot_slot+0 as i64""",
"""    ecntv = load tot_slot+0 as i64
    ecnti = bitcast ecnt as i64
    !ecnt
    epen = mul ecnti, 1000000000
    !ecnti
    r = sub ecntv, epen
    !ecntv
    !epen""")
rep("""L_EXPCHK:
    !isgrep
    small = ult count0, 96""",
"""L_EXPCHK:
    !isgrep
    br isfollow -> L_NOEXP6, L_EXPCHKBODY
L_NOEXP6:
    jmp L_NOEXPGO
L_EXPCHKBODY:
    small = ult count0, 96""")
rep("""L_COUNTGO:
    count = load cnt_slot+0 as u64""",
"""L_COUNTGO:
    !isfollow
    count = load cnt_slot+0 as u64""")

# ---- grep_buf: defer decode + serial prescan ----
rep("""L_CWBINTRUNC2:
    !cwisbin
    store state+8, cwsaved as u64
    !cwsaved
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET
L_CWBINTRUNC:
    !cwpos
    store state+8, cwsaved as u64
    !cwsaved
    call @__ts_host_bin_notice(state, pathbody, pathlen)
    jmp L_RET""",
"""L_CWBINTRUNC2:
    !cwisbin
    jmp L_CWBINDECODE
L_CWBINTRUNC:
    !cwpos
    jmp L_CWBINDECODE
L_CWBINDECODE:
    call @__ts_host_bin_decode(state, cwsaved, data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags)
    !cwsaved
    jmp L_RET""")
rep("""L_CWSERIALGO0:
    !cwisdyn
    jmp L_CWSERIALGO
L_CWSERIALGO:
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, -1, 1)
    jmp L_RET""",
"""L_CWSERIALGO0:
    !cwisdyn
    jmp L_CWSERIALGO
L_CWSERIALGO:
    cwcl2 = and flags, 10
    br cwcl2 -> L_CWSERIALCL, L_CWSERIALEMIT
L_CWSERIALCL:
    !cwcl2
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, -1, 1)
    jmp L_RET
L_CWSERIALEMIT:
    !cwcl2
    cwnul2 = call @memchr(&data, 0, dlen)
    cwisbin2 = ne cwnul2, 0
    br cwisbin2 -> L_CWSERIALBIN, L_CWSERIALNOBIN
L_CWSERIALNOBIN:
    !cwisbin2
    !cwnul2
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, 0, 1)
    jmp L_RET
L_CWSERIALBIN:
    !cwisbin2
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, 1, 1)
    rpos2 = sgt r, 0
    br rpos2 -> L_CWSERIALPREFIX, L_CWSERIALDONE
L_CWSERIALDONE:
    !rpos2
    !cwnul2
    jmp L_RET
L_CWSERIALPREFIX:
    !rpos2
    cwnulpos = sub cwnul2, data
    !cwnul2
    call @__ts_host_bin_prefix(data, cwnulpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !cwnulpos
    jmp L_RET""")

# ---- par binmsg: prefix re-emit (pread_par first, buf_par second) ----
rep("""L_BINMSG:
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
    !fd""",
"""L_BINMSG:
    !has
    bmap = call @mmap(0, dlen, 1, 2, fd, 0)
    bmapbad = eq bmap, -1
    br bmapbad -> L_BINNOMAP, L_BINMAPOK
L_BINNOMAP:
    !bmapbad
    !bmap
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
    jmp L_BINFLUSH
L_BINPREFIX:
    !bhasnul
    bnulpos = sub bnul, bmap
    !bnul
    call @__ts_host_bin_prefix(bmap, bnulpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !bnulpos
    bmun2 = call @munmap(bmap, dlen)
    !bmun2
    !bmap
    jmp L_BINFLUSH
L_BINFLUSH:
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
    !fd""")
rep("""L_BINMSG:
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
    !ranges""",
"""L_BINMSG:
    !has
    bnul = call @memchr(&data, 0, dlen)
    bhasnul = ne bnul, 0
    br bhasnul -> L_BINPREFIX, L_BINFLUSH0
L_BINFLUSH0:
    !bhasnul
    !bnul
    jmp L_BINFLUSH
L_BINPREFIX:
    !bhasnul
    bnulpos = sub bnul, data
    !bnul
    call @__ts_host_bin_prefix(data, bnulpos, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !bnulpos
    jmp L_BINFLUSH
L_BINFLUSH:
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
    !ranges""")

rep("call @__ts_host_collect(xdir, xdfd, xsbody, xslen, narr_slot, ncap_slot, ncnt_slot, arena)",
    "call @__ts_host_collect(xdir, xdfd, xsbody, xslen, narr_slot, ncap_slot, ncnt_slot, arena, 0)")
open("translate.mjs", "w").write(src)
print("patched ok", len(src))
