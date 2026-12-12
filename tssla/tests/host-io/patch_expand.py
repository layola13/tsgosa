import pathlib, re
p = pathlib.Path(__file__).parent / 'host_prelude.sa'
s = p.read_text()
def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, old[:120]
    s = s.replace(old, new, cnt)

# Extract walk collection loop into __ts_host_collect(dir, dfd, dbody, dlen,
# arr_slot, cap_slot, cnt_slot). Segment: from '    jmp L_CLOOP\nL_CLOOP:'
# through L_CDONE block ending before '    count = load cnt_slot+0 as u64'.
start = s.index('    jmp L_CLOOP\nL_CLOOP:')
end = s.index('    count = load cnt_slot+0 as u64', start)
seg = s[start:end]
# segment tail: L_CDONE closes dir and drops; replace with plain return
tail_old = '''L_CDONE:
    !enull
    !ent
    cd = call @closedir(dir)
    !cd
    !dir
    !dfd
    !dlen
'''
assert tail_old in seg
seg = seg.replace(tail_old, '''L_CDONE:
    !enull
    !ent
    !dir
    !dfd
    !dbody
    !dlen
    !arr_slot
    !cap_slot
    !cnt_slot
    return
''')
# dbody was derived from display inside segment
seg = seg.replace('    dbody = ptr_add display, 8\n', '')
seg = seg.replace('    !dbody\n    wpos_slot', '    wpos_slot')
assert 'display' not in seg, [l for l in seg.splitlines() if 'display' in l]
# unique labels
seg = re.sub(r'\bL_([A-Z0-9]+)', r'L_C\1', seg)
collect_fn = ('@__ts_host_collect(dir: ptr, dfd: i32, dbody: ptr, dlen: u64, '
              'arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr) -> void:\nL_ENTRY:\n'
              + seg + '\n')
