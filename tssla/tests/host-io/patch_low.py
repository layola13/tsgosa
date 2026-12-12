import pathlib
p = pathlib.Path(__file__).parent / 'host_prelude.sa'
s = p.read_text()
def rep(old, new, cnt=1):
    global s
    assert s.count(old) >= cnt, old[:100]
    s = s.replace(old, new, cnt)

# --- byte score helper, inserted before __ts_host_find ---
helper = '''
@const TSC_COMMON = utf8:"etaoinshrl"
@const TSC_MID = utf8:"dcumwfgypb"
@const TSC_RARE = utf8:"vkjxqz"
@const TSC_PUNCT = utf8:".,_/-(){};=<>:*+[]#"

@__ts_host_byte_score(b: u8) -> i64:
L_ENTRY:
    issp = eq b, 32
    br issp -> L_SPACE, L_FOLDCHK
L_SPACE:
    !issp
    !b
    return 200
L_FOLDCHK:
    !issp
    isup = uge b, 65
    br isup -> L_UPCHK, L_TIER0
L_TIER0:
    !isup
    jmp L_TIER
L_UPCHK:
    !isup
    isup2 = ule b, 90
    br isup2 -> L_FOLD, L_TIER1
L_TIER1:
    !isup2
    jmp L_TIER
L_FOLD:
    !isup2
    nb = add b, 32
    !b
    b = add nb, 0
    !nb
    jmp L_TIER
L_TIER:
    b32 = zext b as i32
    hit = call @memchr(&TSC_COMMON, b32, 10)
    has = ne hit, 0
    !hit
    br has -> L_COMMON, L_MIDCHK
L_COMMON:
    !has
    !b32
    !b
    return 100
L_MIDCHK:
    !has
    hit2 = call @memchr(&TSC_MID, b32, 10)
    has2 = ne hit2, 0
    !hit2
    br has2 -> L_MID, L_RARECHK
L_MID:
    !has2
    !b32
    !b
    return 70
L_RARECHK:
    !has2
    hit3 = call @memchr(&TSC_RARE, b32, 6)
    has3 = ne hit3, 0
    !hit3
    br has3 -> L_RARE, L_PUNCTCHK
L_RARE:
    !has3
    !b32
    !b
    return 30
L_PUNCTCHK:
    !has3
    hit4 = call @memchr(&TSC_PUNCT, b32, 17)
    has4 = ne hit4, 0
    !hit4
    !b32
    br has4 -> L_PUNCT, L_DIGCHK
L_PUNCT:
    !has4
    !b
    return 60
L_DIGCHK:
    !has4
    isdig = uge b, 48
    br isdig -> L_DIGCHK2, L_RAREB0
L_RAREB0:
    !isdig
    jmp L_RAREB
L_DIGCHK2:
    !isdig
    isdig2 = ule b, 57
    br isdig2 -> L_DIG, L_RAREB1
L_RAREB1:
    !isdig2
    jmp L_RAREB
L_DIG:
    !isdig2
    !b
    return 50
L_RAREB:
    !b
    return 1

'''
rep('@__ts_host_find(data: ptr', helper + '@__ts_host_find(data: ptr')

