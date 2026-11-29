#!/usr/bin/env python3
# Static auditor for SA register-state discipline (mirrors the sci referee):
#  - every register must be dropped exactly once on each path, or moved out via return
#  - at block merges, a register's state (Active/Consumed/Untracked) must agree
#  - stack_alloc slot registers are exempt from drops but must be defined before use
# Usage: audit_sa.py file.sa [--fn name]
import re, sys
from collections import defaultdict

DEF_RE = re.compile(r'^([A-Za-z_][\w]*)\s*=\s*(.*)$')
REG_RE = re.compile(r'[A-Za-z_][\w]*')

def parse(text):
    fns = {}
    cur_fn = None
    cur_blk = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith('//') or line.startswith('#'):
            continue
        if line.startswith('@') and line.endswith(':') and '(' in line:
            m = re.match(r'@([\w]+)\((.*)\)\s*->\s*([\w!]+):', line)
            if not m:
                continue
            cur_fn = m.group(1)
            params = []
            pstr = m.group(2).strip()
            if pstr:
                for p in pstr.split(','):
                    p = p.strip()
                    if p:
                        params.append(p.split(':')[0].strip().lstrip('^'))
            fns[cur_fn] = {'params': params, 'ret': m.group(3), 'blocks': {}, 'order': []}
            cur_blk = None
            continue
        if line.startswith('@const') or line.startswith('@import') or line.startswith('import'):
            continue
        if cur_fn and re.match(r'^[A-Za-z_][\w]*:$', line):
            cur_blk = line[:-1]
            fns[cur_fn]['blocks'][cur_blk] = []
            fns[cur_fn]['order'].append(cur_blk)
            continue
        if cur_fn and cur_blk is not None:
            fns[cur_fn]['blocks'][cur_blk].append(line)
    return fns

def regs_in(s):
    # registers referenced in an expression fragment (excluding op names / called fns / consts)
    out = []
    for tok in REG_RE.findall(s):
        out.append(tok)
    return out

OPS = set('''alloc stack_alloc load store ptr_add add sub mul sdiv udiv srem urem neg and or xor shl lshr ashr not
eq ne slt sle sgt sge ult ule ugt uge fadd fsub fmul fdiv fcmp_eq fcmp_ne fcmp_lt fcmp_le fcmp_gt fcmp_ge
trunc zext sext fptosi sitofp bitcast call call_indirect jmp br return panic as i64 i32 u64 u32 u8 i8 f64 f32 ptr void
sa_fmt_i64 sa_fmt_u64 sa_fmt_f64 sa_fmt_bool sa_fmt_buffer_data sa_fmt_buffer_len sa_fmt_buffer_free sa_print_bytes'''.split())

