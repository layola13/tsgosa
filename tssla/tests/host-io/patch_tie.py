import sys
# Walk cap: 256<=count<512 plain -> 7 workers, -l keeps 5.
WALK_OLD = """L_CAP4:
    !over4
    !ncpuu
    store nw_slot+0, 5 as u64
    jmp L_SPAWN"""
WALK_NEW = """L_CAP4:
    !over4
    !ncpuu
    islcap = and flags, 8
    br islcap -> L_CAP5L, L_CAP7P
L_CAP5L:
    !islcap
    store nw_slot+0, 5 as u64
    jmp L_SPAWN
L_CAP7P:
    !islcap
    store nw_slot+0, 7 as u64
    jmp L_SPAWN"""
# Range nw: plain (flags&7==0) cap 7, keep 8 for -n/-c/-i.
RANGE_OLD = """L_CAPNW:
    !nwpos
    maxnw = udiv dlen, 2097152
    nw0u = bitcast nw0 as u64
    !nw0
    over = ugt nw0u, maxnw
    br over -> L_USENW2, L_USENW
L_USENW2:
    !over
    !nw0u
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, maxnw)
    !maxnw
    jmp L_RET
L_USENW:
    !over
    !maxnw
    r = call @__ts_host_grep_buf_par(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, nw0u)
    !nw0u
    jmp L_RET"""
RANGE_NEW = """L_CAPNW:
    !nwpos
    maxnw = udiv dlen, 2097152
    nw0u = bitcast nw0 as u64
    !nw0
    nwcap_slot = stack_alloc 8
    store nwcap_slot+0, nw0u as u64
    !nw0u
    plain7 = and flags, 7
    br plain7 -> L_NWCAPDONE3, L_NWCAP7
L_NWCAPDONE3:
    !plain7
    jmp L_NWCAPDONE
L_NWCAP7:
    !plain7
    nwc0 = load nwcap_slot+0 as u64
    over7 = ugt nwc0, 7
    !nwc0
    br over7 -> L_NWSET7, L_NWCAPDONE2
L_NWSET7:
    !over7
    store nwcap_slot+0, 7 as u64
    jmp L_NWCAPDONE
L_NWCAPDONE2:
    !over7
    jmp L_NWCAPDONE
L_NWCAPDONE:
    nwcapu = load nwcap_slot+0 as u64
    over = ugt nwcapu, maxnw
    br over -> L_USENW2, L_USENW
L_USENW2:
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
    jmp L_RET"""
for path in sys.argv[1:]:
    s = open(path).read()
    assert s.count(WALK_OLD) == 1, (path, 'walk', s.count(WALK_OLD))
    assert s.count(RANGE_OLD) == 1, (path, 'range', s.count(RANGE_OLD))
    s = s.replace(WALK_OLD, WALK_NEW, 1).replace(RANGE_OLD, RANGE_NEW, 1)
    open(path, 'w').write(s)
    print('patched', path)
