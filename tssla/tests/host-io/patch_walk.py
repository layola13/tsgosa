import pathlib
d = pathlib.Path.home() / "workspace/v_extends/sagrep-walk"

# 1. core hint: small files (dlen<64K) also get rare hint when plen>=2
#    (score-only rare pick, no sampling pass).
old1 = """L_HINTDONE2:
    !big9
    jmp L_SLOOP
"""
new1 = """L_HINTDONE2:
    !big9
    plen9 = uge plen, 2
    br plen9 -> L_HINTSMALL, L_HINTDONE3
L_HINTDONE3:
    !plen9
    jmp L_SLOOP
L_HINTSMALL:
    !plen9
    packed9s = call @__ts_host_rare_pick(data, dlen, 0, patbody, plen, 1)
    rare9s = sge packed9s, 256
    !packed9s
    br rare9s -> L_HINTSMALLR, L_HINTSMALLM
L_HINTSMALLR:
    !rare9s
    store hint_slot+0, 32 as i64
    jmp L_SLOOP
L_HINTSMALLM:
    !rare9s
    store hint_slot+0, 16 as i64
    jmp L_SLOOP
"""

# 2. find: small remainder goes rare when hint bit32 set, else memmem.
old2 = """    br small -> L_FMEMMEM0B, L_RARE
L_FMEMMEM0B:
    !small
    jmp L_FMEMMEM
L_FMEMMEM0:
    !short
    jmp L_FMEMMEM
L_RARE:
    !small
    hintmem = and icase, 16
"""
new2 = """    br small -> L_FSMALLCHK, L_RARE
L_FSMALLCHK:
    !small
    hintrare0 = and icase, 32
    br hintrare0 -> L_FSMALLRARE, L_FMEMMEM0B
L_FSMALLRARE:
    !hintrare0
    jmp L_RARECHK
L_FMEMMEM0B:
    !hintrare0
    jmp L_FMEMMEM
L_FMEMMEM0:
    !short
    jmp L_FMEMMEM
L_RARE:
    !small
    jmp L_RARECHK
L_RARECHK:
    hintmem = and icase, 16
"""

# 3. density guard earlier: 4096 -> 256 candidates (small files too).
old3 = "    many = uge ncand, 4096\n"
new3 = "    many = uge ncand, 256\n"

# 4. emit: line+NL single out() when NL present in data.
old4 = """L_EMITLINE:
    !isn2
    call @__ts_host_out(state, startp, llen)
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_ADV2
"""
new4 = """L_EMITLINE:
    !isn2
    endpos = add lstart, llen
    hasnl3 = ugt nextpos2, endpos
    !endpos
    br hasnl3 -> L_EMITLINE2, L_EMITLINE3
L_EMITLINE2:
    !hasnl3
    llen1 = add llen, 1
    call @__ts_host_out(state, startp, llen1)
    !llen1
    jmp L_ADV2
L_EMITLINE3:
    !hasnl3
    call @__ts_host_out(state, startp, llen)
    call @__ts_host_out(state, &TSC_NL, 1)
    jmp L_ADV2
"""

for name in ("host_prelude.sa", "translate.mjs"):
    p = d / name
    s = p.read_text()
    for old, new in ((old1, new1), (old2, new2), (old3, new3), (old4, new4)):
        assert s.count(old) >= 1, (name, old[:40], s.count(old))
        s = s.replace(old, new)
    p.write_text(s)
    print(name, "patched")
