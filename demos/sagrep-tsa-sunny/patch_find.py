import pathlib
p = pathlib.Path('/home/hatch/workspace/v_extends/sagrep/host_prelude.sa')
s = p.read_text()
find = pathlib.Path('/home/hatch/workspace/v_extends/sagrep/find.sa').read_text()
if '__ts_host_find' not in s:
    s = s.replace('@const TSC_BIN_PRE', find + '\n@const TSC_BIN_PRE', 1)
gb = s.index('@__ts_host_grep_buf')
old_start = s.index('L_LINE:\n', gb)
old_end = s.index('L_HIT2:\n', gb)
new = '''L_LINE:
    !more
    icase = and flags, 4
    hit = call @__ts_host_find(data, dlen, pos, patbody, plen, icase)
    !icase
    found = sge hit, 0
    br found -> L_FOUND, L_NOTFOUND
L_NOTFOUND:
    !found
    !hit
    !pos
    jmp L_DONE
L_FOUND:
    !found
    hitu = bitcast hit as u64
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
    !atstart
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
    startp = ptr_add data, lstart
    rem = sub dlen, lstart
    nlp = call @memchr(&startp, 10, rem)
    !rem
    hasnl = ne nlp, 0
    br hasnl -> L_WITHNL, L_NONL
L_WITHNL:
    !hasnl
    llen = sub nlp, startp
    !nlp
    nextpos = add lstart, llen
    nextpos2 = add nextpos, 1
    !nextpos
    jmp L_LNO
L_NONL:
    !hasnl
    !nlp
    llen = sub dlen, lstart
    nextpos2 = add dlen, 0
    jmp L_LNO
L_LNO:
    isn = and flags, 1
    br isn -> L_COUNTNL, L_HIT2
L_COUNTNL:
    !isn
    scan_slot = stack_alloc 8
    store scan_slot+0, pos as u64
    jmp L_NLLOOP
L_NLLOOP:
    scan = load scan_slot+0 as u64
    scanmore = ult scan, lstart
    br scanmore -> L_NLFIND, L_NLDONE
L_NLFIND:
    !scanmore
    scanp = ptr_add data, scan
    scanrem = sub lstart, scan
    nlp2 = call @memchr(&scanp, 10, scanrem)
    !scanrem
    !scanp
    hasnl2 = ne nlp2, 0
    br hasnl2 -> L_NLINC, L_NLDONE2
L_NLINC:
    !hasnl2
    nlpos = sub nlp2, data
    !nlp2
    lno = load lno_slot+0 as u64
    nlno = add lno, 1
    store lno_slot+0, nlno as u64
    !nlno
    !lno
    nscan = add nlpos, 1
    !nlpos
    store scan_slot+0, nscan as u64
    !nscan
    !scan
    jmp L_NLLOOP
L_NLDONE2:
    !hasnl2
    !nlp2
    !scan
    jmp L_HIT2
L_NLDONE:
    !scanmore
    !scan
    jmp L_HIT2
'''
s = s[:old_start] + new + s[old_end:]
# L_HIT2 drops ismatch (gone) -> remove; ADV2A trampoline drops ismatch -> remove trampoline usage
s = s.replace('L_HIT2:\n    !ismatch\n', 'L_HIT2:\n')
# isn now defined in L_LNO, EMIT drops isn again -> EMIT recomputes isn; rename there
s = s.replace('''    call @__ts_host_out(state, prefbody, preflen)
    isn = and flags, 1
    br isn -> L_EMITN, L_EMITLINE''', '''    call @__ts_host_out(state, prefbody, preflen)
    isn2 = and flags, 1
    br isn2 -> L_EMITN, L_EMITLINE''')
s = s.replace('L_EMITLINE:\n    !isn\n', 'L_EMITLINE:\n    !isn2\n')
# L_HIT2 incoming isn: COUNTNL path isn dropped, direct isn live -> drop in HIT2? paths: L_LNO br isn -> COUNTNL(!isn)/HIT2(isn live); NLDONE paths isn dropped.
s = s.replace('    br isn -> L_COUNTNL, L_HIT2', '    br isn -> L_COUNTNL, L_HIT2A')
gb2 = s.index('@__ts_host_grep_buf')
h = s.index('L_HIT2:\n', gb2)
s = s[:h] + 'L_HIT2A:\n    !isn\n    jmp L_HIT2\n' + s[h:]
# ADV2 lno increment: lno now set by counting; ADV2 increments lno each line - keep (next line)
# pos/lstart regs at ADV2: pos dropped there, lstart live -> drop lstart in ADV2
s = s.replace('''    !startp
    !llen
    !pos''', '''    !startp
    !llen
    !pos
    !lstart''')
p.write_text(s)
print('patched')
