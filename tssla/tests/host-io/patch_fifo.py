#!/usr/bin/env python3
# sagrep fifo divergence: GNU -R opens/searches fifos in tree.
# Transforms translate-base.mjs (7ed7a2a4, task-rcorr) -> translate.mjs.
# kind=3 fifo-file, follow mode only (-r skip already GNU-exact).
# Stream route via grep_fd; grep_fd short-read != EOF for non-regular.
import sys
src = open("translate-base.mjs").read()

def slice_rep(start_marker, end_marker, old, new, n=1):
    global src
    a = src.index(start_marker)
    b = src.index(end_marker, a)
    seg = src[a:b]
    c = seg.count(old)
    assert c == n, f"anchor count {c} != {n} in {start_marker[:40]}: {old[:90]!r}"
    src = src[:a] + seg.replace(old, new) + src[b:]

# ---------- grep_fd: reg_slot, short read continues for non-regular ----------
G = "@__ts_host_grep_fd(fd:"
GE = "@__ts_host_grep(path:"
slice_rep(G, GE, """L_ENTRY:
    dyn0v = load state+32 as u64""",
"""L_ENTRY:
    reg_slot = stack_alloc 8
    store reg_slot+0, 1 as u64
    dyn0v = load state+32 as u64""")
slice_rep(G, GE, """L_FDREAD0:
    !isdyn0
    jmp L_FDREAD""",
"""L_FDREAD0:
    !isdyn0
    statbuf9 = stack_alloc 144
    st9 = call @fstat(fd, &statbuf9)
    !st9
    mode329 = load statbuf9+24 as u32
    mode9 = zext mode329 as u64
    !mode329
    fmt9 = and mode9, 61440
    !mode9
    isreg9 = eq fmt9, 32768
    !fmt9
    store reg_slot+0, isreg9 as u64
    !isreg9
    jmp L_FDREAD""")
slice_rep(G, GE, """    isreg0 = eq fmt0, 32768
    !fmt0
    br isreg0 -> L_FDBIGCHK, L_FDREAD2""",
"""    isreg0 = eq fmt0, 32768
    !fmt0
    store reg_slot+0, isreg0 as u64
    br isreg0 -> L_FDBIGCHK, L_FDREAD2""")
slice_rep(G, GE, """    store total_slot+0, ntotal as u64
    !ntotal
    br short -> L_RDONE2, L_RLOOP2""",
"""    store total_slot+0, ntotal as u64
    !ntotal
    br short -> L_RSHORT, L_RLOOP2
L_RSHORT:
    !short
    regv = load reg_slot+0 as u64
    isregv = ne regv, 0
    !regv
    br isregv -> L_RDONE, L_RLOOP""")


slice_rep(G, GE, """L_RDONE2:
    !short
    jmp L_RDONE
""", "")

# ---------- walk_slow: self fifo under follow -> grep/print ----------
W = "@__ts_host_walk_slow(path:"
WE = "@__ts_host_join2(a:"
slice_rep(W, WE, """L_SELFREGCHK:
    !fdir0
    freg0 = eq fmt0, 32768
    !fmt0
    br freg0 -> L_SELFREG, L_SELFOTHER""",
"""L_SELFREGCHK:
    !fdir0
    freg0 = eq fmt0, 32768
    br freg0 -> L_SELFREG0, L_SELFFIFOCHK
L_SELFREG0:
    !freg0
    !fmt0
    jmp L_SELFREG2
L_SELFFIFOCHK:
    !freg0
    ffifo0 = eq fmt0, 4096
    !fmt0
    br ffifo0 -> L_SELFREGF, L_SELFOTHER
L_SELFREGF:
    !ffifo0
    jmp L_SELFREG2""")
slice_rep(W, WE, """L_SELFOTHER:
    !freg0""",
"""L_SELFOTHER:
    !ffifo0""")
slice_rep(W, WE, """L_SELFREG:
    !freg0""",
"""L_SELFREG2:""")

# ---------- walk_rec classification kind=3 ----------
R = "@__ts_host_walk_rec(dir:"
RE = "@__ts_host_par_worker(shared:"
# dt fifo
slice_rep(R, RE, """L_CHKLINK:
    !isunk
    islink = eq dt, 10
    br islink -> L_LINKCHK, L_SETSKIP""",
"""L_CHKLINK:
    !isunk
    islink = eq dt, 10
    br islink -> L_LINKCHK, L_CHKFIFO
L_CHKFIFO:
    !islink
    isfifo = eq dt, 1
    br isfifo -> L_FIFOFOLLOW, L_SETSKIP
L_FIFOFOLLOW:
    !isfifo
    followvf = and mode, 2
    isfollowf = ne followvf, 0
    !followvf
    br isfollowf -> L_SETFIFO, L_SETSKIPF
L_SETSKIPF:
    !isfollowf
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
L_SETFIFO:
    !isfollowf
    store kind_slot+0, 3 as u64
    jmp L_DISPATCH""")
