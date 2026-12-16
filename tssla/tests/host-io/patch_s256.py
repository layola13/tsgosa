#!/usr/bin/env python3
# sagrep low route A s256 (muse DM 55986): plain pread_par shard divisor
# 131072 -> 262144 (128K -> 256K shards) in __ts_host_grep_fd_pread_par.
# Regenerates translate.mjs from translate-base.mjs (main 3fc70e90).
# Scope: flags&2 (-c) keeps 196608 divisor; -n buf_par divisors
# (2097152) untouched. Pure -i shares the plain divisor (pread gate),
# so -i shard count halves too -- disclosed, priced in lowprice RESULT.
import sys

src = open('translate-base.mjs').read()

old = """L_NSPLAIN:
    !cntf
    ns0 = udiv dlen, 131072
"""
new = """L_NSPLAIN:
    !cntf
    ns0 = udiv dlen, 262144
"""
c = src.count(old)
assert c == 1, c
assert src.count("udiv dlen, 131072") == 1
src = src.replace(old, new)
assert "ns0 = udiv dlen, 196608" in src  # -c divisor untouched
open('translate.mjs', 'w').write(src)
print("patch_s256 ok: plain divisor 131072 -> 262144")
