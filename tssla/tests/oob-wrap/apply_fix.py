import sys
p = '/media/vdb/sunny/oobwrap/repo/tssla/translate.mjs'
s = open(p).read()
orig = s

# 1) __ts_arr_grow wrap/dense-cap guard: esz = nc*stride can wrap u64 when
#    cap doubling passes 2^61 (stride 8); tot = esz+16 wraps too. Panic
#    loud past 512MB dense allocation instead of allocating a wrapped size.
old = """    nc2 = load nc_slot+0 as u64
    esz = mul nc2, stride
    tot = add esz, 16
"""
new = """    nc2 = load nc_slot+0 as u64
    esz = mul nc2, stride
    big = ugt esz, 536870912
    br big -> L_PANIC, L_OK
L_PANIC:
    !big
    !esz
    !nc2
    !len
    !cap
    !a
    !stride
    panic(77057)
L_OK:
    !big
    tot = add esz, 16
"""
assert s.count(old) == 1, 'grow anchor'
s = s.replace(old, new)

# 2) arrIndexRead: f64 range guard + clamp before fptosi (out-of-i64-range
#    fptosi is UB; roundtrip check alone does not reliably drop 1e19/Inf).
old = """  if (idx.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'array index of any type (6-7)');
  const ii = c.fresh('r');
  c.ins(ii + ' = fptosi ' + idx.reg + ' as i64');
  // (typed-oob, JEV integer_check 0.86/0.88) Fractional/NaN indices read
  // undefined in JS; fptosi alone truncates 1.5 to element 1 and NaN to
  // garbage. Roundtrip equality fails for both.
  const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + ii + ' as f64');
  const isInt = c.fresh('r'); c.ins(isInt + ' = fcmp_eq ' + fv + ', ' + idx.reg);
  c.ins('!' + fv);
  c.ins('!' + idx.reg);
"""
new = """  if (idx.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'array index of any type (6-7)');
  // (oob-wrap, JEV f64_range_guard 0.92/0.90) fptosi of an out-of-i64-range
  // index (1e19, Infinity) is UB and the roundtrip integer check does not
  // reliably drop it. Guard on f64 first and clamp to 0 before fptosi;
  // inRange joins the bounds conjunction below.
  const idxLo = c.fresh('r'); c.ins(idxLo + ' = fcmp_ge ' + idx.reg + ', 0.0');
  const idxHi = c.fresh('r'); c.ins(idxHi + ' = fcmp_lt ' + idx.reg + ', 9223372036854775808.0');
  const inRange = c.fresh('r'); c.ins(inRange + ' = and ' + idxLo + ', ' + idxHi);
  c.ins('!' + idxLo); c.ins('!' + idxHi);
  const cslot = c.fresh('s'); c.ins(cslot + ' = stack_alloc 8');
  const Lcs = c.newLabel('AICS'), Lcz = c.newLabel('AICZ'), Lcm = c.newLabel('AICM');
  const irDup = c.fresh('r'); c.ins(irDup + ' = add ' + inRange + ', 0');
  c.fn.br(irDup, Lcs, Lcz);
  c.fn.block(Lcs);
  c.ins('store ' + cslot + '+0, ' + idx.reg + ' as f64');
  c.fn.jmp(Lcm);
  c.fn.block(Lcz);
  c.ins('store ' + cslot + '+0, 0.0 as f64');
  c.fn.jmp(Lcm);
  c.fn.block(Lcm);
  const clamped = c.fresh('r'); c.ins(clamped + ' = load ' + cslot + '+0 as f64');
  const ii = c.fresh('r');
  c.ins(ii + ' = fptosi ' + clamped + ' as i64');
  c.ins('!' + clamped);
  // (typed-oob, JEV integer_check 0.86/0.88) Fractional/NaN indices read
  // undefined in JS; fptosi alone truncates 1.5 to element 1 and NaN to
  // garbage. Roundtrip equality fails for both.
  const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + ii + ' as f64');
  const isInt0 = c.fresh('r'); c.ins(isInt0 + ' = fcmp_eq ' + fv + ', ' + idx.reg);
  const isInt = c.fresh('r'); c.ins(isInt + ' = and ' + isInt0 + ', ' + inRange);
  c.ins('!' + fv);
  c.ins('!' + isInt0);
  c.ins('!' + inRange);
  c.ins('!' + idx.reg);
"""
assert s.count(old) == 1, 'read anchor'
s = s.replace(old, new)

