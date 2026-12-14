import sys
src=open("translate.mjs").read()
mode=sys.argv[1]  # A B AB
out=sys.argv[2]
s=src
rep_enabled=[True]
def rep(old,new,cnt=1):
    global s
    if not rep_enabled[0]: return
    assert s.count(old)>=cnt,(old[:80],s.count(old))
    s=s.replace(old,new,cnt)

if "A" in mode:
    rep_enabled[0]=not mode.startswith("A2")
    # A1 batch claim 32 in par_worker
    rep("""    total_slot = stack_alloc 8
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
    jmp L_WORK""",
"""    total_slot = stack_alloc 8
    store total_slot+0, 0 as i64
    cur_slot = stack_alloc 8
    store cur_slot+0, 0 as u64
    end_slot = stack_alloc 8
    store end_slot+0, 0 as u64
    jmp L_LOOP
L_LOOP:
    mutex2 = ptr_add shared, 64
    lk2 = call @pthread_mutex_lock(&mutex2)
    !lk2
    idx0 = load shared+16 as u64
    count = load shared+8 as u64
    more = ult idx0, count
    br more -> L_CLAIM, L_NOMORE
L_CLAIM:
    !more
    cand = add idx0, 32
    over = ugt cand, count
    br over -> L_CLAIMCAP, L_CLAIMGO
L_CLAIMCAP:
    !over
    !cand
    bend = add count, 0
    jmp L_CLAIMSET
L_CLAIMGO:
    !over
    bend = add cand, 0
    !cand
    jmp L_CLAIMSET
L_CLAIMSET:
    store shared+16, bend as u64
    store cur_slot+0, idx0 as u64
    !idx0
    store end_slot+0, bend as u64
    !bend
    ul2 = call @pthread_mutex_unlock(&mutex2)
    !ul2
    !mutex2
    !count
    jmp L_WORK""")
    rep("""L_NOMORE:
    !more
    !idx
    !count""",
"""L_NOMORE:
    !more
    !idx0
    !count""")
    rep("""L_WORK:
    shards = load shared+0 as ptr
    off = mul idx, 8""",
"""L_WORK:
    idx = load cur_slot+0 as u64
    shards = load shared+0 as ptr
    off = mul idx, 8""")
    # par_worker L_ADD tail: unique context with total_slot then L_DONE flush
    rep("""L_ADDPOS:
    !subneg
    ntotal2 = add total, sub
    store total_slot+0, ntotal2 as i64
    !ntotal2
    !total
    !sub
    jmp L_LOOP
L_DONE:
    call @__ts_host_out_flush(state)""",
"""L_ADDPOS:
    !subneg
    ntotal2 = add total, sub
    store total_slot+0, ntotal2 as i64
    !ntotal2
    !total
    !sub
    jmp L_NEXT
L_NEXT:
    cur = load cur_slot+0 as u64
    ncur = add cur, 1
    !cur
    store cur_slot+0, ncur as u64
    bend2 = load end_slot+0 as u64
    hasmore = ult ncur, bend2
    !ncur
    !bend2
    br hasmore -> L_WORK2, L_LOOP2
L_WORK2:
    !hasmore
    jmp L_WORK
L_LOOP2:
    !hasmore
    jmp L_LOOP
L_DONE:
    call @__ts_host_out_flush(state)""")
    # L_ADDERR in par_worker also jmp L_LOOP -> must go L_NEXT; it precedes L_ADDPOS above.
    # The walk_rec L_ADDERR has same shape but followed by its own L_ADDPOS+jmp L_LOOP+L_DONE(!isnull..)
    # par_worker one is the second occurrence; replace only occurrence before our new L_NEXT block.
    old="""    store total_slot+0, ntotal as i64
    !ntotal
    !total
    !sub
    jmp L_LOOP
L_ADDPOS:"""
    if rep_enabled[0]:
        idxs=[i for i in range(len(s)) if s.startswith(old,i)]
        assert len(idxs)>=2,idxs
        i=idxs[-1]
        s=s[:i]+old.replace("jmp L_LOOP","jmp L_NEXT")+s[i+len(old):]

    rep_enabled[0]=mode!="A1"
    # A2 collect arena: thread arena_slot through collect/expand/walk.
    # arena struct: +0 cur ptr, +8 end ptr. Bump alloc in collect shard alloc.
    rep("@__ts_host_collect(dir: ptr, dfd: i32, dbody: ptr, dlen: u64, arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr) -> void:",
        "@__ts_host_collect(dir: ptr, dfd: i32, dbody: ptr, dlen: u64, arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, arena: ptr) -> void:")
    rep("""L_CALLOC:
    asz = add slen2, 17
    shard = call @malloc(asz)
    !asz""",
"""L_CALLOC:
    asz = add slen2, 32
    acur = load arena+0 as ptr
    aend = load arena+8 as ptr
    aneed = ptr_add acur, asz
    afit = ule aneed, aend
    !aend
    br afit -> L_CARENA, L_CARENA_NEW
L_CARENA:
    !afit
    shard = add acur, 0
    !acur
    store arena+0, aneed as ptr
    !aneed
    !asz
    jmp L_CSHARDSET
L_CARENA_NEW:
    !afit
    !acur
    !aneed
    abig = ugt asz, 1048576
    br abig -> L_CARENA_BIG, L_CARENA_BLK
L_CARENA_BIG:
    !abig
    shard = call @malloc(asz)
    !asz
    jmp L_CSHARDSET
L_CARENA_BLK:
    !abig
    ablk = call @malloc(1048576)
    aend2 = ptr_add ablk, 1048576
    store arena+8, aend2 as ptr
    !aend2
    shard = add ablk, 0
    aneed2 = ptr_add ablk, asz
    !ablk
    store arena+0, aneed2 as ptr
    !aneed2
    !asz
    jmp L_CSHARDSET
L_CSHARDSET:""")
    rep("!cnt_slot\n    return\n\n\n@__ts_host_shard_push",
        "!cnt_slot\n    !arena\n    return\n\n\n@__ts_host_shard_push")
    rep("@__ts_host_expand(arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, count0: u64) -> void:",
        "@__ts_host_expand(arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, count0: u64, arena: ptr) -> void:")
    rep("call @__ts_host_collect(xdir, xdfd, xsbody, xslen, narr_slot, ncap_slot, ncnt_slot)",
        "call @__ts_host_collect(xdir, xdfd, xsbody, xslen, narr_slot, ncap_slot, ncnt_slot, arena)")
    rep("    !cnt_slot\n    !count0\n    return",
        "    !cnt_slot\n    !count0\n    !arena\n    return")
    # host_walk: create arena, pass to collect+expand
    rep("""    dbody0 = ptr_add display, 8
    call @__ts_host_collect(dir, dfd, dbody0, dlen, arr_slot, cap_slot, cnt_slot)""",
"""    arena = alloc 16
    store arena+0, 0 as ptr
    store arena+8, 0 as ptr
    dbody0 = ptr_add display, 8
    call @__ts_host_collect(dir, dfd, dbody0, dlen, arr_slot, cap_slot, cnt_slot, arena)""")
    rep("call @__ts_host_expand(arr_slot, cap_slot, cnt_slot, count0)",
        "call @__ts_host_expand(arr_slot, cap_slot, cnt_slot, count0, arena)")
    rep("""L_EMPTY:
    !iszero
    !count
    !path""","""L_EMPTY:
    !iszero
    !count
    !arena
    !path""")
    rep("""    !shared
    !path
    !display
    !pat
    !flags
    !mode
    r = load tot_slot+0 as i64
    return r""","""    !shared
    !arena
    !path
    !display
    !pat
    !flags
    !mode
    r = load tot_slot+0 as i64
    return r""")


    # A2b skip expand when top level is all dirs and >=32 (dir shards balance;
    # serial expand collect of thousands of file shards is the 5000-r wall).
    # sci/src top is mixed dirs+files -> still expands.
    rep("""    arena = alloc 16
    store arena+0, 0 as ptr
    store arena+8, 0 as ptr""","""    arena = alloc 24
    store arena+0, 0 as ptr
    store arena+8, 0 as ptr
    store arena+16, 0 as u64""")
    rep("""L_CSHARD:
    !kzero""","""L_CSHARD:
    !kzero
    ciskind2 = eq kind, 2
    br ciskind2 -> L_CDIRCNT, L_CNOTDIR
L_CDIRCNT:
    !ciskind2
    dcnt = load arena+16 as u64
    ndcnt = add dcnt, 1
    !dcnt
    store arena+16, ndcnt as u64
    !ndcnt
    jmp L_CSHARDGO
L_CNOTDIR:
    !ciskind2
    jmp L_CSHARDGO
L_CSHARDGO:""")
    rep("""L_EXPCHK3:
    !nonzero
    nthr = call @__ts_host_threads()""","""L_EXPCHK3:
    !nonzero
    dcount = load arena+16 as u64
    alldir = eq dcount, count0
    !dcount
    br alldir -> L_EXPCHK4, L_EXPCHK5
L_EXPCHK4:
    !alldir
    manydir = uge count0, 32
    br manydir -> L_NOEXP5, L_EXPCHK6
L_NOEXP5:
    !manydir
    jmp L_NOEXPGO
L_EXPCHK6:
    !manydir
    jmp L_EXPCHK7
L_EXPCHK5:
    !alldir
    jmp L_EXPCHK7
L_EXPCHK7:
    nthr = call @__ts_host_threads()""")
