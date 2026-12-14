#!/usr/bin/env python3
# sagrep high/-i segment patch (muse 53772, JEV C_both 0.78).
# Regenerates translate.mjs from base 8feac14e (task-residual).
# Modes: a = icase pread gate; b = per-hit trim; c = both.
import sys

mode = sys.argv[1] if len(sys.argv) > 1 else "c"
src = open("translate-base.mjs").read()

def rep(old, new, n=1):
    global src
    c = src.count(old)
    assert c == n, f"anchor count {c} != {n}: {old[:80]!r}"
    src = src.replace(old, new)

if mode in ("a", "c"):
    # A: pure -i (flags&15==4) joins pread gate at both grep_fd sites.
    rep("""    pdok2 = eq pdplain, 2
    br pdok2 -> L_FDPDOK2, L_FDMMAPGO0
L_FDPDOK2:
    !pdok2
    jmp L_FDPREADCHK""",
        """    pdok2 = eq pdplain, 2
    br pdok2 -> L_FDPDOK2, L_FDPDCHK4
L_FDPDOK2:
    !pdok2
    jmp L_FDPREADCHK
L_FDPDCHK4:
    !pdok2
    pdok4 = eq pdplain, 4
    br pdok4 -> L_FDPDOK4, L_FDMMAPGO0
L_FDPDOK4:
    !pdok4
    jmp L_FDPREADCHK""")
    rep("""    pdok22 = eq pdplain2, 2
    br pdok22 -> L_MPDOK2, L_MMAPGO0
L_MPDOK2:
    !pdok22
    jmp L_MPREADCHK""",
        """    pdok22 = eq pdplain2, 2
    br pdok22 -> L_MPDOK2, L_MPDCHK4
L_MPDOK2:
    !pdok22
    jmp L_MPREADCHK
L_MPDCHK4:
    !pdok22
    pdok24 = eq pdplain2, 4
    br pdok24 -> L_MPDOK4, L_MMAPGO0
L_MPDOK4:
    !pdok24
    jmp L_MPREADCHK""")

