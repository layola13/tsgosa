import sys
src = open("translate-base.mjs").read()
mode = sys.argv[1]  # e.g. 2_262 2_1m 2_seg 1_262 4_262
out = sys.argv[2]
shard_mb, capkind = mode.split("_")
if capkind.endswith("w8"):
    capkind = capkind[:-2]
reuse = capkind.endswith("r")
if reuse:
    capkind = capkind[:-1]
shard_bytes = int(shard_mb) * 1048576
s = src

def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, (old[:90], s.count(old))
    s = s.replace(old, new, cnt)

# ---- 1. dyn worker function, inserted before TSC_RANGE_VT ----
if capkind == "262":
    capcode = "    capv = add 262144, 0\n"
elif capkind == "1m":
    capcode = "    capv = add 1048576, 0\n"
elif capkind == "seg":
    capcode = "    capv = add seglen, 1048576\n"
else:
    raise SystemExit(capkind)

dyn = """
@__ts_host_range_worker_dyn(shared: ptr) -> i32:
L_ENTRY:
    hint_slot = stack_alloc 8
    store hint_slot+0, -1 as i64
    hpat_slot = stack_alloc 8
    store hpat_slot+0, 0 as u64
    jmp L_CLAIM
L_CLAIM:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    idx = load shared+120 as u64
    ns = load shared+112 as u64
    more = ult idx, ns
    !ns
    br more -> L_TAKE, L_NOMORE
L_NOMORE:
    !more
    !idx
    ul0 = call @pthread_mutex_unlock(&mutex)
    !ul0
    !mutex
    !shared
    return 0
L_TAKE:
    !more
    nidx = add idx, 1
    store shared+120, nidx as u64
    !nidx
    ul = call @pthread_mutex_unlock(&mutex)
    !ul
    !mutex
    ranges = load shared+72 as ptr
    roff = mul idx, 16
    rp = ptr_add ranges, roff
    !roff
    start = load rp+0 as u64
    end = load rp+8 as u64
    !rp
    !ranges
    results = load shared+80 as ptr
    eoff = mul idx, 32
    ep = ptr_add results, eoff
    !eoff
    !results
    !idx
    data = load shared+0 as ptr
    seg = ptr_add data, start
    seglen = sub end, start
    !data
    !start
    !end
CAPCODE    state = alloc 56
    obuf = call @malloc(capv)
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, capv as u64
    !capv
    store state+24, 0 as u64
    store state+32, 1 as u64
    hv = load hint_slot+0 as i64
    store state+40, hv as i64
    !hv
    hp = load hpat_slot+0 as ptr
    store state+48, hp as ptr
    !hp
    pathbody = load shared+88 as ptr
    pathlen = load shared+96 as u64
    pat = load shared+16 as ptr
    prefbody = load shared+24 as ptr
    preflen = load shared+32 as u64
    prefcolon = load shared+40 as i64
    flags2raw = load shared+48 as i64
    flags2 = add flags2raw, 16
    !flags2raw
    cnt = call @__ts_host_grep_buf_core(seg, seglen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags2, state, 1, 0, 0)
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags2
    hv2 = load state+40 as i64
    store hint_slot+0, hv2 as i64
    !hv2
    hp2 = load state+48 as ptr
    store hpat_slot+0, hp2 as ptr
    !hp2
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
    store ep+24, state as ptr
    !state
    !ep
    !seg
    !seglen
    jmp L_CLAIM

""".replace("CAPCODE", capcode)

if reuse:
    dyn = """
@__ts_host_range_worker_dyn(shared: ptr) -> i32:
L_ENTRY:
    wstate = alloc 56
    store wstate+40, -1 as i64
    store wstate+48, 0 as u64
    wobuf_slot = stack_alloc 8
    store wobuf_slot+0, 0 as u64
    wcap_slot = stack_alloc 8
    store wcap_slot+0, 0 as u64
    jmp L_CLAIM
L_CLAIM:
    mutex = ptr_add shared, 128
    lk = call @pthread_mutex_lock(&mutex)
    !lk
    idx = load shared+120 as u64
    ns = load shared+112 as u64
    more = ult idx, ns
    !ns
    br more -> L_TAKE, L_NOMORE
L_NOMORE:
    !more
    !idx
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
    ranges = load shared+72 as ptr
    roff = mul idx, 16
    rp = ptr_add ranges, roff
    !roff
    start = load rp+0 as u64
    end = load rp+8 as u64
    !rp
    !ranges
    results = load shared+80 as ptr
    eoff = mul idx, 32
    ep = ptr_add results, eoff
    !eoff
    !results
    !idx
    data = load shared+0 as ptr
    seg = ptr_add data, start
    seglen = sub end, start
    !data
    !start
    !end
CAPCODE    wobuf = load wobuf_slot+0 as ptr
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
    cnt = call @__ts_host_grep_buf_core(seg, seglen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags2, wstate, 1, 0, 0)
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags2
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
    small = ule olen, 65536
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
    !seg
    !seglen
    jmp L_CLAIM

""".replace("CAPCODE", capcode)