pick_helper = '''
@__ts_host_rare_pick(data: ptr, dlen: u64, from: u64, pat: ptr, plen: u64, dosample: i64) -> i64:
L_ENTRY:
    best_slot = stack_alloc 8
    store best_slot+0, 0 as u64
    bestsc_slot = stack_alloc 8
    store bestsc_slot+0, 1000 as i64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_PLOOP
L_PLOOP:
    i = load i_slot+0 as u64
    more = ult i, plen
    br more -> L_PICK, L_PICKDONE
L_PICK:
    !more
    pp = ptr_add pat, i
    pb = load pp+0 as u8
    !pp
    sc = call @__ts_host_byte_score(pb)
    !pb
    bestsc = load bestsc_slot+0 as i64
    better = slt sc, bestsc
    !bestsc
    br better -> L_PICKY, L_PICKN
L_PICKY:
    !better
    store bestsc_slot+0, sc as i64
    !sc
    store best_slot+0, i as u64
    jmp L_PICKNEXT
L_PICKN:
    !better
    !sc
    jmp L_PICKNEXT
L_PICKNEXT:
    ni = add i, 1
    !i
    store i_slot+0, ni as u64
    !ni
    jmp L_PLOOP
L_PICKDONE:
    !more
    !i
    best = load best_slot+0 as u64
    dos = ne dosample, 0
    br dos -> L_SAMPLE, L_RAREYES
L_RAREYES:
    !dos
    !data
    !dlen
    !from
    !pat
    !plen
    !dosample
    r = add best, 256
    !best
    ri = bitcast r as i64
    !r
    return ri
L_SAMPLE:
    !dos
    bp = ptr_add pat, best
    bb = load bp+0 as u8
    !bp
    bb32 = zext bb as i32
    !bb
    send_slot = stack_alloc 8
    send0 = add from, 65536
    over = ugt send0, dlen
    br over -> L_SENDCAP, L_SENDOK
L_SENDCAP:
    !over
    !send0
    store send_slot+0, dlen as u64
    jmp L_SINIT
L_SENDOK:
    !over
    store send_slot+0, send0 as u64
    !send0
    jmp L_SINIT
L_SINIT:
    spos_slot = stack_alloc 8
    spos0 = add from, best
    store spos_slot+0, spos0 as u64
    !spos0
    scnt_slot = stack_alloc 8
    store scnt_slot+0, 0 as u64
    jmp L_SLOOP2
L_SLOOP2:
    spos = load spos_slot+0 as u64
    send = load send_slot+0 as u64
    swithin = ult spos, send
    br swithin -> L_SFIND, L_SDONE
L_SDONE:
    !swithin
    !spos
    !send
    !bb32
    jmp L_RAREYES2
L_RAREYES2:
    !data
    !dlen
    !from
    !pat
    !plen
    !dosample
    r = add best, 256
    !best
    ri = bitcast r as i64
    !r
    return ri
L_SFIND:
    !swithin
    srem = sub send, spos
    !send
    sstart = ptr_add data, spos
    shit = call @memchr(&sstart, bb32, srem)
    !srem
    !sstart
    shas = ne shit, 0
    br shas -> L_SCAND, L_SDONE2
L_SDONE2:
    !shas
    !shit
    !spos
    !bb32
    jmp L_RAREYES2
L_SCAND:
    !shas
    scandpos = sub shit, data
    !shit
    scnt = load scnt_slot+0 as u64
    nscnt = add scnt, 1
    !scnt
    store scnt_slot+0, nscnt as u64
    nspos = add scandpos, 1
    !scandpos
    store spos_slot+0, nspos as u64
    !nspos
    !spos
    toomany = ugt nscnt, 128
    !nscnt
    br toomany -> L_SFALL, L_SNEXT
L_SNEXT:
    !toomany
    jmp L_SLOOP2
L_SFALL:
    !toomany
    !bb32
    !data
    !dlen
    !from
    !pat
    !plen
    !dosample
    ri = bitcast best as i64
    !best
    return ri

'''
rep('@__ts_host_find(data: ptr', pick_helper + '@__ts_host_find(data: ptr')


