#!/usr/bin/env python3
# low/sci-r/-l vs bgrep (JEV A_malloc_plus_chunk 0.55):
# 1) walk worker buffers + out-grow + grep_fd grow via
#    libc malloc instead of SA alloc (which zeroes:
#    disp 64K + obuf 4MB + readbuf 256K per worker).
# 2) parallel plain (f16) chunked 256K windowed find:
#    NUL span check per chunk while cache-hot instead
#    of one full-segment second pass.
import sys
from pathlib import Path

def patch(s):
    def rep(old, new):
        nonlocal s
        assert s.count(old) == 1, (s.count(old), old[:70])
        s = s.replace(old, new)
    # 1a par worker buffers malloc
    rep("""    disp = alloc 65536
    state = alloc 40
    obuf = alloc 4194304""",
        """    disp = call @malloc(65536)
    state = alloc 40
    obuf = call @malloc(262144)""")
    rep("""    store state+32, 1 as u64
    readbuf = alloc 262144
    total_slot = stack_alloc 8""",
        """    store state+32, 1 as u64
    readbuf = call @malloc(262144)
    total_slot = stack_alloc 8""")
    rep("""    store state+32, 0 as u64
    readbuf = alloc 262144""",
        """    store state+32, 0 as u64
    readbuf = call @malloc(262144)""")
    # 1b out dyn-grow malloc
    rep("""    nbuf = alloc ncap2
    store state+16, ncap2 as u64""",
        """    nbuf = call @malloc(ncap2)
    store state+16, ncap2 as u64""")
    # 1c grep_fd grow malloc
    rep("""    ncap = mul cap, 2
    nbuf = alloc ncap
    store cap_slot+0, ncap as u64
    !ncap
    !cap""",
        """    ncap = mul cap, 2
    nbuf = call @malloc(ncap)
    store cap_slot+0, ncap as u64
    !ncap
    !cap""")
    rep("""    ncap = mul cap, 2
    nbuf = alloc ncap
    store cap_slot+0, ncap as u64
    !ncap
    obuf = load buf_slot+0 as ptr""",
        """    ncap = mul cap, 2
    nbuf = call @malloc(ncap)
    store cap_slot+0, ncap as u64
    !ncap
    obuf = load buf_slot+0 as ptr""")
    # 2a wend/cend slots before hint (hint paths jmp SLOOP)
    rep("""L_SCAN:
    hint_slot = stack_alloc 8""",
        """L_SCAN:
    wend_slot = stack_alloc 8
    store wend_slot+0, 0 as u64
    cend_slot = stack_alloc 8
    store cend_slot+0, 0 as u64
    hint_slot = stack_alloc 8""")
    # 2b windowed find in SLOOP
    rep("""L_SLOOP:
    pos = load pos_slot+0 as u64
    more = ult pos, dlen
    br more -> L_LINE, L_DONEA
L_LINE:
    !more
    icase = and flags, 4
    hintv = load hint_slot+0 as i64
    icase2 = add icase, hintv
    !icase
    !hintv
    hit = call @__ts_host_find(data, dlen, pos, patbody, plen, icase2)""",
        """L_SLOOP:
    pos = load pos_slot+0 as u64
    more = ult pos, dlen
    br more -> L_LINE, L_DONEA
L_LINE:
    !more
    f16w = and flags, 16
    br f16w -> L_WCHK, L_WFULL
L_WFULL:
    !f16w
    store wend_slot+0, dlen as u64
    store cend_slot+0, dlen as u64
    jmp L_WDONE
L_WCHK:
    !f16w
    wrem = sub dlen, pos
    wbig = ugt wrem, 262144
    !wrem
    br wbig -> L_WSET, L_WFULL2
L_WFULL2:
    !wbig
    store wend_slot+0, dlen as u64
    store cend_slot+0, dlen as u64
    jmp L_WDONE
L_WSET:
    !wbig
    cendv = add pos, 262144
    store cend_slot+0, cendv as u64
    wendv = add cendv, plen
    !cendv
    wover = ugt wendv, dlen
    br wover -> L_WCAP, L_WSTORE
L_WCAP:
    !wover
    !wendv
    store wend_slot+0, dlen as u64
    jmp L_WDONE
L_WSTORE:
    !wover
    store wend_slot+0, wendv as u64
    !wendv
    jmp L_WDONE
L_WDONE:
    icase = and flags, 4
    hintv = load hint_slot+0 as i64
    icase2 = add icase, hintv
    !icase
    !hintv
    wend = load wend_slot+0 as u64
    hit = call @__ts_host_find(data, wend, pos, patbody, plen, icase2)
    !wend""")
    # 2b NOTFOUND: NUL span is [pos,cend); advance window
    rep("""L_NOTFOUND2B:
    !binv9
    !pos
    jmp L_DONE
L_NULGO:
    !binv9
    sp9 = ptr_add data, pos
    slen9 = sub dlen, pos""",
        """L_NOTFOUND2B:
    !binv9
    cend9 = load cend_slot+0 as u64
    wmore9 = ult cend9, dlen
    br wmore9 -> L_WINADV9, L_WINDONE9
L_WINDONE9:
    !wmore9
    !cend9
    !pos
    jmp L_DONE
L_WINADV9:
    !wmore9
    store pos_slot+0, cend9 as u64
    !cend9
    !pos
    jmp L_SLOOP
L_NULGO:
    !binv9
    sp9 = ptr_add data, pos
    cend9b = load cend_slot+0 as u64
    slen9 = sub cend9b, pos
    !cend9b""")
    rep("""L_NULSET:
    !has9
    store bin_slot+0, 1 as i64
    !pos
    jmp L_DONE
L_NULDONE:
    !has9
    !pos
    jmp L_DONE""",
        """L_NULSET:
    !has9
    store bin_slot+0, 1 as i64
    jmp L_WINCHK9
L_NULDONE:
    !has9
    jmp L_WINCHK9
L_WINCHK9:
    cend9c = load cend_slot+0 as u64
    wmore9b = ult cend9c, dlen
    br wmore9b -> L_WINADV9B, L_WINDONE9B
L_WINDONE9B:
    !wmore9b
    !cend9c
    !pos
    jmp L_DONE
L_WINADV9B:
    !wmore9b
    store pos_slot+0, cend9c as u64
    !cend9c
    !pos
    jmp L_SLOOP""")
    # 2c window advance breaks pos==line-start: when no NL
    # in [pos,hit), back-scan [0,pos) for line start
    rep("""L_LSTART0B:
    !hasnl0
    !nlp0
    store ls_slot+0, pos as u64
    jmp L_LSTART""",
        """L_LSTART0B:
    !hasnl0
    !nlp0
    posnz = ugt pos, 0
    br posnz -> L_LBACK, L_LSTART0C
L_LSTART0C:
    !posnz
    store ls_slot+0, pos as u64
    jmp L_LSTART
L_LBACK:
    !posnz
    nlp9 = call @memrchr(&data, 10, pos)
    hasnl9 = ne nlp9, 0
    br hasnl9 -> L_LBACKNL, L_LBACK0
L_LBACK0:
    !hasnl9
    !nlp9
    store ls_slot+0, 0 as u64
    jmp L_LSTART
L_LBACKNL:
    !hasnl9
    nloff9 = sub nlp9, data
    !nlp9
    ls9 = add nloff9, 1
    !nloff9
    store ls_slot+0, ls9 as u64
    !ls9
    jmp L_LSTART""")
    # 3 walk small-corpus thread cap 4 (sci sweep j4 best
    # both -r/-l; range path unchanged)
    rep("""L_SETCPU:
    !pos
    ncpuu = bitcast ncpu as u64
    !ncpu
    store nw_slot+0, ncpuu as u64
    !ncpuu
    jmp L_SPAWN""",
        """L_SETCPU:
    !pos
    ncpuu = bitcast ncpu as u64
    !ncpu
    smallc = ult count, 512
    br smallc -> L_CAP4CHK, L_SETCPUGO0
L_SETCPUGO0:
    !smallc
    jmp L_SETCPUGO
L_CAP4CHK:
    !smallc
    over4 = ugt ncpuu, 4
    br over4 -> L_CAP4, L_SETCPUGO2
L_CAP4:
    !over4
    !ncpuu
    store nw_slot+0, 4 as u64
    jmp L_SPAWN
L_SETCPUGO2:
    !over4
    jmp L_SETCPUGO
L_SETCPUGO:
    store nw_slot+0, ncpuu as u64
    !ncpuu
    jmp L_SPAWN""")
    # 4 single-file (dyn=0) skip munmap: process exits,
    # avoids TLB shootdown across range workers
    rep("""    r = call @__ts_host_grep_buf(mapped, fsize, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    um = call @munmap(mapped, fsize)
    !um""",
        """    r = call @__ts_host_grep_buf(mapped, fsize, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    dynv = load state+32 as u64
    isdynv = ne dynv, 0
    !dynv
    br isdynv -> L_MUNMAP, L_NOMUNMAP
L_MUNMAP:
    !isdynv
    um = call @munmap(mapped, fsize)
    !um
    jmp L_MUNDONE
L_NOMUNMAP:
    !isdynv
    jmp L_MUNDONE
L_MUNDONE:""")
    # 5 cap4 only 256<=count<512 (5000-tree count=100
    # regressed at cap4; sci expanded count ~383)
    rep("""    smallc = ult count, 512
    br smallc -> L_CAP4CHK, L_SETCPUGO0""",
        """    smallc = ult count, 512
    br smallc -> L_CAP4CHK0, L_SETCPUGO0
L_CAP4CHK0:
    !smallc
    bigc = uge count, 256
    br bigc -> L_CAP4CHK, L_SETCPUGO00
L_SETCPUGO00:
    !bigc
    jmp L_SETCPUGO""")
    rep("""L_CAP4CHK:
    !smallc
    over4 = ugt ncpuu, 4""",
        """L_CAP4CHK:
    !bigc
    over4 = ugt ncpuu, 4""")
    # 6 walk deferred-bin: fuse NUL check into scan via
    # f16 chunked path (plain/-i only, flags&3==0);
    # negative return encodes bin, truncate+notice as
    # before, post-hoc whole-file memchr removed
    rep("""L_CWDEFER:
    !cwcl
    cwsaved = load state+8 as u64
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, 0, 1)
    cwcntpos = sgt r, 0
    br cwcntpos -> L_CWBINCHK, L_CWDEFERDONE
L_CWDEFERDONE:
    !cwcntpos
    !cwsaved
    jmp L_RET
L_CWBINCHK:
    !cwcntpos
    cwnul = call @memchr(&data, 0, dlen)
    cwisbin = ne cwnul, 0
    !cwnul
    br cwisbin -> L_CWBINTRUNC, L_CWBINOK
L_CWBINOK:
    !cwisbin
    !cwsaved
    jmp L_RET""",
        """L_CWDEFER:
    !cwcl
    cwsaved = load state+8 as u64
    cwf3 = and flags, 3
    cwplain = eq cwf3, 0
    !cwf3
    br cwplain -> L_CWF16, L_CWPLAIN0
L_CWF16:
    !cwplain
    cwflags = add flags, 16
    jmp L_CWCORE
L_CWPLAIN0:
    !cwplain
    cwflags = add flags, 0
    jmp L_CWCORE
L_CWCORE:
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, cwflags, state, 1, 0, 1)
    !cwflags
    cwneg = slt r, 0
    br cwneg -> L_CWDEC, L_CWPOSCHK
L_CWPOSCHK:
    !cwneg
    cwcntpos = sgt r, 0
    br cwcntpos -> L_CWBINCHK, L_CWDEFERDONE
L_CWDEFERDONE:
    !cwcntpos
    !cwsaved
    jmp L_RET
L_CWBINCHK:
    !cwcntpos
    cwnul = call @memchr(&data, 0, dlen)
    cwisbin = ne cwnul, 0
    !cwnul
    br cwisbin -> L_CWBINTRUNC, L_CWBINOK
L_CWBINOK:
    !cwisbin
    !cwsaved
    jmp L_RET
L_CWDEC:
    !cwneg
    cwcnt = sub -1, r
    !r
    r = add cwcnt, 0
    !cwcnt
    jmp L_CWBINTRUNC""")
    # 7 single-file grep_fd: fstat first, mmap directly
    # when regular >256K (skip initial 256K read copy)
    rep("""@__ts_host_grep_fd(fd: i32, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr, readbuf: ptr, readcap: u64) -> i64:
L_ENTRY:
    total_slot = stack_alloc 8""",
        """@__ts_host_grep_fd(fd: i32, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr, readbuf: ptr, readcap: u64) -> i64:
L_ENTRY:
    dyn0v = load state+32 as u64
    isdyn0 = ne dyn0v, 0
    !dyn0v
    br isdyn0 -> L_FDREAD0, L_FDFSTAT
L_FDREAD0:
    !isdyn0
    jmp L_FDREAD
L_FDFSTAT:
    !isdyn0
    statbuf0 = stack_alloc 144
    st0 = call @fstat(fd, &statbuf0)
    !st0
    fsize0 = load statbuf0+48 as u64
    mode320 = load statbuf0+24 as u32
    mode0 = zext mode320 as u64
    !mode320
    fmt0 = and mode0, 61440
    !mode0
    isreg0 = eq fmt0, 32768
    !fmt0
    br isreg0 -> L_FDBIGCHK, L_FDREAD2
L_FDREAD2:
    !isreg0
    !fsize0
    jmp L_FDREAD
L_FDBIGCHK:
    !isreg0
    big0 = ugt fsize0, 262144
    br big0 -> L_FDMMAP, L_FDREAD3
L_FDREAD3:
    !big0
    !fsize0
    jmp L_FDREAD
L_FDMMAP:
    !big0
    mapped0 = call @mmap(0, fsize0, 1, 2, fd, 0)
    mapok0 = ne mapped0, -1
    br mapok0 -> L_FDSCAN, L_FDMAPERR
L_FDMAPERR:
    !mapok0
    !mapped0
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
    return -1
L_FDSCAN:
    !mapok0
    r0 = call @__ts_host_grep_buf(mapped0, fsize0, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state)
    !mapped0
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
    return r0
L_FDREAD:
    total_slot = stack_alloc 8""")
    # 6b f16 caller owns bin notice: suppress core's
    rep("""L_CHKBIN:
    !isl3
    isbin3 = load bin_slot+0 as i64""",
        """L_CHKBIN:
    !isl3
    f16e = and flags, 16
    br f16e -> L_FLUSH2E, L_CHKBIN2
L_FLUSH2E:
    !f16e
    jmp L_FLUSH2
L_CHKBIN2:
    !f16e
    isbin3 = load bin_slot+0 as i64""")
    # 8 flush threshold 4MB->64K (call sites are after
    # per-file bin resolution; overlaps pipe drain) +
    # F_SETPIPE_SZ 1MB on stdout (harmless non-pipe)
    rep("""    len = load state+8 as u64
    big = ugt len, 4194304
    !len
    br big -> L_DO, L_SKIP2""",
        """    len = load state+8 as u64
    mtxv = load state+24 as ptr
    hasmtx = ne mtxv, 0
    !mtxv
    br hasmtx -> L_TH64K, L_TH4M
L_TH64K:
    !hasmtx
    big = ugt len, 65536
    jmp L_THGO
L_TH4M:
    !hasmtx
    big = ugt len, 4194304
    jmp L_THGO
L_THGO:
    !len
    br big -> L_DO, L_SKIP2""")
    rep("""@extern getenv(&name: ptr) -> ptr""",
        """@extern getenv(&name: ptr) -> ptr
@extern fcntl(fd: i32, cmd: i32, arg: i64) -> i32""")
    rep("""@__ts_host_walk(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64) -> i64:
L_ENTRY:""",
        """@__ts_host_walk(path: ptr, display: ptr, pat: ptr, flags: i64, mode: i64) -> i64:
L_ENTRY:
    fcr = call @fcntl(1, 1031, 1048576)
    !fcr""")
    rep("""@__ts_host_grep(path: ptr, pat: ptr, prefix: ptr, flags: i64) -> i64:
L_ENTRY:""",
        """@__ts_host_grep(path: ptr, pat: ptr, prefix: ptr, flags: i64) -> i64:
L_ENTRY:
    fcr = call @fcntl(1, 1031, 1048576)
    !fcr""")
    # 9 colon merge: disp[len]=':' once per file, emit
    # prefix+colon in one out() (saves 1 call/hit walk)
    rep("""L_COLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, newlen, 1, flags, state, readbuf, 262144)""",
        """L_COLON:
    !islv
    colonp = ptr_add disp, newlen
    colonb = trunc 58 as u8
    store colonp+0, colonb as u8
    !colonb
    !colonp
    preflen9 = add newlen, 1
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, preflen9, 0, flags, state, readbuf, 262144)
    !preflen9""")
    rep("""L_COLON:
    !islv
    sub = call @__ts_host_grep_fd(fd, disp, slen, pat, disp, slen, 1, flags, state, readbuf, 262144)""",
        """L_COLON:
    !islv
    colonp = ptr_add disp, slen
    colonb = trunc 58 as u8
    store colonp+0, colonb as u8
    !colonb
    !colonp
    preflen9 = add slen, 1
    sub = call @__ts_host_grep_fd(fd, disp, slen, pat, disp, preflen9, 0, flags, state, readbuf, 262144)
    !preflen9""")
    # 10 rare hint threshold 64K->16K (sci files ~19K)
    rep("""    big9 = uge dlen, 65536""",
        """    big9 = uge dlen, 16384""")
    rep("""    rem9 = sub dlen, from
    small = ult rem9, 65536""",
        """    rem9 = sub dlen, from
    small = ult rem9, 16384""")
    rep("""    store state+16, 4194304 as u64""",
        """    store state+16, 262144 as u64""")
    return s

if __name__ == "__main__":
    for name in ("translate.mjs", "host_prelude.sa"):
        p = Path(__file__).resolve().parent / name
        p.write_text(patch(p.read_text()))
        print("patched", name)