rep("@const TSC_RANGE_VT = vtable { call = @__ts_host_range_worker }",
    dyn + "@const TSC_RANGE_VT = vtable { call = @__ts_host_range_worker }")

# ---- 2. dispatch at range_worker entry ----
rep("""@__ts_host_range_worker(shared: ptr) -> i32:
L_ENTRY:
    mutex = ptr_add shared, 128""",
"""@__ts_host_range_worker(shared: ptr) -> i32:
L_ENTRY:
    dflags = load shared+48 as i64
    dplain = and dflags, 15
    !dflags
    br dplain -> L_OLDGO, L_DYNCHK
L_DYNCHK:
    !dplain
    dns = load shared+112 as u64
    dnw = load shared+56 as u64
    dmore = ugt dns, dnw
    !dns
    !dnw
    br dmore -> L_DYNON, L_OLDGO2
L_DYNON:
    !dmore
    dr = call @__ts_host_range_worker_dyn(shared)
    !shared
    return dr
L_OLDGO2:
    !dmore
    jmp L_OLDGO3
L_OLDGO:
    !dplain
    jmp L_OLDGO3
L_OLDGO3:
    mutex = ptr_add shared, 128""")

# ---- 3. grep_buf_par: ns param, ranges/results/flush over ns ----
a = s.index("@__ts_host_grep_buf_par(")
b = s.index("@__ts_host_grep_buf(", a)
par = s[a:b]
def prep(old, new, cnt=1):
    global par
    assert par.count(old) >= cnt, (old[:90], par.count(old))
    par = par.replace(old, new, cnt)
prep("state: ptr, nw: u64) -> i64:", "state: ptr, nw: u64, ns: u64) -> i64:")
prep("    rbytes = mul nw, 16", "    rbytes = mul ns, 16")
prep("    more = ult i, nw", "    more = ult i, ns")
prep("    emore = ult ei, nw", "    emore = ult ei, ns")
prep("    last = sub nw, 1", "    last = sub ns, 1")
prep("    ebytes = mul nw, 32", "    ebytes = mul ns, 32")
prep("""    store shared+88, pathbody as ptr
    store shared+96, pathlen as u64""",
"""    store shared+88, pathbody as ptr
    store shared+96, pathlen as u64
    store shared+112, ns as u64
    store shared+120, 0 as u64""")
prep("    fmore = ult fi, nw", "    fmore = ult fi, ns")
prep("    spmore = ult spi, nw", "    spmore = ult spi, ns")
prep("""    !state
    !nw
    return total""",
"""    !state
    !nw
    !ns
    return total""")
s = s[:a] + par + s[b:]

# ---- 4. grep_buf: compute ns, pass to par ----
rep("""L_USENW2:
    !over
    !nwcapu
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, maxnw)
    !maxnw
    jmp L_RET
L_USENW:
    !over
    !maxnw
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, nwcapu)
    !nwcapu
    jmp L_RET""",
"""L_USENW2:
    !over
    !nwcapu
    store nwcap_slot+0, maxnw as u64
    !maxnw
    jmp L_NSCALC
L_USENW:
    !over
    !maxnw
    jmp L_NSCALC
L_NSCALC:
    nwv = load nwcap_slot+0 as u64
    ns_slot = stack_alloc 8
    store ns_slot+0, nwv as u64
    plain15 = and flags, 15
    br plain15 -> L_NSSTATIC, L_NSDYN
L_NSSTATIC:
    !plain15
    jmp L_PARGO
L_NSDYN:
    !plain15
    ns0 = udiv dlen, SHARDBYTES
    nslow = ule ns0, nwv
    br nslow -> L_NSKEEP, L_NSCHKHI
L_NSKEEP:
    !nslow
    !ns0
    jmp L_PARGO
L_NSCHKHI:
    !nslow
    nshi = ugt ns0, 64
    br nshi -> L_NSCAP64, L_NSSET
L_NSCAP64:
    !nshi
    !ns0
    store ns_slot+0, 64 as u64
    jmp L_PARGO
L_NSSET:
    !nshi
    store ns_slot+0, ns0 as u64
    !ns0
    jmp L_PARGO
L_PARGO:
    nsv = load ns_slot+0 as u64
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, nwv, nsv)
    !nsv
    !nwv
    jmp L_RET""".replace("SHARDBYTES", str(shard_bytes)))

if mode.endswith("w8"):
    rep("    over7 = ugt nwc0, 7", "    over7 = ugt nwc0, 8")
    rep("    store nwcap_slot+0, 7 as u64", "    store nwcap_slot+0, 8 as u64")

open(out, "w").write(s)
print("patched", mode, len(s))