if mode in ("b", "c"):
    # B0: run-coalesce slots init in grep_buf_core L_SCAN.
    rep("""    hint_slot = stack_alloc 8
    store hint_slot+0, 0 as i64
    chint = load state+40 as i64""",
        """    hint_slot = stack_alloc 8
    store hint_slot+0, 0 as i64
    run_start_slot = stack_alloc 8
    store run_start_slot+0, 0 as u64
    run_end_slot = stack_alloc 8
    store run_end_slot+0, 0 as u64
    run_neednl_slot = stack_alloc 8
    store run_neednl_slot+0, 0 as i64
    chint = load state+40 as i64""")

    # B2: line-start fast check data[hit-1]==NL skips memrchr.
    rep("""    backlen = sub hitu, pos
    !hitu
    hasback = ugt backlen, 0
    br hasback -> L_MEMRCHR, L_LSTART0""",
        """    backlen = sub hitu, pos
    !hitu
    hasback = ugt backlen, 0
    br hasback -> L_BACKCHK, L_LSTART0
L_BACKCHK:
    !hasback
    hitu3 = load ls_slot+0 as u64
    previdx = sub hitu3, 1
    !hitu3
    prevp = ptr_add data, previdx
    !previdx
    prevb = load prevp+0 as u8
    !prevp
    hasback = eq prevb, 10
    !prevb
    br hasback -> L_LSTART0B2, L_MEMRCHR
L_LSTART0B2:
    !hasback
    !backlen
    jmp L_LSTART""")

    # B1: run-coalesce emit for no-prefix/no-colon fused emit.
    rep("""L_EMITFUSED:
    !isn2
    lend2 = add lstart, llen
    hasnl4 = ult lend2, dlen
    !lend2
    br hasnl4 -> L_EF1, L_EF0""",
        """L_EMITFUSED:
    !isn2
    haspref2 = ugt preflen, 0
    br haspref2 -> L_EFOLD, L_EFCHKCOL
L_EFCHKCOL:
    !haspref2
    hascol2 = ne prefcolon, 0
    br hascol2 -> L_EFOLD2, L_EFRUN
L_EFOLD:
    !haspref2
    jmp L_EFOLDGO
L_EFOLD2:
    !hascol2
    jmp L_EFOLDGO
L_EFOLDGO:
    lend2 = add lstart, llen
    hasnl4 = ult lend2, dlen
    !lend2
    br hasnl4 -> L_EF1, L_EF0
L_EFRUN:
    !hascol2
    lend3 = add lstart, llen
    hasnl5 = ult lend3, dlen
    !lend3
    br hasnl5 -> L_EFRUNNL, L_EFRUNNONL
L_EFRUNNL:
    !hasnl5
    lineend = add lstart, llen
    lineend2 = add lineend, 1
    !lineend
    neednlv = add 0, 0
    jmp L_EFRUNGO
L_EFRUNNONL:
    !hasnl5
    lineend2 = add lstart, llen
    neednlv = add 1, 0
    jmp L_EFRUNGO
L_EFRUNGO:
    runend = load run_end_slot+0 as u64
    contig = eq lstart, runend
    br contig -> L_EFEXTEND, L_EFFLUSHCHK
L_EFEXTEND:
    !contig
    !runend
    store run_end_slot+0, lineend2 as u64
    !lineend2
    store run_neednl_slot+0, neednlv as i64
    !neednlv
    jmp L_ADV2
L_EFFLUSHCHK:
    !contig
    hasrun = ugt runend, 0
    br hasrun -> L_EFFLUSH, L_EFSTART
L_EFFLUSH:
    !hasrun
    runstart = load run_start_slot+0 as u64
    runlen = sub runend, runstart
    runp = ptr_add data, runstart
    !runstart
    call @__ts_host_out(state, runp, runlen)
    !runp
    !runlen
    !runend
    rneednl = load run_neednl_slot+0 as i64
    rnn = ne rneednl, 0
    !rneednl
    br rnn -> L_EFFLUSHNL, L_EFSTART2B
L_EFFLUSHNL:
    !rnn
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_EFSTART2
L_EFSTART2B:
    !rnn
    jmp L_EFSTART2
L_EFSTART:
    !hasrun
    !runend
    jmp L_EFSTART2
L_EFSTART2:
    store run_start_slot+0, lstart as u64
    store run_end_slot+0, lineend2 as u64
    !lineend2
    store run_neednl_slot+0, neednlv as i64
    !neednlv
    jmp L_ADV2""")

    # B3a: drop per-hit defer-bin NUL span memchr.
    rep("""L_NULSPAN2:
    !f16b
    binv7 = load bin_slot+0 as i64
    br binv7 -> L_ADV2GO1, L_NULGO2
L_ADV2GO1:
    !binv7
    jmp L_ADV2GO
L_NULGO2:
    !binv7
    sp7 = ptr_add data, pos
    slen7 = sub nextpos2, pos
    nulp7 = call @memchr(&sp7, 0, slen7)
    !slen7
    !sp7
    has7 = ne nulp7, 0
    !nulp7
    br has7 -> L_NULSET2, L_ADV2GO2
L_NULSET2:
    !has7
    store bin_slot+0, 1 as i64
    jmp L_ADV2GO
L_ADV2GO2:
    !has7
    jmp L_ADV2GO""",
        """L_NULSPAN2:
    !f16b
    jmp L_ADV2GO""")

    # B3b: drop notfound window NUL memchr (keep window advance).
    rep("""L_NULGO:
    !binv9
    sp9 = ptr_add data, pos
    cend9b = load cend_slot+0 as u64
    slen9 = sub cend9b, pos
    !cend9b
    nulp9 = call @memchr(&sp9, 0, slen9)
    !slen9
    !sp9
    has9 = ne nulp9, 0
    !nulp9
    br has9 -> L_NULSET, L_NULDONE
L_NULSET:
    !has9
    store bin_slot+0, 1 as i64
    jmp L_WINCHK9
L_NULDONE:
    !has9
    jmp L_WINCHK9""",
        """L_NULGO:
    !binv9
    jmp L_WINCHK9""")

    # B3c + B1 final: at L_DONE, one segment NUL memchr (defer-bin)
    # and pending run flush, before count/emit-final handling.
    rep("""L_DONEB:
    !has
    jmp L_DONE
L_DONE:
    cnt3 = load cnt_slot+0 as i64
    doemit = ne emit_final, 0""",
        """L_DONEB:
    !has
    jmp L_DONE
L_DONE:
    f16d = and flags, 16
    br f16d -> L_DONEBINCHK, L_DONERUN0
L_DONEBINCHK:
    !f16d
    binvd = load bin_slot+0 as i64
    br binvd -> L_DONEBIN1, L_DONEBINSCAN
L_DONEBIN1:
    !binvd
    jmp L_DONERUN
L_DONEBINSCAN:
    !binvd
    nuld = call @memchr(&data, 0, dlen)
    isbind = ne nuld, 0
    !nuld
    br isbind -> L_DONEBINSET, L_DONERUN2
L_DONEBINSET:
    !isbind
    store bin_slot+0, 1 as i64
    jmp L_DONERUN
L_DONERUN2:
    !isbind
    jmp L_DONERUN
L_DONERUN0:
    !f16d
    jmp L_DONERUN
L_DONERUN:
    runendf = load run_end_slot+0 as u64
    hasrunf = ugt runendf, 0
    br hasrunf -> L_DONEFLUSH, L_DONEFLUSHED
L_DONEFLUSH:
    !hasrunf
    runstartf = load run_start_slot+0 as u64
    runlenf = sub runendf, runstartf
    runpf = ptr_add data, runstartf
    !runstartf
    call @__ts_host_out(state, runpf, runlenf)
    !runpf
    !runlenf
    !runendf
    rneednlf = load run_neednl_slot+0 as i64
    rnnf = ne rneednlf, 0
    !rneednlf
    br rnnf -> L_DONEFLUSHNL, L_DONEFLUSHED2B
L_DONEFLUSHNL:
    !rnnf
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_DONEFLUSHED2
L_DONEFLUSHED2B:
    !rnnf
    jmp L_DONEFLUSHED2
L_DONEFLUSHED:
    !hasrunf
    !runendf
    jmp L_DONEFLUSHED2
L_DONEFLUSHED2:
    cnt3 = load cnt_slot+0 as i64
    doemit = ne emit_final, 0""")

open("translate.mjs", "w").write(src)
print("mode", mode, "ok")
