import pathlib
d = pathlib.Path(__file__).resolve().parent

# dense optimization (JEV C_both 0.46): emit fastpath +
# worker buffer presize, only HOST_PRELUDE.
# A1 memrchr back-scan replaces SA byte loop for line start.
# A2 skip empty-pref out call; merge line+NL into one out.
# B  parallel worker dyn buffer 64K -> 4MB initial cap,
#    cutting doubling-grow memcpy on dense output.

repls = [
# 1. extern memrchr
("""@extern memchr(&s: ptr, c: i32, n: u64) -> ptr
""",
 """@extern memchr(&s: ptr, c: i32, n: u64) -> ptr
@extern memrchr(&s: ptr, c: i32, n: u64) -> ptr
"""),
# 2. back-scan byte loop -> memrchr
("""    hitu = bitcast hit as u64
    !hit
    ls_slot = stack_alloc 8
    store ls_slot+0, hitu as u64
    !hitu
    jmp L_BACK
L_BACK:
    ls = load ls_slot+0 as u64
    atstart = ule ls, pos
    br atstart -> L_LSTART, L_BACK2
L_BACK2:
    prev = sub ls, 1
    pp = ptr_add data, prev
    pch = load pp+0 as u8
    !pp
    isnl = eq pch, 10
    !pch
    br isnl -> L_LSTART2, L_BACK3
L_BACK3:
    !isnl
    store ls_slot+0, prev as u64
    !prev
    !ls
    jmp L_BACK
L_LSTART2:
    !isnl
    !prev
    jmp L_LSTART
L_LSTART:
    !atstart
    lstart = load ls_slot+0 as u64
    !ls
""",
 """    hitu = bitcast hit as u64
    !hit
    ls_slot = stack_alloc 8
    store ls_slot+0, hitu as u64
    backlen = sub hitu, pos
    !hitu
    hasback = ugt backlen, 0
    br hasback -> L_MEMRCHR, L_LSTART0
L_MEMRCHR:
    !hasback
    backp = ptr_add data, pos
    nlp0 = call @memrchr(&backp, 10, backlen)
    !backp
    !backlen
    hasnl0 = ne nlp0, 0
    br hasnl0 -> L_NLFOUND, L_LSTART0B
L_NLFOUND:
    !hasnl0
    nloff = sub nlp0, data
    !nlp0
    ls2 = add nloff, 1
    !nloff
    store ls_slot+0, ls2 as u64
    !ls2
    jmp L_LSTART
L_LSTART0B:
    !hasnl0
    !nlp0
    store ls_slot+0, pos as u64
    jmp L_LSTART
L_LSTART0:
    !hasback
    !backlen
    jmp L_LSTART
L_LSTART:
    lstart = load ls_slot+0 as u64
"""),
# 3. skip empty-pref out
("""L_EMIT2:
    !binflag
    call @__ts_host_out(state, prefbody, preflen)
    pc = ne prefcolon, 0
""",
 """L_EMIT2:
    !binflag
    haspref = ugt preflen, 0
    br haspref -> L_EMITPREF, L_EMITNOPREF
L_EMITPREF:
    !haspref
    call @__ts_host_out(state, prefbody, preflen)
    jmp L_EMITPC
L_EMITNOPREF:
    !haspref
    jmp L_EMITPC
L_EMITPC:
    pc = ne prefcolon, 0
"""),
# 4. merge line+NL out when NL present in data
("""L_EMITLINE:
    !isn2
    call @__ts_host_out(state, startp, llen)
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_ADV2
""",
 """L_EMITLINE:
    !isn2
    lend = add lstart, llen
    hasnl3 = ult lend, dlen
    !lend
    br hasnl3 -> L_EMITMERGED, L_EMITNONL
L_EMITMERGED:
    !hasnl3
    llen1 = add llen, 1
    call @__ts_host_out(state, startp, llen1)
    !llen1
    jmp L_ADV2
L_EMITNONL:
    !hasnl3
    call @__ts_host_out(state, startp, llen)
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_ADV2
"""),
# 5. range worker buffer presize: emit seglen+1MB cap
#    32MB, -c/-l keep 64K (presize alloc hurt -c bench)
("""L_KDONE:
    !kmore
    !k
    !nw
    state = alloc 40
    obuf = alloc 65536
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, 65536 as u64
    store state+24, 0 as u64
""",
 """L_KDONE:
    !kmore
    !k
    !nw
    cap_slot = stack_alloc 8
    store cap_slot+0, 65536 as u64
    eflags = load shared+48 as i64
    ecl = and eflags, 10
    !eflags
    br ecl -> L_CAPDONE, L_CAPEMIT
L_CAPEMIT:
    !ecl
    want = add seglen, 1048576
    toobig = ugt want, 33554432
    br toobig -> L_CAPMAX, L_CAPSET
L_CAPMAX:
    !toobig
    !want
    store cap_slot+0, 33554432 as u64
    jmp L_CAPDONE2
L_CAPSET:
    !toobig
    store cap_slot+0, want as u64
    !want
    jmp L_CAPDONE2
L_CAPDONE:
    !ecl
    jmp L_CAPDONE2
L_CAPDONE2:
    capv = load cap_slot+0 as u64
    state = alloc 40
    obuf = alloc capv
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, capv as u64
    !capv
    store state+24, 0 as u64
"""),
# 6. walk par worker buffer presize 4MB
("""    disp = alloc 65536
    state = alloc 40
    obuf = alloc 65536
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, 65536 as u64
""",
 """    disp = alloc 65536
    state = alloc 40
    obuf = alloc 4194304
    store state+0, obuf as ptr
    !obuf
    store state+8, 0 as u64
    store state+16, 4194304 as u64
"""),
]

for name in ("host_prelude.sa", "translate.mjs"):
    p = d / name
    s = p.read_text()
    for old, new in repls:
        assert s.count(old) == 1, (name, old[:60], s.count(old))
        s = s.replace(old, new)
    p.write_text(s)
    print(name, "patched", len(s))
print("OK")
