import pathlib
d = pathlib.Path.home() / "workspace/v_extends/sagrep-hostcmdline"

# 1. HOST_PRELUDE: single-read escaped cmdline (0x00 -> 01 01,
#    0x01 -> 01 02), so TS parses argv from one /proc read
#    instead of hostArgc + hostArgv(i) re-reading per call.
esc_fn = """@__ts_host_cmdline_esc() -> ptr:
L_ENTRY:
    cmd = call @__ts_host_cmdline()
    len = load cmd+0 as u64
    body = ptr_add cmd, 8
    cap = add len, len
    tot = add cap, 8
    out = alloc tot
    !tot
    !cap
    dst = ptr_add out, 8
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    o_slot = stack_alloc 8
    store o_slot+0, 0 as u64
    jmp L_ELOOP
L_ELOOP:
    i = load i_slot+0 as u64
    more = ult i, len
    br more -> L_EBODY, L_EDONE
L_EBODY:
    !more
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    is0 = eq ch, 0
    br is0 -> L_EESC1, L_ECHK1
L_ECHK1:
    !is0
    is1 = eq ch, 1
    br is1 -> L_EESC2, L_EPLAIN
L_EPLAIN:
    !is1
    o = load o_slot+0 as u64
    dp = ptr_add dst, o
    store dp+0, ch as u8
    !dp
    no = add o, 1
    store o_slot+0, no as u64
    !no
    !o
    !ch
    jmp L_ENEXT
L_EESC1:
    !is0
    o = load o_slot+0 as u64
    dp = ptr_add dst, o
    one = trunc 1 as u8
    store dp+0, one as u8
    dp2 = ptr_add dp, 1
    store dp2+0, one as u8
    !dp2
    !dp
    !one
    no = add o, 2
    store o_slot+0, no as u64
    !no
    !o
    !ch
    jmp L_ENEXT
L_EESC2:
    !is1
    o = load o_slot+0 as u64
    dp = ptr_add dst, o
    one = trunc 1 as u8
    store dp+0, one as u8
    !one
    dp2 = ptr_add dp, 1
    two = trunc 2 as u8
    store dp2+0, two as u8
    !two
    !dp2
    !dp
    no = add o, 2
    store o_slot+0, no as u64
    !no
    !o
    !ch
    jmp L_ENEXT
L_ENEXT:
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_ELOOP
L_EDONE:
    !more
    !i
    o = load o_slot+0 as u64
    store out+0, o as u64
    !o
    !dst
    !body
    !len
    !cmd
    return out

"""
anchor = "@__ts_host_argc() -> i64:\n"
for name in ("host_prelude.sa", "translate.mjs"):
    p = d / name
    s = p.read_text()
    assert s.count(anchor) == 1, (name, s.count(anchor))
    assert "__ts_host_cmdline_esc" not in s, name
    s = s.replace(anchor, esc_fn + anchor)
    p.write_text(s)
    print(name, "prelude patched")

# 2. translator intrinsic hostCmdline(): string
p = d / "translate.mjs"
s = p.read_text()
old_t = "    if (hn === 'hostArgv' || hn === 'hostListDir') return STR;\n"
new_t = "    if (hn === 'hostArgv' || hn === 'hostListDir' || hn === 'hostCmdline') return STR;\n"
assert s.count(old_t) == 1
s = s.replace(old_t, new_t)
old_g = """        if (name === 'hostArgv') {
          const ii = argNum(0);
          const r = c.fresh('r'); c.ins(r + ' = call @__ts_host_argv(' + ii + ')'); c.ins('!' + ii);
          return { reg: r, ty: STR };
        }
"""
new_g = old_g + """        if (name === 'hostCmdline') {
          const r = c.fresh('r'); c.ins(r + ' = call @__ts_host_cmdline_esc()');
          return { reg: r, ty: STR };
        }
"""
assert s.count(old_g) == 1
s = s.replace(old_g, new_g)
p.write_text(s)
print("translate.mjs intrinsic patched")

# 3. sagrep.ts: parseArgs once from hostCmdline
p = d / "sagrep.ts"
s = p.read_text()
old = "declare function hostArgv(i: number): string;\n"
assert s.count(old) == 1
s = s.replace(old, old + "declare function hostCmdline(): string;\n")
parse_fn = '''
// argv from one /proc/self/cmdline read: hostCmdline escapes
// 0x00 -> 01 01 (arg separator) and 0x01 -> 01 02.
function parseArgs(): string[] {
  const raw = hostCmdline();
  const args: string[] = [];
  let cur = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw.charAt(i);
    if (ch === "\\x01") {
      const nx = raw.charAt(i + 1);
      i++;
      if (nx === "\\x01") { args.push(cur); cur = ""; }
      else { cur += "\\x01"; }
    } else {
      cur += ch;
    }
  }
  return args;
}
'''
old_main = "function main(): void {\n  const argc = hostArgc();\n"
assert s.count(old_main) == 1, s.count(old_main)
s = s.replace(old_main, parse_fn + "\nfunction main(): void {\n  const argv = parseArgs();\n  const argc = argv.length;\n")
old_arg = "    const arg = hostArgv(i);\n"
assert s.count(old_arg) == 1
s = s.replace(old_arg, "    const arg = argv[i];\n")
p.write_text(s)
print("sagrep.ts parseArgs patched")
