import sys
p=sys.argv[1]; s=open(p).read()
def rep(old,new,tag):
    global s
    assert s.count(old)==1,(tag,s.count(old))
    s=s.replace(old,new,1)
# 1. state 40->56 + hint cache init
assert s.count("state = alloc 40")==2
s=s.replace("state = alloc 40","state = alloc 56")
assert s.count("state = stack_alloc 40")==2
s=s.replace("state = stack_alloc 40","state = stack_alloc 56")
for ctx in ["store state+32, 1 as u64\n    pathbody",
            "store state+32, 1 as u64\n    readbuf",
            "store state+32, 0 as u64\n    readbuf",
            "store state+32, 0 as u64\n    prefbody"]:
    head,tail=ctx.split("\n")
    rep(ctx,head+"\n    store state+40, -1 as i64\n    store state+48, 0 as u64\n"+tail,"stateinit "+tail)
# 2. exact find: encoded best in hint (>=64)
rep("""L_RARE:
    !small
    hintmem = and icase, 16
    br hintmem -> L_HINTMEM, L_HINTCHK""",
"""L_RARE:
    !small
    hintenc = sge icase, 64
    br hintenc -> L_ENCBEST, L_HINTMEMCHK
L_ENCBEST:
    !hintenc
    encv = sub icase, 64
    encu = bitcast encv as u64
    !encv
    best = udiv encu, 64
    !encu
    jmp L_RAREGO2
L_HINTMEMCHK:
    !hintenc
    hintmem = and icase, 16
    br hintmem -> L_HINTMEM, L_HINTCHK""","encbest")
rep("""L_RAREGO:
    !israre
    best = sub packedu, 256
    !packedu
    bp = ptr_add pat, best""",
"""L_RAREGO:
    !israre
    best = sub packedu, 256
    !packedu
L_RAREGO2:
    bp = ptr_add pat, best""","rarego2")
# 3. SWAR icase verify + inline fold fallback
rep("""L_FICMP:
    !isic2
    j_slot = stack_alloc 8""",
"""L_FICMP:
    !isic2
    swbit = and icase, 8
    br swbit -> L_SWCHK, L_FLOOPINIT
L_SWCHK:
    !swbit
    swbig = uge plen, 8
    br swbig -> L_SWGO, L_FLOOPINIT2
L_SWGO:
    !swbig
    chead = load cand+0 as u64
    phead = load pat+0 as u64
    cheadf = or chead, 2314885530818453536
    !chead
    pheadf = or phead, 2314885530818453536
    !phead
    heq = eq cheadf, pheadf
    !cheadf
    !pheadf
    br heq -> L_SWTAIL, L_SWFAIL
L_SWTAIL:
    !heq
    toff = sub plen, 8
    ctp = ptr_add cand, toff
    ptp = ptr_add pat, toff
    !toff
    ctail = load ctp+0 as u64
    !ctp
    ptail = load ptp+0 as u64
    !ptp
    ctailf = or ctail, 2314885530818453536
    !ctail
    ptailf = or ptail, 2314885530818453536
    !ptail
    teq = eq ctailf, ptailf
    !ctailf
    !ptailf
    br teq -> L_SWHIT, L_SWFAIL2
L_SWHIT:
    !teq
    !cand
    r3 = bitcast tpos as i64
    !tpos
    !data
    !dlen
    !pat
    !plen
    !icase
    return r3
L_SWFAIL:
    !heq
    jmp L_SWADV
L_SWFAIL2:
    !teq
    jmp L_SWADV
L_SWADV:
    !cand
    np3 = add tpos, 1
    store pos_slot+0, np3 as u64
    !np3
    !tpos
    jmp L_FLOOP
L_FLOOPINIT:
    !swbit
    jmp L_FLOOPINIT3
L_FLOOPINIT2:
    !swbig
    jmp L_FLOOPINIT3
L_FLOOPINIT3:
    j_slot = stack_alloc 8""","swar")
rep("""    cf = call @__ts_host_fold(cb)
    pf = call @__ts_host_fold(pb)
    same = eq cf, pf
    !cf
    !pf
    br same -> L_FJNEXT, L_FJFAIL
L_FJNEXT:
    !same
    nj = add j, 1""",
"""    diff = xor cb, pb
    !cb
    d0 = eq diff, 0
    br d0 -> L_FJSAME, L_FJDIFF
L_FJSAME:
    !d0
    !diff
    !pb
    jmp L_FJNEXT2
L_FJDIFF:
    !d0
    d32 = eq diff, 32
    !diff
    br d32 -> L_FJALPHA, L_FJFAIL2
L_FJALPHA:
    !d32
    pbf = or pb, 32
    !pb
    alo = uge pbf, 97
    br alo -> L_FJALPHA2, L_FJFAIL3
L_FJALPHA2:
    !alo
    ahi = ule pbf, 122
    !pbf
    br ahi -> L_FJSAME2, L_FJFAIL4
L_FJSAME2:
    !ahi
    jmp L_FJNEXT2
L_FJFAIL2:
    !d32
    !pb
    jmp L_FJFAIL
L_FJFAIL3:
    !alo
    !pbf
    jmp L_FJFAIL
L_FJFAIL4:
    !ahi
    jmp L_FJFAIL
L_FJNEXT2:
    nj = add j, 1""","inlinefold")
