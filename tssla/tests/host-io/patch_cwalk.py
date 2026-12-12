import pathlib
d=pathlib.Path.home()/"workspace/v_extends/sagrep-cwalk"
count_fn=(d/"count_fn.sa").read_text()

# 1. insert count fn before grep_buf_core + dispatch in core entry
anchor="@__ts_host_grep_buf_core("
core_entry="""@__ts_host_grep_buf_core(data: ptr, dlen: u64, pathbody: ptr, pathlen: u64, pat: ptr, prefbody: ptr, preflen: u64, prefcolon: i64, flags: i64, state: ptr, lno_base: u64, bin_known: i64, emit_final: i64) -> i64:
L_ENTRY:
    plen = load pat+0 as u64
    patbody = ptr_add pat, 8
"""
dispatch=core_entry+"""    cwf = and flags, 10
    cwc = eq cwf, 2
    !cwf
    br cwc -> L_CWCHK, L_CWNO
L_CWCHK:
    !cwc
    cwbig = uge plen, 2
    br cwbig -> L_CWNL, L_CWNO2
L_CWNO2:
    !cwbig
    jmp L_CWGO
L_CWNL:
    !cwbig
    cwnlp = call @memchr(&patbody, 10, plen)
    cwhasnl = ne cwnlp, 0
    !cwnlp
    br cwhasnl -> L_CWNO3, L_CWCOUNT
L_CWNO3:
    !cwhasnl
    jmp L_CWGO
L_CWCOUNT:
    !cwhasnl
    cwr = call @__ts_host_count_buf(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, emit_final)
    !data
    !dlen
    !pathbody
    !pathlen
    !pat
    !prefbody
    !preflen
    !prefcolon
    !flags
    !state
    !lno_base
    !bin_known
    !emit_final
    !plen
    !patbody
    return cwr
L_CWNO:
    !cwc
    jmp L_CWGO
L_CWGO:
"""
# flags&10==2 means count set, list clear; icase checked separately below via flags&4 in count path guard
dispatch=dispatch.replace("    cwf = and flags, 10\n","    cwf = and flags, 14\n")
# 14 = count|icase|list; ==2 => count only

# 2. skip phase0 when -c in grep_buf_par
par_old="""    store shared+88, pathbody as ptr
    store shared+96, pathlen as u64
    call @__ts_host_range_run(shared, nw)
    store shared+64, 1 as i64
    call @__ts_host_range_run(shared, nw)
"""
par_new="""    store shared+88, pathbody as ptr
    store shared+96, pathlen as u64
    cwp0 = and flags, 2
    br cwp0 -> L_CWP0SKIP, L_CWP0RUN
L_CWP0RUN:
    !cwp0
    call @__ts_host_range_run(shared, nw)
    jmp L_CWP1
L_CWP0SKIP:
    !cwp0
    jmp L_CWP1
L_CWP1:
    store shared+64, 1 as i64
    call @__ts_host_range_run(shared, nw)
"""

# 3. deferred bin in grep_buf serial path
ser_old="""L_SERIAL:
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, -1, 1)
    jmp L_RET
"""
ser_new="""L_SERIAL:
    cwdyn = load state+32 as u64
    cwisdyn = ne cwdyn, 0
    !cwdyn
    br cwisdyn -> L_CWDEFERCHK, L_CWSERIALGO0
L_CWDEFERCHK:
    !cwisdyn
    cwcl = and flags, 10
    br cwcl -> L_CWSERIALGO2, L_CWDEFER
L_CWSERIALGO2:
    !cwcl
    jmp L_CWSERIALGO
L_CWDEFER:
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
    jmp L_RET
L_CWBINTRUNC:
    !cwisbin
    store state+8, cwsaved as u64
    !cwsaved
    cww1 = call @write(2, &TSC_BIN_PRE, 12)
    !cww1
    cww2 = call @write(2, &pathbody, pathlen)
    !cww2
    cww3 = call @write(2, &TSC_BIN_POST, 9)
    !cww3
    jmp L_RET
L_CWSERIALGO0:
    !cwisdyn
    jmp L_CWSERIALGO
L_CWSERIALGO:
    r = call @__ts_host_grep_buf_core(data, dlen, pathbody, pathlen, pat, prefbody, preflen, prefcolon, flags, state, 1, -1, 1)
    jmp L_RET
"""

for fn in ["host_prelude.sa","translate.mjs"]:
    p=d/fn; s=p.read_text()
    assert s.count(core_entry)==1, (fn,"core_entry",s.count(core_entry))
    s=s.replace(core_entry, count_fn+dispatch, 1)
    assert s.count(par_old)==1, (fn,"par",s.count(par_old))
    s=s.replace(par_old, par_new, 1)
    assert s.count(ser_old)==1, (fn,"ser",s.count(ser_old))
    s=s.replace(ser_old, ser_new, 1)
    p.write_text(s); print("patched",fn,len(s))
