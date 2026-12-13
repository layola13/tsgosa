#!/usr/bin/env python3
# sci/-r vs bgrep (JEV A_emit_flush_cap5_expand2 0.39):
# collect/expand serial ~0.27ms, parallel expand worse.
# 1) fused plain emit_hit: one reserve + memcpy parts
#    per hit instead of 2 out() calls (13532 hits).
# 2) walk cap 4 -> 5 for 256<=shards<512.
#    Ablation: flush 240K and second expand both
#    hurt (pipe drain / serial collect), dropped.
# 4) shard/arr via malloc (no SA alloc zeroing).
import sys
from pathlib import Path

EMIT_HIT = '''
@__ts_host_emit_hit(state: ptr, pref: ptr, preflen: u64, prefcolon: i64, line: ptr, linelen: u64, neednl: i64) -> void:
L_ENTRY:
    dyn = load state+32 as u64
    isdyn = ne dyn, 0
    !dyn
    br isdyn -> L_DYN, L_OLD
L_OLD:
    !isdyn
    haspref = ugt preflen, 0
    br haspref -> L_OPREF, L_ONOPREF
L_OPREF:
    !haspref
    call @__ts_host_out(state, pref, preflen)
    jmp L_OPC
L_ONOPREF:
    !haspref
    jmp L_OPC
L_OPC:
    pc = ne prefcolon, 0
    br pc -> L_OCOL, L_ONOCOL
L_OCOL:
    !pc
    call @__ts_host_out(state, &TSC_COLON, 1)
    jmp L_OLINE
L_ONOCOL:
    !pc
    jmp L_OLINE
L_OLINE:
    call @__ts_host_out(state, line, linelen)
    nn = ne neednl, 0
    br nn -> L_ONL, L_ODONE
L_ONL:
    !nn
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_RET
L_ODONE:
    !nn
    jmp L_RET
L_DYN:
    !isdyn
    total_slot = stack_alloc 8
    t0 = add preflen, linelen
    store total_slot+0, t0 as u64
    !t0
    pc2 = ne prefcolon, 0
    br pc2 -> L_PC1, L_PC0
L_PC1:
    !pc2
    t1 = load total_slot+0 as u64
    t2 = add t1, 1
    store total_slot+0, t2 as u64
    !t2
    !t1
    jmp L_NNCHK
L_PC0:
    !pc2
    jmp L_NNCHK
L_NNCHK:
    nn2 = ne neednl, 0
    br nn2 -> L_NN1, L_NN0
L_NN1:
    !nn2
    t3 = load total_slot+0 as u64
    t4 = add t3, 1
    store total_slot+0, t4 as u64
    !t4
    !t3
    jmp L_RESERVE
L_NN0:
    !nn2
    jmp L_RESERVE
L_RESERVE:
    curlen = load state+8 as u64
    total = load total_slot+0 as u64
    need = add curlen, total
    cap = load state+16 as u64
    fits = ule need, cap
    br fits -> L_APP0, L_GROW
L_GROW:
    !fits
    ncap = mul cap, 2
    !cap
    enough = uge ncap, need
    br enough -> L_G1, L_G2
L_G2:
    !enough
    !ncap
    ncap2 = add need, 0
    jmp L_GGO
L_G1:
    !enough
    ncap2 = add ncap, 0
    !ncap
    jmp L_GGO
L_GGO:
    nbuf = call @malloc(ncap2)
    store state+16, ncap2 as u64
    !ncap2
    obuf = load state+0 as ptr
    cp0 = call @memcpy(&nbuf, &obuf, curlen)
    !cp0
    !obuf
    store state+0, nbuf as ptr
    !nbuf
    jmp L_APP
L_APP0:
    !fits
    !cap
    jmp L_APP
L_APP:
    buf = load state+0 as ptr
    pos_slot = stack_alloc 8
    store pos_slot+0, curlen as u64
    haspref2 = ugt preflen, 0
    br haspref2 -> L_CPREF, L_CNOPREF
L_CPREF:
    !haspref2
    pos1 = load pos_slot+0 as u64
    dst1 = ptr_add buf, pos1
    cp1 = call @memcpy(&dst1, &pref, preflen)
    !cp1
    !dst1
    npos1 = add pos1, preflen
    store pos_slot+0, npos1 as u64
    !npos1
    !pos1
    jmp L_CPC
L_CNOPREF:
    !haspref2
    jmp L_CPC
L_CPC:
    pc3 = ne prefcolon, 0
    br pc3 -> L_CCOL, L_CNOCOL
L_CCOL:
    !pc3
    pos2 = load pos_slot+0 as u64
    dst2 = ptr_add buf, pos2
    c8 = trunc 58 as u8
    store dst2+0, c8 as u8
    !c8
    !dst2
    npos2 = add pos2, 1
    store pos_slot+0, npos2 as u64
    !npos2
    !pos2
    jmp L_CLINE
L_CNOCOL:
    !pc3
    jmp L_CLINE
L_CLINE:
    pos3 = load pos_slot+0 as u64
    dst3 = ptr_add buf, pos3
    cp3 = call @memcpy(&dst3, &line, linelen)
    !cp3
    !dst3
    npos3 = add pos3, linelen
    store pos_slot+0, npos3 as u64
    !npos3
    !pos3
    nn3 = ne neednl, 0
    br nn3 -> L_CNL, L_CNONL
L_CNL:
    !nn3
    pos4 = load pos_slot+0 as u64
    dst4 = ptr_add buf, pos4
    n8 = trunc 10 as u8
    store dst4+0, n8 as u8
    !n8
    !dst4
    npos4 = add pos4, 1
    store pos_slot+0, npos4 as u64
    !npos4
    !pos4
    jmp L_FIN
L_CNONL:
    !nn3
    jmp L_FIN
L_FIN:
    posf = load pos_slot+0 as u64
    store state+8, posf as u64
    !posf
    !buf
    !curlen
    !total
    !need
    jmp L_RET
L_RET:
    !state
    !pref
    !preflen
    !prefcolon
    !line
    !linelen
    !neednl
    return

'''

