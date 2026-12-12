import pathlib
p = pathlib.Path(__file__).parent / 'host_prelude.sa'
s = p.read_text()
def rep(old, new, cnt=1):
    global s
    assert s.count(old) == cnt, (s.count(old), old[:120])
    s = s.replace(old, new, cnt)

# 1) Skip full-file NUL bin-scan for -l/-c: emit ignores bin flag there
#    (binary notice only in normal line mode). Serial core only; parallel
#    range path passes bin_known>=0 and is untouched (-l never parallel).
rep("""L_BINSCAN:
    !bink
    nul = call @memchr(&data, 0, dlen)""",
"""L_BINSCAN:
    !bink
    clflag = and flags, 10
    br clflag -> L_SKIPBIN, L_BINSCAN2
L_SKIPBIN:
    !clflag
    jmp L_SCAN
L_BINSCAN2:
    !clflag
    nul = call @memchr(&data, 0, dlen)""")

# 2) -l direct early-exit on first find hit: no line-start back-scan,
#    no line-end memchr. cnt=1 preserves existing -lc behavior
#    (count emit precedence, early exit after first hit line).
rep("""L_FOUND:
    !found
    hitu = bitcast hit as u64""",
"""L_FOUND:
    !found
    isl9 = and flags, 8
    br isl9 -> L_LHIT, L_FOUND2
L_LHIT:
    !isl9
    !hit
    !pos
    store cnt_slot+0, 1 as i64
    jmp L_DONE
L_FOUND2:
    !isl9
    hitu = bitcast hit as u64""")

p.write_text(s)
print('patched', len(s))