# 3) arrIndexWrite: valid iff 0 <= idx < 4294967295 (JS max length; index
#    >= 2^32-1 is a named property / length-overflow, dropped like
#    negative/fractional) and integer; clamp before fptosi as in read.
old = """  val = c.coerce(val, bt.k === 'arr' ? bt.elem : ANY);
  const ii = c.fresh('r');
  c.ins(ii + ' = fptosi ' + idx.reg + ' as i64');
  // (typed-oob-write, JEV drop_write 0.9/0.9) Mirror the read integer
  // check: fractional/NaN indices truncate/garbage under fptosi alone,
  // and a negative index stored into the header cap slot (len read 0).
  // JS sets an invisible named property for such writes; drop the store.
  const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + ii + ' as f64');
  const isInt = c.fresh('r'); c.ins(isInt + ' = fcmp_eq ' + fv + ', ' + idx.reg);
  c.ins('!' + fv);
  c.ins('!' + idx.reg);
  const nonneg = c.fresh('r'); c.ins(nonneg + ' = sge ' + ii + ', 0');
  const valid = c.fresh('r'); c.ins(valid + ' = and ' + isInt + ', ' + nonneg);
  c.ins('!' + isInt); c.ins('!' + nonneg);
"""
new = """  val = c.coerce(val, bt.k === 'arr' ? bt.elem : ANY);
  // (oob-wrap, JEV f64_range_drop 0.88/0.90) No upper bound meant a write
  // at index >= 2^32 (JS named property, length unchanged), 1e19 or
  // Infinity dense-grew until cap-doubling wrapped u64 and the hole fill
  // segfaulted; fptosi out of i64 range is UB so the roundtrip check did
  // not drop them. Guard on f64: valid array index is 0 <= idx <
  // 4294967295 (max JS length); anything else drops like negative/
  // fractional. Clamp to 0 before fptosi.
  const idxLo = c.fresh('r'); c.ins(idxLo + ' = fcmp_ge ' + idx.reg + ', 0.0');
  const idxHi = c.fresh('r'); c.ins(idxHi + ' = fcmp_lt ' + idx.reg + ', 4294967295.0');
  const inRange = c.fresh('r'); c.ins(inRange + ' = and ' + idxLo + ', ' + idxHi);
  c.ins('!' + idxLo); c.ins('!' + idxHi);
  const cslot = c.fresh('s'); c.ins(cslot + ' = stack_alloc 8');
  const Lcs = c.newLabel('AWCS'), Lcz = c.newLabel('AWCZ'), Lcm = c.newLabel('AWCM');
  const irDup = c.fresh('r'); c.ins(irDup + ' = add ' + inRange + ', 0');
  c.fn.br(irDup, Lcs, Lcz);
  c.fn.block(Lcs);
  c.ins('store ' + cslot + '+0, ' + idx.reg + ' as f64');
  c.fn.jmp(Lcm);
  c.fn.block(Lcz);
  c.ins('store ' + cslot + '+0, 0.0 as f64');
  c.fn.jmp(Lcm);
  c.fn.block(Lcm);
  const clamped = c.fresh('r'); c.ins(clamped + ' = load ' + cslot + '+0 as f64');
  const ii = c.fresh('r');
  c.ins(ii + ' = fptosi ' + clamped + ' as i64');
  c.ins('!' + clamped);
  // (typed-oob-write, JEV drop_write 0.9/0.9) Mirror the read integer
  // check: fractional/NaN indices truncate/garbage under fptosi alone,
  // and a negative index stored into the header cap slot (len read 0).
  // JS sets an invisible named property for such writes; drop the store.
  const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + ii + ' as f64');
  const isInt = c.fresh('r'); c.ins(isInt + ' = fcmp_eq ' + fv + ', ' + idx.reg);
  c.ins('!' + fv);
  c.ins('!' + idx.reg);
  const valid = c.fresh('r'); c.ins(valid + ' = and ' + isInt + ', ' + inRange);
  c.ins('!' + isInt); c.ins('!' + inRange);
"""
assert s.count(old) == 1, 'write anchor'
s = s.replace(old, new)

# 4) dense-cap panic: valid sparse index beyond 256MB of elements would
#    dense-grow gigabytes (JS sparse). Panic loud (JEV dense_cap_panic
#    0.98/0.96) when a grow is needed past the cap; in-bounds writes to an
#    already-large array stay allowed.
old = """  c.fn.block(Ld);
  const Lc = c.newLabel('AWC'), Lg = c.newLabel('AWG'), Lf = c.newLabel('AWF');
  c.fn.jmp(Lc);
"""
new = """  c.fn.block(Ld);
  const limit = Math.floor(268435456 / st);
  const curL = c.fresh('r'); c.ins(curL + ' = load ' + bslot + '+0 as ptr');
  const lenL = c.fresh('r'); c.ins(lenL + ' = load ' + curL + '+0 as u64');
  c.ins('!' + curL);
  const needGrow = c.fresh('r'); c.ins(needGrow + ' = uge ' + ii + ', ' + lenL);
  c.ins('!' + lenL);
  const tooBig = c.fresh('r'); c.ins(tooBig + ' = uge ' + ii + ', ' + limit);
  const overCap = c.fresh('r'); c.ins(overCap + ' = and ' + needGrow + ', ' + tooBig);
  c.ins('!' + needGrow); c.ins('!' + tooBig);
  const Lpanic = c.newLabel('AWPANIC'), Lok = c.newLabel('AWOK');
  c.fn.br(overCap, Lpanic, Lok);
  c.fn.block(Lpanic);
  c.ins('!' + ii);
  dropVal();
  c.ins('panic(77057)');
  c.fn.block(Lok);
  const Lc = c.newLabel('AWC'), Lg = c.newLabel('AWG'), Lf = c.newLabel('AWF');
  c.fn.jmp(Lc);
"""
assert s.count(old) == 1, 'dense anchor'
s = s.replace(old, new)

open(p, 'w').write(s)
print('patched', len(orig.splitlines()), '->', len(s.splitlines()))