BIN_NOTICE = '''
@__ts_host_bin_notice(state: ptr, pathbody: ptr, pathlen: u64) -> void:
L_ENTRY:
    mutex = load state+24 as ptr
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
    w1 = call @write(2, &TSC_BIN_PRE, 12)
    !w1
    w2 = call @write(2, &pathbody, pathlen)
    !w2
    w3 = call @write(2, &TSC_BIN_POST, 9)
    !w3
    mutex2 = load state+24 as ptr
    hasmutex2 = ne mutex2, 0
    br hasmutex2 -> L_UNLOCK, L_DONE
L_UNLOCK:
    !hasmutex2
    ul = call @pthread_mutex_unlock(&mutex2)
    !ul
    !mutex2
    jmp L_DONE2
L_DONE:
    !hasmutex2
    !mutex2
    jmp L_DONE2
L_DONE2:
    !mutex
    !state
    !pathbody
    !pathlen
    return

'''


def patch(s):
    def rep(old, new, n=1):
        nonlocal s
        assert s.count(old) == n, (s.count(old), old[:70])
        s = s.replace(old, new)
    # 1a insert emit_hit before out_num
    rep("\n@__ts_host_out_num(state: ptr, v: u64) -> void:",
        EMIT_HIT + "@__ts_host_out_num(state: ptr, v: u64) -> void:")
    # 1b fused caller for non-n emit
    rep("""L_EMIT2:
    !binflag
    haspref = ugt preflen, 0""",
        """L_EMIT2:
    !binflag
    isn2 = and flags, 1
    br isn2 -> L_EMITNOLD, L_EMITFUSED
L_EMITFUSED:
    !isn2
    lend2 = add lstart, llen
    hasnl4 = ult lend2, dlen
    !lend2
    br hasnl4 -> L_EF1, L_EF0
L_EF1:
    !hasnl4
    llen2 = add llen, 1
    call @__ts_host_emit_hit(state, prefbody, preflen, prefcolon, startp, llen2, 0)
    !llen2
    jmp L_ADV2
L_EF0:
    !hasnl4
    call @__ts_host_emit_hit(state, prefbody, preflen, prefcolon, startp, llen, 1)
    jmp L_ADV2
L_EMITNOLD:
    haspref = ugt preflen, 0""")
    rep("""L_EMITNCHK:
    isn2 = and flags, 1
    br isn2 -> L_EMITN, L_EMITLINE""",
        """L_EMITNCHK:
    jmp L_EMITN""")
    # 3a cap5 + wider shard range
    rep("    store nw_slot+0, 4 as u64", "    store nw_slot+0, 5 as u64")
    # 4 malloc shards/arr
    rep("    shard = alloc asz", "    shard = call @malloc(asz)")
    rep("    narr = alloc nbytes", "    narr = call @malloc(nbytes)", n=2)
    rep("    narr0 = alloc 512", "    narr0 = call @malloc(512)")
    rep("    arr0 = alloc 512", "    arr0 = call @malloc(512)")

    # 5 binary notice: 3 stderr writes under state mutex
    rep("""    w1 = call @write(2, &TSC_BIN_PRE, 12)
    !w1
    w2 = call @write(2, &pathbody, pathlen)
    !w2
    w3 = call @write(2, &TSC_BIN_POST, 9)
    !w3""",
        "    call @__ts_host_bin_notice(state, pathbody, pathlen)", n=2)
    rep("""    cww1 = call @write(2, &TSC_BIN_PRE, 12)
    !cww1
    cww2 = call @write(2, &pathbody, pathlen)
    !cww2
    cww3 = call @write(2, &TSC_BIN_POST, 9)
    !cww3""",
        "    call @__ts_host_bin_notice(state, pathbody, pathlen)")
    rep("\n@__ts_host_out_num(state: ptr, v: u64) -> void:",
        BIN_NOTICE + "@__ts_host_out_num(state: ptr, v: u64) -> void:")
    return s

if __name__ == "__main__":
    for name in ("translate.mjs", "host_prelude.sa"):
        p = Path(__file__).parent / name
        s = p.read_text()
        p.write_text(patch(s))
        print("patched", name)
