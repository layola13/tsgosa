#!/usr/bin/env python3
# sagrep low parallel fixed-layer futex reduction (muse DM 57936).
# Pricing: mutex128 WAIT 310/WAKE 544, cond_done WAIT 219, cond_win WAIT 55
# (strace detailed, low t8 ns=381). Flusher = 152 mutex waits + all cond waits.
# JEV jev-1.14.0 C_batch_only confidence 0.35 (C 0.51/B 0.23/A 0.17/D 0.09):
# ship batch flush only. v1/v3 built for measurement evidence only.
# v1 = PTHREAD_MUTEX_ADAPTIVE_NP init for shared mutex128 (pread + buf_par).
# v2 = flusher batch flush: one lock scan (existing), collect k lag-eligible
#      shards (k<=32), advance flushed += k + broadcast once under first lock,
#      write k buffers outside lock, one lock batch freelist push.
# v3 = v2 + v1.
# Regenerates translate-<variant>.mjs from translate-base.mjs (main b46428f8).
import sys

variant = sys.argv[1]
assert variant in ("v1", "v2", "v3"), variant
src = open('translate-base.mjs').read()

def rep(old, new, n=1):
    global src
    c = src.count(old)
    assert c == n, (c, old[:80])
    src = src.replace(old, new)

def span(start_marker, end_marker, new_block, after=None):
    global src
    base = src.index(after) if after else 0
    i = src.index(start_marker, base)
    j = src.index(end_marker, i) + len(end_marker)
    src = src[:i] + new_block + src[j:]

# ---------------- v1 adaptive mutex ----------------
if variant in ("v1", "v3"):
    rep("""@extern pthread_mutex_lock(&m: ptr) -> i32
@extern pthread_mutex_unlock(&m: ptr) -> i32""",
"""@extern pthread_mutex_lock(&m: ptr) -> i32
@extern pthread_mutex_unlock(&m: ptr) -> i32
@extern pthread_mutex_init(&m: ptr, attr: ptr) -> i32
@extern pthread_mutexattr_init(attr: ptr) -> i32
@extern pthread_mutexattr_settype(attr: ptr, type: i32) -> i32
@extern pthread_mutexattr_destroy(attr: ptr) -> i32""")
    # both shared setups (pread_par + buf_par): init mutex128 adaptive
    rep("""    shared = alloc 320
    ms2 = call @memset(&shared, 0, 320)
    !ms2""",
"""    shared = alloc 320
    ms2 = call @memset(&shared, 0, 320)
    !ms2
    mattr_slot = stack_alloc 8
    mai = call @pthread_mutexattr_init(mattr_slot)
    !mai
    mast = call @pthread_mutexattr_settype(mattr_slot, 3)
    !mast
    mmutex = ptr_add shared, 128
    mmi = call @pthread_mutex_init(&mmutex, mattr_slot)
    !mmi
    !mmutex
    mad = call @pthread_mutexattr_destroy(mattr_slot)
    !mad""", n=2)