def audit_fn(name, fn, problems):
    blocks = fn['blocks']
    order = fn['order']
    if not order:
        return
    # successor map
    succ = {}
    for b, lines in blocks.items():
        s = []
        for ln in lines:
            if ln.startswith('jmp '):
                s.append(ln.split()[1])
            elif ln.startswith('br '):
                m = re.search(r'->\s*([\w]+),\s*([\w]+)', ln)
                if m:
                    s.extend([m.group(1), m.group(2)])
        succ[b] = s
    preds = defaultdict(list)
    for b, ss in succ.items():
        for t in ss:
            preds[t].append(b)
    # state: dict reg -> 'A' (active) / 'C' (consumed) / absent = untracked
    # slot regs (stack_alloc targets) are tracked as 'S' (exempt)
    entry_state = {}
    for p in fn['params']:
        entry_state[p] = 'A'
    in_state = {order[0]: dict(entry_state)}
    work = [order[0]]
    seen_iters = defaultdict(int)
    def join(a, b):
        # Untracked (absent) is compatible with any state; Active vs Consumed conflicts.
        out = dict(a)
        for k, v in b.items():
            if k in out and out[k] != v:
                if {out[k], v} == {'A', 'C'}:
                    return None, k
                out[k] = v if out[k] == 'S' else out[k]
            else:
                out[k] = v
        return out, None
    while work:
        b = work.pop(0)
        seen_iters[b] += 1
        if seen_iters[b] > 1000:
            problems.append(f"{name}:{b}: fixpoint did not converge")
            continue
        st = dict(in_state.get(b, {}))
        slots = set(r for r, v in st.items() if v == 'S')
        cur = dict(st)
        term = None
        for ln in blocks[b]:
            if ln.startswith('!'):
                r = ln[1:].strip()
                if cur.get(r) == 'C':
                    problems.append(f"{name}:{b}: double drop of {r}: {ln}")
                cur[r] = 'C'
                continue
            if ln.startswith('jmp ') or ln.startswith('br '):
                if ln.startswith('br '):
                    cond = ln.split()[1]
                    if cur.get(cond) not in ('A', 'S'):
                        problems.append(f"{name}:{b}: br cond {cond} not active: {ln}")
                term = ln
                continue
            if ln.startswith('return'):
                rest = ln[len('return'):].strip()
                retreg = rest if rest and not rest.startswith('(') and not re.fullmatch(r'-?[\d.]+', rest) else None
                for r, v in list(cur.items()):
                    if v == 'A' and r != retreg:
                        problems.append(f"{name}:{b}: register {r} still active at return")
                if retreg and cur.get(retreg) not in ('A', 'S'):
                    problems.append(f"{name}:{b}: returned register {retreg} not active")
                term = ln
                continue
            for mv in re.findall(r'\^([A-Za-z_][\w]*)', ln):
                if cur.get(mv) == 'C':
                    problems.append(f"{name}:{b}: double consume of {mv}: {ln}")
                cur[mv] = 'C'
            m = DEF_RE.match(ln)
            if m:
                tgt, rhs = m.group(1), m.group(2)
                if 'stack_alloc' in rhs:
                    cur[tgt] = 'S'
                    slots.add(tgt)
                    continue
                # uses: tokens in rhs that are known-active regs (^tok is a consume, not a use)
                rhs_uses = re.sub(r'\^[A-Za-z_][\w]*', '', rhs)
                for tok in regs_in(rhs_uses):
                    if tok in OPS or tok.startswith('TS') or tok == tgt:
                        continue
                    if cur.get(tok) == 'C':
                        problems.append(f"{name}:{b}: use of consumed register {tok}: {ln}")
                if cur.get(tgt) in ('A',):
                    problems.append(f"{name}:{b}: redefinition of active register {tgt}: {ln}")
                cur[tgt] = 'A'
                continue
            if ln.startswith('store ') or ln.startswith('call '):
                for mv in re.findall(r'\^([A-Za-z_][\w]*)', ln):
                    cur[mv] = 'C'
                for tok in regs_in(re.sub(r'\^[A-Za-z_][\w]*', '', ln)):
                    if tok in OPS:
                        continue
                    if cur.get(tok) == 'C':
                        problems.append(f"{name}:{b}: use of consumed register {tok}: {ln}")
                continue
            # other lines ignored
        # propagate to successors
        for t in succ[b]:
            prev = in_state.get(t)
            if prev is None:
                in_state[t] = dict(cur)
                work.append(t)
            else:
                merged, bad = join(prev, cur)
                if bad is not None:
                    if prev.get(bad) != cur.get(bad):
                        problems.append(f"{name}: merge conflict at {t} via {b}: register {bad} {prev.get(bad,'Untracked')} vs {cur.get(bad,'Untracked')}")
                    # keep prev to avoid infinite loop
                elif merged != prev:
                    in_state[t] = merged
                    work.append(t)
    # unreachable blocks with code are suspicious but allowed (dead)
    return

def main():
    path = sys.argv[1]
    only = None
    if '--fn' in sys.argv:
        only = sys.argv[sys.argv.index('--fn') + 1]
    text = open(path).read()
    fns = parse(text)
    problems = []
    for name, fn in fns.items():
        if only and name != only:
            continue
        audit_fn(name, fn, problems)
    seen = set()
    for p in problems:
        if p not in seen:
            seen.add(p)
            print(p)
    print(f"# {len(seen)} problems across {len(fns)} functions")
    return 1 if seen else 0

if __name__ == '__main__':
    sys.exit(main())