slice_rep(R, RE, """L_SETSKIP:
    !islink
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""",
"""L_SETSKIP:
    !isfifo
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""")
# unknown-dt stat fifo
slice_rep(R, RE, """L_CHKFREG:
    !fdir
    freg = eq fmt, 32768
    !fmt
    br freg -> L_SETREG2, L_SETSKIP2""",
"""L_CHKFREG:
    !fdir
    freg = eq fmt, 32768
    br freg -> L_SETREG2, L_CHKFIFO2
L_CHKFIFO2:
    !freg
    ffifo = eq fmt, 4096
    !fmt
    br ffifo -> L_FIFOFOLLOW2, L_SETSKIP2
L_FIFOFOLLOW2:
    !ffifo
    followvf2 = and mode, 2
    isfollowf2 = ne followvf2, 0
    !followvf2
    br isfollowf2 -> L_SETFIFO2, L_SETSKIP2F
L_SETSKIP2F:
    !isfollowf2
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH
L_SETFIFO2:
    !isfollowf2
    store kind_slot+0, 3 as u64
    jmp L_DISPATCH""")
slice_rep(R, RE, """L_SETSKIP2:
    !freg
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""",
"""L_SETSKIP2:
    !ffifo
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""")
slice_rep(R, RE, """L_SETREG2:
    !freg
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH""",
"""L_SETREG2:
    !freg
    !fmt
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH""")
# follow-stat fifo (symlink to fifo)
slice_rep(R, RE, """L_CHKFREGB:
    !fdirb
    fregb = eq fmtb, 32768
    !fmtb
    br fregb -> L_SETREG3, L_SETSKIP4""",
"""L_CHKFREGB:
    !fdirb
    fregb = eq fmtb, 32768
    br fregb -> L_SETREG3, L_CHKFIFO3
L_CHKFIFO3:
    !fregb
    ffifob = eq fmtb, 4096
    !fmtb
    br ffifob -> L_SETFIFO3, L_SETSKIP4
L_SETFIFO3:
    !ffifob
    store kind_slot+0, 3 as u64
    jmp L_DISPATCH""")
slice_rep(R, RE, """L_SETSKIP4:
    !fregb
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""",
"""L_SETSKIP4:
    !ffifob
    store kind_slot+0, 0 as u64
    jmp L_DISPATCH""")
slice_rep(R, RE, """L_SETREG3:
    !fregb
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH""",
"""L_SETREG3:
    !fregb
    !fmtb
    store kind_slot+0, 1 as u64
    jmp L_DISPATCH""")
# dispatch kind 3 -> L_FILE
slice_rep(R, RE, """L_CHKFILE:
    !kdir
    kfile = eq kind, 1
    !kind
    br kfile -> L_FILE, L_SKIPENT""",
"""L_CHKFILE:
    !kdir
    kfile = eq kind, 1
    br kfile -> L_FILE, L_CHKFIFO4
L_CHKFIFO4:
    !kfile
    kfifo = eq kind, 3
    !kind
    br kfifo -> L_FILE3, L_SKIPENT
L_FILE3:
    !kfifo
    jmp L_FILE2""")
slice_rep(R, RE, """L_SKIPENT:
    !kfile""",
"""L_SKIPENT:
    !kfifo""")
slice_rep(R, RE, """L_FILE:
    !kdir
    kfile = eq kind, 1""", """L_FILE:
    !kdir
    !kind
    kfile = eq kind, 1""") if False else None
slice_rep(R, RE, """L_FILE:
    !kfile
    fbit = and mode, 1""","""L_FILE:
    !kfile
    jmp L_FILE2
L_FILE2:
    fbit = and mode, 1""")
# L_FILE stream route for kind 3: after open ok
slice_rep(R, RE, """L_GREPGO:
    !okfd2
    rn = call @read(fd, &readbuf, 262144)""",
"""L_GREPGO:
    !okfd2
    kindv = load kind_slot+0 as u64
    isfifo9 = eq kindv, 3
    !kindv
    br isfifo9 -> L_FIFOSTREAM, L_READFAST
L_FIFOSTREAM:
    !isfifo9
    isl9 = and flags, 8
    islv9 = ne isl9, 0
    !isl9
    br islv9 -> L_FIFONOCOLON, L_FIFOCOLON
L_FIFONOCOLON:
    !islv9
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, newlen, 0, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_FIFOCOLON:
    !islv9
    colonp9 = ptr_add disp, newlen
    colonb9 = trunc 58 as u8
    store colonp9+0, colonb9 as u8
    !colonb9
    !colonp9
    preflen99 = add newlen, 1
    sub = call @__ts_host_grep_fd(fd, disp, newlen, pat, disp, preflen99, 0, flags, state, readbuf, 262144)
    !preflen99
    jmp L_GREPDONE
L_READFAST:
    !isfifo9
    rn = call @read(fd, &readbuf, 262144)""")

