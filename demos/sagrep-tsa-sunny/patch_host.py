import pathlib
p = pathlib.Path('/home/hatch/workspace/v_extends/print-inspect/work/translate.mjs')
s = p.read_text()
host = pathlib.Path('/home/hatch/workspace/v_extends/sagrep/host_prelude.sa').read_text()
assert 'HOST_PRELUDE' not in s
# insert prelude const before FLAT_DISPLAY_PRELUDE
anchor = 'const FLAT_DISPLAY_PRELUDE = `'
assert anchor in s
s = s.replace(anchor, 'const HOST_PRELUDE = `\n' + host + '`;\n\n' + anchor, 1)
# emit when enabled
old = "  if (G.flatDisplayEnabled) parts.push(FLAT_DISPLAY_PRELUDE.trim());"
assert old in s
s = s.replace(old, old + "\n  if (G.hostEnabled) parts.push(HOST_PRELUDE.trim());", 1)
# typeOfCall host returns
old2 = """  if (e.callee && e.callee.type === 'Identifier') {
    const __fd = findFunction(c.fc, e.callee.name);"""
assert old2 in s
s = s.replace(old2, """  if (e.callee && e.callee.type === 'Identifier' && e.callee.name.startsWith('host')) {
    const hn = e.callee.name;
    if (hn === 'hostArgc' || hn === 'hostGrep' || hn === 'hostGrepStdin' || hn === 'hostWalk') return NUM;
    if (hn === 'hostArgv' || hn === 'hostListDir') return STR;
    if (hn === 'hostIsDir') return BOOL;
    if (hn === 'hostEprint' || hn === 'hostExit') return VOID;
  }
""" + old2, 1)
# genCall intrinsics before parseInt
old3 = "      if (name === 'parseInt' || name === 'parseFloat') {"
assert old3 in s
intr = """      if (name.startsWith('host')) {
        G.hostEnabled = true;
        const argStr = (i) => { const v = genExpr(c, e.arguments[i]); return c.toStr(v); };
        const argNum = (i) => toI64(c, genExpr(c, e.arguments[i]));
        if (name === 'hostArgc') {
          const r = c.fresh('r'); c.ins(r + ' = call @__ts_host_argc()');
          const f = c.fresh('r'); c.ins(f + ' = sitofp ' + r + ' as f64'); c.ins('!' + r);
          return { reg: f, ty: NUM };
        }
        if (name === 'hostArgv') {
          const ii = argNum(0);
          const r = c.fresh('r'); c.ins(r + ' = call @__ts_host_argv(' + ii + ')'); c.ins('!' + ii);
          return { reg: r, ty: STR };
        }
        if (name === 'hostIsDir' || name === 'hostListDir') {
          const sv = argStr(0);
          const r = c.fresh('r');
          c.ins(r + ' = call @__ts_host_' + (name === 'hostIsDir' ? 'is_dir' : 'list_dir') + '(' + sv.reg + ')');
          c.ins('!' + sv.reg);
          return { reg: r, ty: name === 'hostIsDir' ? BOOL : STR };
        }
        if (name === 'hostGrep' || name === 'hostGrepStdin') {
          const regs = [];
          const nstr = name === 'hostGrep' ? 3 : 2;
          for (let i = 0; i < nstr; i++) regs.push(argStr(i).reg);
          const fl = argNum(nstr);
          const r = c.fresh('r');
          c.ins(r + ' = call @__ts_host_' + (name === 'hostGrep' ? 'grep' : 'grep_stdin') + '(' + regs.join(', ') + ', ' + fl + ')');
          for (const rg of regs) c.ins('!' + rg);
          c.ins('!' + fl);
          const f = c.fresh('r'); c.ins(f + ' = sitofp ' + r + ' as f64'); c.ins('!' + r);
          return { reg: f, ty: NUM };
        }
        if (name === 'hostWalk') {
          const regs = [argStr(0).reg, argStr(1).reg, argStr(2).reg];
          const fl = argNum(3);
          const md = argNum(4);
          const r = c.fresh('r');
          c.ins(r + ' = call @__ts_host_walk(' + regs.join(', ') + ', ' + fl + ', ' + md + ')');
          for (const rg of regs) c.ins('!' + rg);
          c.ins('!' + fl); c.ins('!' + md);
          const f = c.fresh('r'); c.ins(f + ' = sitofp ' + r + ' as f64'); c.ins('!' + r);
          return { reg: f, ty: NUM };
        }
        if (name === 'hostEprint') {
          const sv = argStr(0);
          c.ins('call @__ts_host_eprint(' + sv.reg + ')'); c.ins('!' + sv.reg);
          return { reg: null, ty: VOID };
        }
        if (name === 'hostExit') {
          const ii = argNum(0);
          c.ins('call @__ts_host_exit(' + ii + ')'); c.ins('!' + ii);
          return { reg: null, ty: VOID };
        }
        throw unsupported('HOST_INTRINSIC', 'unknown host intrinsic ' + name);
      }
"""
s = s.replace(old3, intr + old3, 1)
p.write_text(s)
print('patched', len(s))