# walk: replace segment with collect call + closedir
walk_call = '''    dbody0 = ptr_add display, 8
    call @__ts_host_collect(dir, dfd, dbody0, dlen, arr_slot, cap_slot, cnt_slot)
    !dbody0
    cd = call @closedir(dir)
    !cd
    !dir
    !dfd
    !dlen
'''
s = s[:start] + walk_call + s[end:]
# insert collect fn + shard_push before walk
push_fn = r'''
@__ts_host_shard_push(arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, shard: ptr) -> void:
L_ENTRY:
    cnt = load cnt_slot+0 as u64
    cap = load cap_slot+0 as u64
    full = uge cnt, cap
    br full -> L_GROW, L_STORE
L_GROW:
    ncap = mul cap, 2
    nbytes = mul ncap, 8
    narr = alloc nbytes
    !nbytes
    store cap_slot+0, ncap as u64
    !ncap
    !cap
    oarr = load arr_slot+0 as ptr
    bytes = mul cnt, 8
    cp = call @memcpy(&narr, &oarr, bytes)
    !cp
    !bytes
    !oarr
    store arr_slot+0, narr as ptr
    !narr
    jmp L_STORE
L_STORE:
    !full
    !cap
    arr = load arr_slot+0 as ptr
    off = mul cnt, 8
    slotp = ptr_add arr, off
    !off
    store slotp+0, shard as ptr
    !slotp
    !arr
    !shard
    ncnt = add cnt, 1
    store cnt_slot+0, ncnt as u64
    !ncnt
    !cnt
    !arr_slot
    !cap_slot
    !cnt_slot
    return

'''
expand_fn = r'''
@__ts_host_expand(arr_slot: ptr, cap_slot: ptr, cnt_slot: ptr, count0: u64) -> void:
L_ENTRY:
    narr_slot = stack_alloc 8
    narr0 = alloc 512
    store narr_slot+0, narr0 as ptr
    !narr0
    ncap_slot = stack_alloc 8
    store ncap_slot+0, 64 as u64
    ncnt_slot = stack_alloc 8
    store ncnt_slot+0, 0 as u64
    xi_slot = stack_alloc 8
    store xi_slot+0, 0 as u64
    jmp L_XLOOP
L_XLOOP:
    xi = load xi_slot+0 as u64
    xmore = ult xi, count0
    br xmore -> L_XBODY, L_XDONE
L_XBODY:
    !xmore
    xarr = load arr_slot+0 as ptr
    xoff = mul xi, 8
    xsp = ptr_add xarr, xoff
    !xoff
    xshard = load xsp+0 as ptr
    !xsp
    !xarr
    xkind = load xshard+0 as u64
    xisdir = eq xkind, 2
    !xkind
    br xisdir -> L_XDIRCHK, L_XKEEP0
L_XDIRCHK:
    !xisdir
    ncnt0 = load ncnt_slot+0 as u64
    xcapok = ult ncnt0, 4096
    !ncnt0
    br xcapok -> L_XDIR, L_XKEEP2
L_XDIR:
    !xcapok
    xslen = load xshard+8 as u64
    xsbody = ptr_add xshard, 16
    xdir = call @opendir(&xsbody)
    xnull = eq xdir, 0
    br xnull -> L_XDIRERR, L_XDIRGO
L_XDIRERR:
    !xnull
    !xdir
    !xslen
    !xsbody
    jmp L_XKEEPGO
L_XDIRGO:
    !xnull
    xdfd = call @dirfd(xdir)
    call @__ts_host_collect(xdir, xdfd, xsbody, xslen, narr_slot, ncap_slot, ncnt_slot)
    !xsbody
    !xslen
    xcd = call @closedir(xdir)
    !xcd
    !xdir
    !xdfd
    !xshard
    jmp L_XNEXT
L_XKEEP0:
    !xisdir
    jmp L_XKEEPGO
L_XKEEP2:
    !xcapok
    jmp L_XKEEPGO
L_XKEEPGO:
    call @__ts_host_shard_push(narr_slot, ncap_slot, ncnt_slot, xshard)
    jmp L_XNEXT
L_XNEXT:
    nxi = add xi, 1
    store xi_slot+0, nxi as u64
    !nxi
    !xi
    jmp L_XLOOP
L_XDONE:
    !xmore
    !xi
    ncnt1 = load ncnt_slot+0 as u64
    store cnt_slot+0, ncnt1 as u64
    !ncnt1
    narr1 = load narr_slot+0 as ptr
    store arr_slot+0, narr1 as ptr
    !narr1
    ncap1 = load ncap_slot+0 as u64
    store cap_slot+0, ncap1 as u64
    !ncap1
    !arr_slot
    !cap_slot
    !cnt_slot
    !count0
    return


'''
rep('@__ts_host_walk(path: ptr', collect_fn + push_fn + expand_fn + '@__ts_host_walk(path: ptr')

# Expansion after count known, before iszero check in walk.
expand = r'''    count0 = load cnt_slot+0 as u64
    isgrep = eq mode, 0
    br isgrep -> L_EXPCHK, L_NOEXP
L_EXPCHK:
    !isgrep
    small = ult count0, 96
    br small -> L_EXPCHK2, L_NOEXP2
L_EXPCHK2:
    !small
    nonzero = ugt count0, 0
    br nonzero -> L_EXPCHK3, L_NOEXP3
L_EXPCHK3:
    !nonzero
    nthr = call @__ts_host_threads()
    thrpos = sgt nthr, 1
    !nthr
    br thrpos -> L_EXPAND, L_NOEXP4
L_NOEXP:
    !isgrep
    jmp L_NOEXPGO
L_NOEXP2:
    !small
    jmp L_NOEXPGO
L_NOEXP3:
    !nonzero
    jmp L_NOEXPGO
L_NOEXP4:
    !thrpos
    jmp L_NOEXPGO
L_NOEXPGO:
    !count0
    jmp L_COUNTGO
L_EXPAND:
    !thrpos
    call @__ts_host_expand(arr_slot, cap_slot, cnt_slot, count0)
    !count0
    jmp L_COUNTGO
L_COUNTGO:
'''
rep('    count = load cnt_slot+0 as u64\n', expand + '    count = load cnt_slot+0 as u64\n')
p.write_text(s)
print('patched expand', len(s))