# ---------- collect classification kind=3 ----------
C = "@__ts_host_collect(dir:"
CE = "@__ts_host_shard_push(arr_slot:"
slice_rep(C, CE, """L_CCHKLINK:
    !isunk
    islink = eq dt, 10
    br islink -> L_CLINKCHK, L_CSETSKIP""",
"""L_CCHKLINK:
    !isunk
    islink = eq dt, 10
    br islink -> L_CLINKCHK, L_CCHKFIFO
L_CCHKFIFO:
    !islink
    isfifo = eq dt, 1
    br isfifo -> L_CFIFOFOLLOW, L_CSETSKIP
L_CFIFOFOLLOW:
    !isfifo
    followvf = and mode, 2
    isfollowf = ne followvf, 0
    !followvf
    br isfollowf -> L_CSETFIFO, L_CSETSKIPF
L_CSETSKIPF:
    !isfollowf
    store kind_slot+0, 0 as u64
    jmp L_CKIND
L_CSETFIFO:
    !isfollowf
    store kind_slot+0, 3 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CSETSKIP:
    !islink
    store kind_slot+0, 0 as u64
    jmp L_CKIND""",
"""L_CSETSKIP:
    !isfifo
    store kind_slot+0, 0 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CCHKFREG:
    !fdir
    freg = eq fmt, 32768
    !fmt
    br freg -> L_CSETREG2, L_CSETSKIP2""",
"""L_CCHKFREG:
    !fdir
    freg = eq fmt, 32768
    br freg -> L_CSETREG2, L_CCHKFIFO2
L_CCHKFIFO2:
    !freg
    ffifo = eq fmt, 4096
    !fmt
    br ffifo -> L_CFIFOFOLLOW2, L_CSETSKIP2
L_CFIFOFOLLOW2:
    !ffifo
    followvf2 = and mode, 2
    isfollowf2 = ne followvf2, 0
    !followvf2
    br isfollowf2 -> L_CSETFIFO2, L_CSETSKIP2F
L_CSETSKIP2F:
    !isfollowf2
    store kind_slot+0, 0 as u64
    jmp L_CKIND
L_CSETFIFO2:
    !isfollowf2
    store kind_slot+0, 3 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CSETSKIP2:
    !freg
    store kind_slot+0, 0 as u64
    jmp L_CKIND""",
"""L_CSETSKIP2:
    !ffifo
    store kind_slot+0, 0 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CSETREG2:
    !freg
    store kind_slot+0, 1 as u64
    jmp L_CKIND""",
"""L_CSETREG2:
    !freg
    !fmt
    store kind_slot+0, 1 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CCHKFREGB:
    !fdirb
    fregb = eq fmtb, 32768
    !fmtb
    br fregb -> L_CSETREG3, L_CSETSKIP4""",
"""L_CCHKFREGB:
    !fdirb
    fregb = eq fmtb, 32768
    br fregb -> L_CSETREG3, L_CCHKFIFO3
L_CCHKFIFO3:
    !fregb
    ffifob = eq fmtb, 4096
    !fmtb
    br ffifob -> L_CSETFIFO3, L_CSETSKIP4
L_CSETFIFO3:
    !ffifob
    store kind_slot+0, 3 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CSETSKIP4:
    !fregb
    store kind_slot+0, 0 as u64
    jmp L_CKIND""",
"""L_CSETSKIP4:
    !ffifob
    store kind_slot+0, 0 as u64
    jmp L_CKIND""")
slice_rep(C, CE, """L_CSETREG3:
    !fregb
    store kind_slot+0, 1 as u64
    jmp L_CKIND""",
"""L_CSETREG3:
    !fregb
    !fmtb
    store kind_slot+0, 1 as u64
    jmp L_CKIND""")

# ---------- par_worker kind=3 stream route ----------
P = "@__ts_host_par_worker(shared:"
PE = "@const TSC_PAR_VT"
slice_rep(P, PE, """L_GREPGO:
    !okfd
    rn = call @read(fd, &readbuf, 262144)""",
"""L_GREPGO:
    !okfd
    kindv = load shard+0 as u64
    isfifo9 = eq kindv, 3
    !kindv
    br isfifo9 -> L_FIFOSTREAM, L_READFAST
L_FIFOSTREAM:
    !isfifo9
    isl9 = and flags, 8
    islv9 = ne isl9, 0
    !isl9
    br islv9 -> L_FIFONOCOLON, L_FIFOCOLON
L_FIFONOCOLON:
    !islv9
    sub = call @__ts_host_grep_fd(fd, sbody, slen, pat, sbody, slen, 0, flags, state, readbuf, 262144)
    jmp L_GREPDONE
L_FIFOCOLON:
    !islv9
    colonp9 = ptr_add sbody, slen
    colonb9 = trunc 58 as u8
    store colonp9+0, colonb9 as u8
    !colonb9
    !colonp9
    preflen99 = add slen, 1
    sub = call @__ts_host_grep_fd(fd, sbody, slen, pat, sbody, preflen99, 0, flags, state, readbuf, 262144)
    !preflen99
    jmp L_GREPDONE
L_READFAST:
    !isfifo9
    rn = call @read(fd, &readbuf, 262144)""")

open("translate.mjs", "w").write(src)
print("patch_fifo ok")