rep_enabled[0]=True
if "B" in mode:
    # B small plain inline function, inserted before grep_buf_core
    small = r'''
@__ts_host_grep_small_plain(data: ptr, dlen: u64, pat: ptr, pref: ptr, preflen: u64, state: ptr) -> i64:
L_ENTRY:
    plen = load pat+0 as u64
    patbody = ptr_add pat, 8
    cnt_slot = stack_alloc 8
    store cnt_slot+0, 0 as i64
    pos_slot = stack_alloc 8
    store pos_slot+0, 0 as u64
    bin_slot = stack_alloc 8
    nul0 = call @memchr(&data, 0, dlen)
    isbin0 = ne nul0, 0
    !nul0
    br isbin0 -> L_SETBIN, L_NOBIN
L_SETBIN:
    !isbin0
    store bin_slot+0, 1 as i64
    jmp L_SLOOP
L_NOBIN:
    !isbin0
    store bin_slot+0, 0 as i64
    jmp L_SLOOP
L_SLOOP:
    pos = load pos_slot+0 as u64
    rem = sub dlen, pos
    enough = uge rem, plen
    br enough -> L_FIND, L_DONE
L_FIND:
    !enough
    startp = ptr_add data, pos
    hit = call @memmem(&startp, rem, &patbody, plen)
    !startp
    !rem
    found = ne hit, 0
    br found -> L_HIT, L_DONE2
L_DONE2:
    !found
    !hit
    !pos
    !data
    !dlen
    !pat
    !pref
    !preflen
    !state
    !plen
    !patbody
    r2 = load cnt_slot+0 as i64
    r2pos = sgt r2, 0
    br r2pos -> L_RET2, L_RET2BIN
L_RET2BIN:
    !r2pos
    bin2 = load bin_slot+0 as i64
    bin2nz = ne bin2, 0
    !bin2
    br bin2nz -> L_RET2NEG, L_RET2B
L_RET2NEG:
    !bin2nz
    !r2
    return -1
L_RET2B:
    !bin2nz
    return r2
L_RET2:
    !r2pos
    return r2
L_HIT:
    !found
    hitu = sub hit, data
    !hit
    ls_slot = stack_alloc 8
    store ls_slot+0, 0 as u64
    hasback = ugt hitu, 0
    br hasback -> L_BACK, L_LSTART0
L_BACK:
    !hasback
    nlp0 = call @memrchr(&data, 10, hitu)
    hasnl0 = ne nlp0, 0
    br hasnl0 -> L_NLFOUND, L_LSTART2
L_NLFOUND:
    !hasnl0
    nloff = sub nlp0, data
    !nlp0
    ls2 = add nloff, 1
    !nloff
    store ls_slot+0, ls2 as u64
    !ls2
    jmp L_LSTART
L_LSTART2:
    !hasnl0
    !nlp0
    jmp L_LSTART
L_LSTART0:
    !hasback
    jmp L_LSTART
L_LSTART:
    !hitu
    lstart = load ls_slot+0 as u64
    lp = ptr_add data, lstart
    lrem = sub dlen, lstart
    nlp = call @memchr(&lp, 10, lrem)
    !lrem
    hasnl = ne nlp, 0
    br hasnl -> L_WITHNL, L_NONL
L_WITHNL:
    !hasnl
    llen = sub nlp, lp
    !nlp
    llen1 = add llen, 1
    !llen
    call @__ts_host_emit_hit(state, pref, preflen, 0, lp, llen1, 0)
    nextpos = add lstart, llen1
    !llen1
    jmp L_ADV
L_NONL:
    !hasnl
    !nlp
    llen = sub dlen, lstart
    call @__ts_host_emit_hit(state, pref, preflen, 0, lp, llen, 1)
    !llen
    nextpos = add dlen, 0
    jmp L_ADV
L_ADV:
    !lp
    !lstart
    cnt = load cnt_slot+0 as i64
    ncnt = add cnt, 1
    store cnt_slot+0, ncnt as i64
    !ncnt
    !cnt
    store pos_slot+0, nextpos as u64
    !nextpos
    !pos
    jmp L_SLOOP
L_DONE:
    !enough
    !rem
    !pos
    !data
    !dlen
    !pat
    !pref
    !preflen
    !state
    !plen
    !patbody
    r = load cnt_slot+0 as i64
    rpos2 = sgt r, 0
    br rpos2 -> L_RET, L_RETBIN
L_RETBIN:
    !rpos2
    bin3 = load bin_slot+0 as i64
    bin3nz = ne bin3, 0
    !bin3
    br bin3nz -> L_RETNEG, L_RETB
L_RETNEG:
    !bin3nz
    !r
    return -1
L_RETB:
    !bin3nz
    return r
L_RET:
    !rpos2
    return r

'''
    rep("@__ts_host_grep_buf_core(", small+"@__ts_host_grep_buf_core(")
    # caller plain defer branch in walk_rec + par_worker (identical text x2):
    # rf3==0 -> rflags=flags+16 then core. Replace with small_plain when pat has no NL and plen>0.
    # We patch L_RF16/L_RPLAIN0/L_RCORE block (appears twice) to branch.
    old = """L_RF16:
    !rplain
    rflags = add flags, 16
    jmp L_RCORE
L_RPLAIN0:
    !rplain
    rflags = add flags, 0
    jmp L_RCORE
L_RCORE:
    rr = call @__ts_host_grep_buf_core(readbuf, rlen, disp, newlen, pat, disp, rpreflen, 0, rflags, state, 1, 0, 1)"""
    # walk_rec version uses newlen; par_worker uses slen. Handle both.
    for ln in ("newlen","slen"):
        o = old.replace("newlen",ln)
        if o not in s: continue
        new = f"""L_RF16:
    !rplain
    ric = and flags, 4
    br ric -> L_RCORE16IC, L_RPAT
L_RCORE16IC:
    !ric
    jmp L_RCORE16GO
L_RPAT:
    !ric
    rplen = load pat+0 as u64
    rpzero = eq rplen, 0
    br rpzero -> L_RCORE16, L_RPATNL
L_RPATNL:
    !rpzero
    rpbody = ptr_add pat, 8
    rpnl = call @memchr(&rpbody, 10, rplen)
    !rpbody
    !rplen
    rhasnl = ne rpnl, 0
    !rpnl
    br rhasnl -> L_RCORE16B, L_RSMALL
L_RSMALL:
    !rhasnl
    rr = call @__ts_host_grep_small_plain(readbuf, rlen, pat, disp, rpreflen, state)
    !rpreflen
    jmp L_RCORECHK
L_RCORE16:
    !rpzero
    !rplen
    jmp L_RCORE16GO
L_RCORE16B:
    !rhasnl
    jmp L_RCORE16GO
L_RCORE16GO:
    rflags = add flags, 16
    rr = call @__ts_host_grep_buf_core(readbuf, rlen, disp, {ln}, pat, disp, rpreflen, 0, rflags, state, 1, 0, 1)
    !rflags
    !rpreflen
    jmp L_RCORECHK
L_RPLAIN0:
    !rplain
    rflags = add flags, 0
    rr = call @__ts_host_grep_buf_core(readbuf, rlen, disp, {ln}, pat, disp, rpreflen, 0, rflags, state, 1, 0, 1)
    !rflags
    !rpreflen
    jmp L_RCORECHK
L_RCORECHK:"""
        # following original lines after old: "    !rflags\n    !rpreflen\n    rrneg = ..."
        s = s.replace(o+"\n    !rflags\n    !rpreflen\n", new+"\n", 1)
        assert "L_RSMALL" in s