# ---------------- v2 batch flush ----------------
if variant in ("v2", "v3"):
    # batch arrays + slots at SPAWNDONE
    rep("""    bk_slot = stack_alloc 8
    store bk_slot+0, -1 as i64
    jmp L_FLUSHLOOP""",
"""    bk_slot = stack_alloc 8
    store bk_slot+0, -1 as i64
    bb_slot = stack_alloc 8
    bbufs0 = alloc 256
    store bb_slot+0, bbufs0 as ptr
    !bbufs0
    bl_slot = stack_alloc 8
    blens0 = alloc 256
    store bl_slot+0, blens0 as ptr
    !blens0
    bc_slot = stack_alloc 8
    bcaps0 = alloc 256
    store bc_slot+0, bcaps0 as ptr
    !bcaps0
    bk2_slot = stack_alloc 8
    store bk2_slot+0, 0 as u64
    bi2_slot = stack_alloc 8
    store bi2_slot+0, 0 as u64
    jmp L_FLUSHLOOP""")

    batch = """L_DOFLUSH:
    bnext = load next_slot+0 as u64
    bcontig = load contig_slot+0 as u64
    bkmax0 = sub bcontig, bnext
    bkcap = ugt bkmax0, 32
    br bkcap -> L_BKCAP, L_BKKEEP
L_BKCAP:
    !bkcap
    !bkmax0
    store bk2_slot+0, 32 as u64
    jmp L_BFRONT
L_BKKEEP:
    !bkcap
    store bk2_slot+0, bkmax0 as u64
    !bkmax0
    jmp L_BFRONT
L_BFRONT:
    bprev = sub bcontig, 1
    bpoff = mul bprev, 32
    !bprev
    bpep = ptr_add results, bpoff
    !bpoff
    bprs = load bpep+24 as ptr
    !bpep
    bfront = load bprs+48 as u64
    !bprs
    store bi2_slot+0, 0 as u64
    jmp L_BCOLLECT
L_BCOLLECT:
    bi = load bi2_slot+0 as u64
    bk = load bk2_slot+0 as u64
    bmore = ult bi, bk
    !bk
    br bmore -> L_BCAND, L_BCOLLECTDONE
L_BCAND:
    !bmore
    bfirst = eq bi, 0
    br bfirst -> L_BTAKE0, L_BLAGCHK
L_BTAKE0:
    !bfirst
    jmp L_BTAKE
L_BLAGCHK:
    !bfirst
    ball = uge bcontig, ns
    br ball -> L_BTAKE2, L_BLAGGO
L_BTAKE2:
    !ball
    jmp L_BTAKE
L_BLAGGO:
    !ball
    bidx = add bnext, bi
    boff = mul bidx, 32
    !bidx
    bep = ptr_add results, boff
    !boff
    brs = load bep+24 as ptr
    !bep
    bend = load brs+48 as u64
    !brs
    bneed = add bend, 98304
    !bend
    blagok = uge bfront, bneed
    !bneed
    br blagok -> L_BTAKE3, L_BSTOP
L_BTAKE3:
    !blagok
    jmp L_BTAKE
L_BSTOP:
    !blagok
    store bk2_slot+0, bi as u64
    !bi
    jmp L_BCOLLECTDONE2
L_BTAKE:
    bidx2 = add bnext, bi
    boff2 = mul bidx2, 32
    !bidx2
    bep2 = ptr_add results, boff2
    !boff2
    bcnt = load bep2+0 as i64
    btot = load total_slot+0 as i64
    bntot = add btot, bcnt
    !btot
    !bcnt
    store total_slot+0, bntot as i64
    !bntot
    brs2 = load bep2+24 as ptr
    !bep2
    bbuf = load brs2+0 as ptr
    blen = load brs2+8 as u64
    bcap = load brs2+16 as u64
    bend2 = load brs2+48 as u64
    !brs2
    store frontier_slot+0, bend2 as u64
    !bend2
    bioff = mul bi, 8
    bbufs = load bb_slot+0 as ptr
    bbp = ptr_add bbufs, bioff
    !bbufs
    store bbp+0, bbuf as ptr
    !bbp
    !bbuf
    blens = load bl_slot+0 as ptr
    blp = ptr_add blens, bioff
    !blens
    store blp+0, blen as u64
    !blp
    !blen
    bcaps = load bc_slot+0 as ptr
    bcp = ptr_add bcaps, bioff
    !bcaps
    store bcp+0, bcap as u64
    !bcp
    !bcap
    !bioff
    bni = add bi, 1
    store bi2_slot+0, bni as u64
    !bni
    !bi
    jmp L_BCOLLECT
L_BCOLLECTDONE:
    !bmore
    jmp L_BCOLLECTDONE2
L_BCOLLECTDONE2:
    !bfront
    !bcontig
    bkf = load bk2_slot+0 as u64
    bnnext = add bnext, bkf
    !bnext
    !bkf
    store next_slot+0, bnnext as u64
    store shared+224, bnnext as u64
    store shared+232, 24 as u64
    !bnnext
    bwcnt = load shared+304 as u64
    bwhas = ne bwcnt, 0
    !bwcnt
    br bwhas -> L_BBC, L_BBCNO
L_BBC:
    !bwhas
    bcond = ptr_add shared, 240
    bcb = call @pthread_cond_broadcast(&bcond)
    !bcb
    !bcond
    jmp L_BBCDONE
L_BBCNO:
    !bwhas
    jmp L_BBCDONE
L_BBCDONE:
    bul = call @pthread_mutex_unlock(&mutex)
    !bul
    !mutex
    store bi2_slot+0, 0 as u64
    jmp L_BWRITE
L_BWRITE:
    bwi = load bi2_slot+0 as u64
    bwk = load bk2_slot+0 as u64
    bwmore = ult bwi, bwk
    !bwk
    br bwmore -> L_BWRITEBODY, L_BWRITEDONE
L_BWRITEBODY:
    !bwmore
    bcntchk = and flags, 2
    br bcntchk -> L_BWRITENEXT, L_BWRITE GO
L_BWRITENEXT:
    !bcntchk
    jmp L_BWRITEADV
L_BWRITE GO:
    !bcntchk
    bwioff = mul bwi, 8
    bwbufs = load bb_slot+0 as ptr
    bwbpp = ptr_add bwbufs, bwioff
    !bwbufs
    bwbuf = load bwbpp+0 as ptr
    !bwbpp
    bwlens = load bl_slot+0 as ptr
    bwlpp = ptr_add bwlens, bwioff
    !bwlens
    bwlen = load bwlpp+0 as u64
    !bwlpp
    !bwioff
    call @__ts_host_out(state, bwbuf, bwlen)
    !bwbuf
    !bwlen
    call @__ts_host_out_maybe_flush(state)
    jmp L_BWRITEADV
L_BWRITEADV:
    bnwi = add bwi, 1
    store bi2_slot+0, bnwi as u64
    !bnwi
    !bwi
    jmp L_BWRITE
L_BWRITEDONE:
    !bwmore
    !bwi
    bmutex3 = ptr_add shared, 128
    blk3 = call @pthread_mutex_lock(&bmutex3)
    !blk3
    store bi2_slot+0, 0 as u64
    jmp L_BPUSH
L_BPUSH:
    bpi = load bi2_slot+0 as u64
    bpk = load bk2_slot+0 as u64
    bpmore = ult bpi, bpk
    !bpk
    br bpmore -> L_BPUSHBODY, L_BPUSHDONE
L_BPUSHBODY:
    !bpmore
    bpioff = mul bpi, 8
    bpbufs = load bb_slot+0 as ptr
    bpbpp = ptr_add bpbufs, bpioff
    !bpbufs
    bpbuf = load bpbpp+0 as ptr
    !bpbpp
    bpcaps = load bc_slot+0 as ptr
    bpcpp = ptr_add bpcaps, bpioff
    !bpcaps
    bpcap = load bpcpp+0 as u64
    !bpcpp
    !bpioff
    bpushok = uge bpcap, 16
    br bpushok -> L_BFPUSH, L_BFFREE
L_BFPUSH:
    !bpushok
    boldhead = load shared+288 as ptr
    store bpbuf+0, boldhead as ptr
    !boldhead
    store bpbuf+8, bpcap as u64
    !bpcap
    store shared+288, bpbuf as ptr
    !bpbuf
    jmp L_BPUSHADV
L_BFFREE:
    !bpushok
    !bpcap
    call @free(&bpbuf)
    !bpbuf
    jmp L_BPUSHADV
L_BPUSHADV:
    bnpi = add bpi, 1
    store bi2_slot+0, bnpi as u64
    !bnpi
    !bpi
    jmp L_BPUSH
L_BPUSHDONE:
    !bpmore
    !bpi
    bul3 = call @pthread_mutex_unlock(&bmutex3)
    !bul3
    !bmutex3
    jmp L_FLUSHLOOP
L_BINPATH:"""
    # fix accidental space in label name
    batch = batch.replace("L_BWRITE GO", "L_BWRITEGO")
    span("L_DOFLUSH:\n    next4 = load next_slot+0 as u64",
         "    jmp L_FLUSHLOOP\nL_BINPATH:", batch,
         after="L_SPAWNDONE:")

open(f'translate-{variant}.mjs', 'w').write(src)
print(f"patched {variant} ok")