# 4. core hint cache check
rep("""    hint_slot = stack_alloc 8
    store hint_slot+0, 0 as i64
    isic9 = and flags, 4""",
"""    hint_slot = stack_alloc 8
    store hint_slot+0, 0 as i64
    chint = load state+40 as i64
    cvalid = sge chint, 0
    br cvalid -> L_CACHECHK, L_CACHEMISS
L_CACHECHK:
    !cvalid
    cpat = load state+48 as ptr
    csame = eq cpat, patbody
    !cpat
    br csame -> L_CACHECHK2, L_CACHEMISS2
L_CACHECHK2:
    !csame
    cflagbit = and chint, 2
    fflagbit = and flags, 4
    cflagnz = ne cflagbit, 0
    !cflagbit
    fflagnz = ne fflagbit, 0
    !fflagbit
    flagmatch = eq cflagnz, fflagnz
    !cflagnz
    !fflagnz
    br flagmatch -> L_CACHEUSE, L_CACHEMISS3
L_CACHEUSE:
    !flagmatch
    chintv = and chint, -3
    !chint
    store hint_slot+0, chintv as i64
    !chintv
    jmp L_SLOOP
L_CACHEMISS3:
    !flagmatch
    !chint
    jmp L_HINTCOMPUTE
L_CACHEMISS:
    !cvalid
    !chint
    jmp L_HINTCOMPUTE
L_CACHEMISS2:
    !csame
    !chint
    jmp L_HINTCOMPUTE
L_HINTCOMPUTE:
    isic9 = and flags, 4""","cachechk")
# 5. icase hint: SWAR-safe scan + cache store
rep("""    hint9j = add hint9i, 64
    !hint9i
    store hint_slot+0, hint9j as i64
    !hint9j
    jmp L_SLOOP""",
"""    hint9j = add hint9i, 64
    !hint9i
    safe_slot = stack_alloc 8
    store safe_slot+0, 8 as i64
    si_slot = stack_alloc 8
    store si_slot+0, 0 as u64
    jmp L_SAFELOOP
L_SAFELOOP:
    si = load si_slot+0 as u64
    smore = ult si, plen
    br smore -> L_SAFEBODY, L_SAFEDONE
L_SAFEBODY:
    !smore
    spp = ptr_add patbody, si
    sb = load spp+0 as u8
    !spp
    sbf = or sb, 32
    !sb
    sb60 = sub sbf, 96
    inrange = ule sb60, 31
    !sb60
    br inrange -> L_SAFEALPHA, L_SAFENEXT
L_SAFEALPHA:
    !inrange
    sb61 = sub sbf, 97
    isalpha = ule sb61, 25
    !sb61
    !sbf
    br isalpha -> L_SAFENEXT2, L_SAFEUNSAFE
L_SAFEUNSAFE:
    !isalpha
    store safe_slot+0, 0 as i64
    jmp L_SAFENEXT3
L_SAFENEXT:
    !inrange
    !sbf
    jmp L_SAFENEXT3
L_SAFENEXT2:
    !isalpha
    jmp L_SAFENEXT3
L_SAFENEXT3:
    nsi = add si, 1
    !si
    store si_slot+0, nsi as u64
    !nsi
    jmp L_SAFELOOP
L_SAFEDONE:
    !smore
    !si
    safebit = load safe_slot+0 as i64
    hint9k = add hint9j, safebit
    !hint9j
    !safebit
    store hint_slot+0, hint9k as i64
    chint9 = add hint9k, 2
    !hint9k
    store state+40, chint9 as i64
    !chint9
    store state+48, patbody as ptr
    jmp L_SLOOP""","safescan")
# 6. exact hint: encoded best + cache store
rep("""    rare9 = sge packed9, 256
    !packed9
    br rare9 -> L_HINTRARE, L_HINTMEM9""",
"""    rare9 = sge packed9, 256
    br rare9 -> L_HINTRARE, L_HINTMEM9""","packed9live")
rep("""L_HINTRARE:
    !rare9
    store hint_slot+0, 32 as i64
    jmp L_SLOOP
L_HINTMEM9:
    !rare9
    store hint_slot+0, 16 as i64
    jmp L_SLOOP""",
"""L_HINTRARE:
    !rare9
    best9 = sub packed9, 256
    !packed9
    hint9r = mul best9, 64
    !best9
    hint9s = add hint9r, 64
    !hint9r
    store hint_slot+0, hint9s as i64
    store state+40, hint9s as i64
    !hint9s
    store state+48, patbody as ptr
    jmp L_SLOOP
L_HINTMEM9:
    !rare9
    !packed9
    store hint_slot+0, 16 as i64
    store state+40, 16 as i64
    store state+48, patbody as ptr
    jmp L_SLOOP""","exacthint")
rep("""L_FJFAIL:
    !same
    store ok_slot+0, 0 as i64""",
"""L_FJFAIL:
    store ok_slot+0, 0 as i64""","fjfaildrop")
open(p,'w').write(s)
print("patched",p)
