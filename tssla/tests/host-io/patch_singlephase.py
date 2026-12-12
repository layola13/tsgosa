import pathlib
d = pathlib.Path.home() / "workspace/v_extends/sagrep-singlephase"

# 1. phase0 only when -n emit: (flags&3)==1. -c already skipped; now
#    non-n emit also single-phase.
par_old = """    cwp0 = and flags, 2
    br cwp0 -> L_CWP0SKIP, L_CWP0RUN
"""
par_new = """    cwp0 = and flags, 3
    cwp0run = eq cwp0, 1
    !cwp0
    br cwp0run -> L_CWP0RUN, L_CWP0SKIP
"""
# fix the !cwp0 in both arms -> !cwp0run
par_old2 = """L_CWP0RUN:
    !cwp0
    call @__ts_host_range_run(shared, nw)
    jmp L_CWP1
L_CWP0SKIP:
    !cwp0
    jmp L_CWP1
"""
par_new2 = """L_CWP0RUN:
    !cwp0run
    call @__ts_host_range_run(shared, nw)
    jmp L_CWP1
L_CWP0SKIP:
    !cwp0run
    jmp L_CWP1
"""

# 2. range worker: after emit, non-n/c/l worker memchr own segment
#    for NUL and records bin in ep+8 (phase0 skipped for this case).
w_old = """    store ep+24, state as ptr
    !state
"""
w_new = """    store ep+24, state as ptr
    !state
    spflags = load shared+48 as i64
    spf11 = and spflags, 11
    !spflags
    spnonn = eq spf11, 0
    !spf11
    br spnonn -> L_SPBINCHK, L_SPDONE0
L_SPDONE0:
    !spnonn
    jmp L_SPDONE
L_SPBINCHK:
    !spnonn
    spnul = call @memchr(&seg, 0, seglen)
    spisbin = ne spnul, 0
    !spnul
    br spisbin -> L_SPSETBIN, L_SPDONE2
L_SPSETBIN:
    store ep+8, 1 as i64
    !spisbin
    jmp L_SPDONE
L_SPDONE2:
    !spisbin
    jmp L_SPDONE
L_SPDONE:
"""

# 3. flush: first pass total/bin only; out buffers only when not
#    (binary and total>0 and not count). Bin notice follows as before.
f_old = """    fbin = load fp+8 as i64
    fbinv = ne fbin, 0
    !fbin
    br fbinv -> L_FBIN, L_FOUT
L_FBIN:
    store bin_slot+0, 1 as i64
    jmp L_FOUT2
L_FOUT:
    jmp L_FOUT2
L_FOUT2:
    !fbinv
    fstate = load fp+24 as ptr
    !fp
    fbuf = load fstate+0 as ptr
    flen = load fstate+8 as u64
    call @__ts_host_out(state, fbuf, flen)
    !fbuf
    !flen
    !fstate
    nfi = add fi, 1
"""
f_new = """    fbin = load fp+8 as i64
    fbinv = ne fbin, 0
    !fbin
    br fbinv -> L_FBIN, L_FOUT
L_FBIN:
    store bin_slot+0, 1 as i64
    jmp L_FOUT2
L_FOUT:
    jmp L_FOUT2
L_FOUT2:
    !fbinv
    !fp
    nfi = add fi, 1
"""

g_old = """L_FDONE:
    !fmore
    !fi
    call @__ts_host_out_maybe_flush(state)
"""
g_new = """L_FDONE:
    !fmore
    !fi
    spcntf = and flags, 2
    br spcntf -> L_SPOUT0, L_SPCHK1
L_SPOUT0:
    !spcntf
    jmp L_SPOUT
L_SPCHK1:
    !spcntf
    spbinv = load bin_slot+0 as i64
    spbin = ne spbinv, 0
    !spbinv
    br spbin -> L_SPCHK2, L_SPOUT2
L_SPOUT2:
    !spbin
    jmp L_SPOUT
L_SPCHK2:
    !spbin
    sptot = load tot_slot+0 as i64
    sphit = sgt sptot, 0
    !sptot
    br sphit -> L_SPFLUSH0, L_SPOUT3
L_SPOUT3:
    !sphit
    jmp L_SPOUT
L_SPFLUSH0:
    !sphit
    jmp L_SPFLUSH
L_SPOUT:
    store i_slot+0, 0 as u64
    jmp L_SPOLOOP
L_SPOLOOP:
    spi = load i_slot+0 as u64
    spmore = ult spi, nw
    br spmore -> L_SPOBODY, L_SPODONE
L_SPOBODY:
    !spmore
    spoff = mul spi, 32
    spfp = ptr_add results, spoff
    !spoff
    spfstate = load spfp+24 as ptr
    !spfp
    spfbuf = load spfstate+0 as ptr
    spflen = load spfstate+8 as u64
    call @__ts_host_out(state, spfbuf, spflen)
    !spfbuf
    !spflen
    !spfstate
    spni = add spi, 1
    store i_slot+0, spni as u64
    !spni
    !spi
    jmp L_SPOLOOP
L_SPODONE:
    !spmore
    !spi
    jmp L_SPFLUSH
L_SPFLUSH:
    call @__ts_host_out_maybe_flush(state)
"""

for fn in ["host_prelude.sa", "translate.mjs"]:
    p = d / fn
    s = p.read_text()
    for old, new, tag in [(par_old, par_new, "par"), (par_old2, par_new2, "par2"),
                          (w_old, w_new, "worker"), (f_old, f_new, "flush"),
                          (g_old, g_new, "fdone")]:
        assert s.count(old) == 1, (fn, tag, s.count(old))
        s = s.replace(old, new, 1)
    p.write_text(s)
    print("patched", fn, len(s))