# --- exact find: rare-byte memchr + density fallback to memmem ---
old_exact = '''L_FEXACT:
    !isic0
    startp0 = ptr_add data, from
    rem0 = sub dlen, from
    hit0 = call @memmem(&startp0, rem0, &pat, plen)
    !rem0
    found0 = ne hit0, 0
    br found0 -> L_FEXACTHIT, L_FEXACTMISS
L_FEXACTHIT:
    !found0
    off0 = sub hit0, data
    !hit0
    !startp0
    r0 = bitcast off0 as i64
    !off0
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return r0
L_FEXACTMISS:
    !found0
    !hit0
    !startp0
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return -1
'''
new_exact = '''L_FEXACT:
    !isic0
    short = ult plen, 2
    br short -> L_FMEMMEM0, L_SIZECHK
L_SIZECHK:
    !short
    rem9 = sub dlen, from
    small = ult rem9, 65536
    !rem9
    br small -> L_FMEMMEM0B, L_RARE
L_FMEMMEM0B:
    !small
    jmp L_FMEMMEM
L_FMEMMEM0:
    !short
    jmp L_FMEMMEM
L_RARE:
    !small
    hintmem = and icase, 16
    br hintmem -> L_HINTMEM, L_HINTCHK
L_HINTMEM:
    !hintmem
    jmp L_FMEMMEM
L_HINTCHK:
    !hintmem
    hintrare = and icase, 32
    br hintrare -> L_PICKNOSAMPLE, L_PICKSAMPLE
L_PICKNOSAMPLE:
    !hintrare
    packed = call @__ts_host_rare_pick(data, dlen, from, pat, plen, 0)
    jmp L_UNPACK
L_PICKSAMPLE:
    !hintrare
    packed = call @__ts_host_rare_pick(data, dlen, from, pat, plen, 1)
    jmp L_UNPACK
L_UNPACK:
    packedu = bitcast packed as u64
    !packed
    israre = uge packedu, 256
    br israre -> L_RAREGO, L_DENSE
L_DENSE:
    !israre
    !packedu
    jmp L_FMEMMEM
L_RAREGO:
    !israre
    best = sub packedu, 256
    !packedu
    bp = ptr_add pat, best
    bb = load bp+0 as u8
    !bp
    bb32 = zext bb as i32
    !bb
    pos_slot2 = stack_alloc 8
    startpos = add from, best
    store pos_slot2+0, startpos as u64
    !startpos
    cand_slot = stack_alloc 8
    store cand_slot+0, 0 as u64
    jmp L_RLOOP
L_RLOOP:
    pos2 = load pos_slot2+0 as u64
    within = ult pos2, dlen
    br within -> L_RFIND, L_RMISS
L_RMISS:
    !within
    !pos2
    !best
    !bb32
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return -1
L_RFIND:
    !within
    rem2 = sub dlen, pos2
    startp2 = ptr_add data, pos2
    hit2 = call @memchr(&startp2, bb32, rem2)
    !rem2
    !startp2
    has2 = ne hit2, 0
    br has2 -> L_RCAND, L_RMISS2
L_RMISS2:
    !has2
    !hit2
    !pos2
    !best
    !bb32
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return -1
L_RCAND:
    !has2
    candpos = sub hit2, data
    !hit2
    start2 = sub candpos, best
    end2 = add start2, plen
    fits = ule end2, dlen
    !end2
    br fits -> L_RVERIFY, L_RMISS3
L_RMISS3:
    !fits
    !candpos
    !start2
    !pos2
    !best
    !bb32
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return -1
L_RVERIFY:
    !fits
    vp = ptr_add data, start2
    cmp = call @memcmp(&vp, &pat, plen)
    !vp
    eq0 = eq cmp, 0
    !cmp
    br eq0 -> L_RHIT, L_RADV
L_RHIT:
    !eq0
    !candpos
    !pos2
    !best
    !bb32
    r2 = bitcast start2 as i64
    !start2
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return r2
L_RADV:
    !eq0
    cand = load cand_slot+0 as u64
    ncand = add cand, 1
    !cand
    store cand_slot+0, ncand as u64
    npos2 = add candpos, 1
    !candpos
    store pos_slot2+0, npos2 as u64
    many = uge ncand, 4096
    br many -> L_RDENS, L_RNEXT
L_RNEXT:
    !many
    !ncand
    !npos2
    !start2
    !pos2
    jmp L_RLOOP
L_RDENS:
    !many
    span = sub npos2, from
    thresh = mul ncand, 512
    !ncand
    dense = ult span, thresh
    !span
    !thresh
    br dense -> L_RFALL, L_RNEXT2
L_RNEXT2:
    !dense
    !npos2
    !start2
    !pos2
    jmp L_RLOOP
L_RFALL:
    !dense
    !npos2
    !pos2
    !best
    !bb32
    nfrom = add start2, 1
    !start2
    store pos_slot2+0, nfrom as u64
    !nfrom
    jmp L_FMEMMEM2
L_FMEMMEM:
    startp0 = ptr_add data, from
    rem0 = sub dlen, from
    hit0 = call @memmem(&startp0, rem0, &pat, plen)
    !rem0
    found0 = ne hit0, 0
    br found0 -> L_FEXACTHIT, L_FEXACTMISS
L_FMEMMEM2:
    from2 = load pos_slot2+0 as u64
    startp0 = ptr_add data, from2
    rem0 = sub dlen, from2
    !from2
    hit0 = call @memmem(&startp0, rem0, &pat, plen)
    !rem0
    found0 = ne hit0, 0
    br found0 -> L_FEXACTHIT, L_FEXACTMISS
L_FEXACTHIT:
    !found0
    off0 = sub hit0, data
    !hit0
    !startp0
    r0 = bitcast off0 as i64
    !off0
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return r0
L_FEXACTMISS:
    !found0
    !hit0
    !startp0
    !data
    !dlen
    !from
    !pat
    !plen
    !icase
    return -1
'''
rep(old_exact, new_exact)


rep("""    icase = and flags, 4
    hit = call @__ts_host_find(data, dlen, pos, patbody, plen, icase)
    !icase""",
"""    icase = and flags, 4
    hintv = load hint_slot+0 as i64
    icase2 = add icase, hintv
    !icase
    !hintv
    hit = call @__ts_host_find(data, dlen, pos, patbody, plen, icase2)
    !icase2""")

rep("""L_SCAN:
    !isbin
    jmp L_SLOOP""",
"""L_SCAN:
    !isbin
    hint_slot = stack_alloc 8
    store hint_slot+0, 0 as i64
    isic9 = and flags, 4
    br isic9 -> L_HINTDONE, L_HINTCHK9
L_HINTDONE:
    !isic9
    jmp L_SLOOP
L_HINTCHK9:
    !isic9
    big9 = uge dlen, 65536
    br big9 -> L_HINTDECIDE, L_HINTDONE2
L_HINTDONE2:
    !big9
    jmp L_SLOOP
L_HINTDECIDE:
    !big9
    packed9 = call @__ts_host_rare_pick(data, dlen, 0, patbody, plen, 1)
    rare9 = sge packed9, 256
    !packed9
    br rare9 -> L_HINTRARE, L_HINTMEM9
L_HINTRARE:
    !rare9
    store hint_slot+0, 32 as i64
    jmp L_SLOOP
L_HINTMEM9:
    !rare9
    store hint_slot+0, 16 as i64
    jmp L_SLOOP""")

rep("""@__ts_host_find(data: ptr, dlen: u64, from: u64, pat: ptr, plen: u64, icase: i64) -> i64:
L_ENTRY:
    isic0 = ne icase, 0""",
"""@__ts_host_find(data: ptr, dlen: u64, from: u64, pat: ptr, plen: u64, icase: i64) -> i64:
L_ENTRY:
    icbit = and icase, 4
    isic0 = ne icbit, 0
    !icbit""")

p.write_text(s)
print('patched', len(s))