if "B" in mode:
        # B2 par_worker file shard: open/prefix directly from shard body (no disp memcpy use),
        # O_NOATIME with plain fallback. Operate only inside par_worker segment.
        pw0=s.index("@__ts_host_par_worker")
        pw1=s.index("@const TSC_PAR_VT",pw0)
        seg=s[pw0:pw1]
        assert "    cp = call @memcpy(&disp, &sbody, slen)\n    !cp\n    !sbody\n" in seg
        seg=seg.replace("    cp = call @memcpy(&disp, &sbody, slen)\n    !cp\n    !sbody\n",
                        "    cp = call @memcpy(&disp, &sbody, slen)\n    !cp\n",1)
        # consume sbody in dir/print branches
        seg=seg.replace("L_DIR:\n    !isdir\n    !kind\n","L_DIR:\n    !isdir\n    !kind\n    !sbody\n",1)
        seg=seg.replace("L_PRINT:\n    !isfiles\n","L_PRINT:\n    !isfiles\n    !sbody\n",1)
        # grep branch: from L_GREP to L_ADD (first) replace disp with sbody, open O_NOATIME+fallback
        g0=seg.index("L_GREP:")
        g1=seg.index("L_ADD:",g0)
        g=seg[g0:g1]
        g=g.replace("    fd = call @open(&disp, 0)\n",
    """    fd0 = call @open(&sbody, 262144)
        okfd0 = sge fd0, 0
        br okfd0 -> L_FDOK, L_FDRETRY
    L_FDRETRY:
        !okfd0
        !fd0
        fd = call @open(&sbody, 0)
        jmp L_FDDONE2
    L_FDOK:
        !okfd0
        fd = add fd0, 0
        !fd0
        jmp L_FDDONE2
    L_FDDONE2:
    """,1)
        # remaining disp refs in grep branch -> sbody, then consume sbody at L_GREPDONE
        g=g.replace("disp","sbody")
        g=g.replace("L_GREPDONE:\n    cl = call @close(fd)\n    !cl\n    !fd\n",
                    "L_GREPDONE:\n    cl = call @close(fd)\n    !cl\n    !fd\n    !sbody\n",1)
        # grep-error path also must consume sbody
        g=g.replace("L_GREPERR:\n    !okfd\n    !fd\n","L_GREPERR:\n    !okfd\n    !fd\n    !sbody\n",1)
        seg=seg[:g0]+g+seg[g1:]
        s=s[:pw0]+seg+s[pw1:]
open(out,"w").write(s)
print(mode,"ok",len(s))
