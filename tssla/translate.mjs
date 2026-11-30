#!/usr/bin/env node
// TSSLA — TypeScript -> SA text translator (batch 1).
// Adjudicated semantics (2026-11-29, main session; see VOTE-RESULTS.md):
//   6-1  number = f64 single track (A_f64_single, arbiter ruling 2026-11-29)
//   6-1b bigint = source-level loud rejection (UNSUPPORTED_BIGINT)
//   6-2  null/undefined = ptr 0 sentinel + union absorption; checker layer
//        keeps null/undefined distinct (here: distinct static types)
//   6-3  exceptions = C_hybrid panic+try; batch 2 implements numeric throw
//        + try/catch/finally (payload = JS number carried in the rt exception
//        slot, observed at call/commit boundaries); string-message throws
//        stay rejected (UNSUPPORTED_ERROR_MESSAGE)
//   6-4  classes = contract/vtable direct translation
//   6-5  string = Utf8 (UTF-16 divergences recorded in DIVERGENCES)
//   6-6  arrays/objects = header-len layout
//   6-7  any/unknown = default reject + explicit gate (`as` assertion is
//        the gate; bare operations on any/unknown -> UNSUPPORTED_ANY_ESCAPE)
//   6-8  decorators = TC39 only (legacy -> loud reject)
// Parser: oxc (main-session decision). Output: SA text (sapy precedent).
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';

const TOOLS = process.env.TSSLA_TOOLS || '/media/vdb/tssla/tools';
const require2 = createRequire(path.join(TOOLS, 'noop.js'));
const { parseSync } = require2('oxc-parser');

export class Reject extends Error {
  constructor(code, detail) { super(code + (detail ? ': ' + detail : '')); this.code = code; this.detail = detail || ''; }
}
function unsupported(feat, detail) { return new Reject('UNSUPPORTED_' + feat, detail); }

// ---------------- types ----------------
export const NUM = { k: 'num' }, STR = { k: 'str' }, BOOL = { k: 'bool' },
  VOID = { k: 'void' }, NULLT = { k: 'null' }, UNDEF = { k: 'undef' },
  ANY = { k: 'any' }, SYM = { k: 'sym' };
export const arrT = (elem) => ({ k: 'arr', elem });
export const tupT = (elems) => ({ k: 'tup', elems });
export const objT = (fields, lits) => ({ k: 'obj', fields: fields.map(f => f && f.ty && f.ty.k === 'opt' ? { ...f, ty: f.ty.inner, opt: true } : f), lits: lits || null }); // fields: [{name,ty,opt,symId}]; lits: {field: literalValue} for discriminant narrowing
export function fieldInner(f) { return f.ty && f.ty.k === 'opt' ? f.ty.inner : f.ty; }
export function fieldIsOpt(f) { return !!(f.opt || (f.ty && f.ty.k === 'opt')); }
export const litT = (base, value) => ({ k: 'lit', base, value }); // literal type: base is STR/NUM/BOOL
export const clsT = (name, targs) => ({ k: 'cls', name, targs: targs || null });
export const fnT = (params, ret) => ({ k: 'fn', params, ret }); // params: [{name,ty,opt,def,rest}]
export const unionT = (opts) => ({ k: 'union', opts });
export const enumT = (name) => ({ k: 'enum', name });
export const tpT = (name) => ({ k: 'tp', name });
export const optT = (inner) => ({ k: 'opt', inner });

export function typeKey(t, seen) {
  if (!t) return 'void';
  if (typeof t === 'object') {
    seen = (seen instanceof Set) ? seen : new Set();
    if (seen.has(t)) return '↺';
    seen.add(t);
    const r = typeKeyInner(t, seen);
    seen.delete(t);
    return r;
  }
  return String(t);
}
function typeKeyInner(t, seen) {
  switch (t.k) {
    case 'arr': return 'arr<' + typeKey(t.elem, seen) + '>';
    case 'tup': return 'tup<' + t.elems.map(e => typeKey(e, seen)).join(',') + '>';
    case 'obj': return 'obj<' + t.fields.map(f => (f.symId != null ? '#' + f.symId : f.name) + (f.opt ? '?' : '') + ':' + typeKey(f.ty, seen)).join(',') + '>' + (t.lits ? '|L' + Object.keys(t.lits).sort().map(k => k + '=' + JSON.stringify(t.lits[k])).join(',') : '');
    case 'cls': return 'cls<' + t.name + (t.targs ? '<' + t.targs.map(x => typeKey(x, seen)).join(',') + '>' : '') + '>';
    case 'fn': return 'fn<' + t.params.map(p => typeKey(p.ty, seen)).join(',') + '->' + typeKey(t.ret, seen) + '>';
    case 'union': return 'union<' + t.opts.map(o => typeKey(o, seen)).join('|') + '>';
    case 'enum': return 'enum<' + t.name + '>';
    case 'opt': return 'opt<' + typeKey(t.inner, seen) + '>';
    case 'tp': return 'tp<' + t.name + '>';
    case 'lit': return 'lit<' + t.base.k + ':' + JSON.stringify(t.value) + '>';
    case 'obj2': return 'obj';
    default: return t.k;
  }
}
export function substType(t, map) { return substTypeR(t, map, new Map()); }
function substTypeR(t, map, seen) {
  if (!t) return t;
  if (t.k === 'tp') return map[t.name] || t;
  if (typeof t === 'object' && seen.has(t)) return seen.get(t);
  switch (t.k) {
    case 'arr': { const r = arrT(null); seen.set(t, r); r.elem = substTypeR(t.elem, map, seen); return r; }
    case 'tup': { const r = tupT([]); seen.set(t, r); r.elems = t.elems.map(e => substTypeR(e, map, seen)); return r; }
    case 'obj': { const r = objT([], t.lits); seen.set(t, r); r.fields = t.fields.map(f => ({ ...f, ty: substTypeR(f.ty, map, seen) })); return r; }
    case 'fn': { const r = fnT([], null); seen.set(t, r); r.params = t.params.map(p => ({ ...p, ty: substTypeR(p.ty, map, seen) })); r.ret = substTypeR(t.ret, map, seen); return r; }
    case 'union': { const r = unionT([]); seen.set(t, r); r.opts = t.opts.map(o => substTypeR(o, map, seen)); return r; }
    case 'opt': { const r = optT(null); seen.set(t, r); r.inner = substTypeR(t.inner, map, seen); return r; }
    case 'cls': return t.targs ? clsT(t.name, t.targs.map(x => substTypeR(x, map, seen))) : t;
    default: return t;
  }
}
// offset of field i in an obj/cls layout (all slots 8 bytes; opt fields 16)
export function fieldOffset(fields, idx) {
  let off = 0;
  for (let i = 0; i < idx; i++) off += fields[i].opt ? 16 : 8;
  return off;
}
export function fieldsSize(fields) {
  let s = 0; for (const f of fields) s += f.opt ? 16 : 8; return s;
}
export function findField(fields, name) {
  for (let i = 0; i < fields.length; i++) if (fields[i].name === name && fields[i].symId == null) return i;
  return -1;
}

// ---------------- module state ----------------
export const G = {
  files: new Map(),        // abs path -> {program, dir, prefix, decls}
  order: [],               // file keys in load order (imports first)
  consts: [],              // @const lines
  constByKey: new Map(),   // dedupe key -> const name
  rtSlots: [],             // [{key, comment}] each 8 bytes
  rtIndex: new Map(),      // key -> slot index
  funcs: [],               // emitted SA function texts
  fnQueue: [],             // pending codegen jobs
  classes: new Map(),      // name -> class info
  enums: new Map(),        // name -> {members:[{name,value}], file}
  ifaces: new Map(),       // name -> type (obj/fn/union...) with file scope for resolution
  aliases: new Map(),
  functions: new Map(),    // saName -> fn info
  anonN: 0,
  strLits: [],             // [{key, bytes}] materialized in rt
  symDecls: 0,
};
export function rtSlot(key, comment) {
  if (G.rtIndex.has(key)) return G.rtIndex.get(key);
  const i = G.rtSlots.length; G.rtSlots.push({ key, comment: comment || '' }); G.rtIndex.set(key, i); return i;
}
export function strConst(bytes) {
  const key = 's:' + bytes.toString('hex');
  if (G.constByKey.has(key)) return G.constByKey.get(key);
  const name = 'TS_C' + G.consts.length;
  const esc = bytes.toString('latin1').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    .replace(/[^\x20-\x7e]/g, (c) => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0'));
  G.consts.push('@const ' + name + ' = utf8:"' + esc + '"');
  G.constByKey.set(key, name);
  return name;
}
export function strLitSlot(text) {
  const bytes = Buffer.from(text, 'utf8');
  const key = 'lit:' + bytes.toString('hex');
  if (G.rtIndex.has(key)) return G.rtIndex.get(key);
  const slot = rtSlot(key, 'string literal');
  G.strLits.push({ slot, bytes });
  return slot;
}

// ---------------- AST helpers ----------------
export function isId(n, name) { return n && n.type === 'Identifier' && (name === undefined || n.name === name); }
export function memberName(m) {
  if (!m || m.type !== 'MemberExpression') return null;
  if (!m.computed && m.property.type === 'PrivateIdentifier') return '#' + m.property.name;
  if (!m.computed && m.property.type === 'Identifier') return m.property.name;
  if (m.computed && m.property.type === 'Literal' && typeof m.property.value === 'string') return m.property.value;
  return null;
}
export function* walk(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const c of node) yield* walk(c); return; }
  if (node.type) yield node;
  for (const k of Object.keys(node)) {
    if (k === 'typeAnnotation' || k === 'returnType' || k === 'superTypeParameters' || k === 'typeParameters') continue;
    const v = node[k];
    if (v && typeof v === 'object') yield* walk(v);
  }
}
// source-order walk including type positions only where needed
export function* walkAll(node) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const c of node) yield* walkAll(c); return; }
  if (node.type) yield node;
  for (const k of Object.keys(node)) {
    const v = node[k];
    if (v && typeof v === 'object') yield* walkAll(v);
  }
}

// ---------------- reject pre-scan (source order) ----------------
export function rejectScan(program, fileCtx) {
  const triggers = [];
  const add = (node, code, detail) => triggers.push({ start: node.start ?? 0, code, detail });
  for (const n of walkAll(program)) {
    switch (n.type) {
      case 'BigIntLiteral': add(n, 'UNSUPPORTED_BIGINT', 'bigint literal (6-1b)'); break;
      case 'TSBigIntKeyword': add(n, 'UNSUPPORTED_BIGINT', 'bigint type (6-1b)'); break;
      case 'WithStatement': add(n, 'UNSUPPORTED_WITH_STATEMENT', 'with statement'); break;
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression':
        if (n.async && n.generator) add(n, 'UNSUPPORTED_ASYNC_GENERATOR', 'async generator (B class)');
        else if (n.generator) add(n, 'UNSUPPORTED_GENERATOR', 'generator (B class: state-machine lowering not in batch 1)');
        else if (n.async) add(n, 'UNSUPPORTED_ASYNC', 'async function (B class: executor lowering not in batch 1)');
        break;
      case 'ThrowStatement': {
        // 6-3 C_hybrid (batch 2): numeric throws are implemented; only the
        // string-message shapes stay rejected here (statically decidable
        // ones — a string-typed variable throw is rejected at codegen by
        // type). `throw new Error(...)` must be caught here so the code
        // stays UNSUPPORTED_ERROR_MESSAGE even though the catch body of a
        // surrounding try is generated before the throwing function body.
        const a = n.argument;
        if (a && a.type === 'NewExpression' && isId(a.callee, 'Error'))
          add(n, 'UNSUPPORTED_ERROR_MESSAGE', 'throw new Error: string-message surface undecided (6-3)');
        else if (a && a.type === 'Literal' && typeof a.value === 'string')
          add(n, 'UNSUPPORTED_ERROR_MESSAGE', 'throw string literal (6-3)');
        else if (a && a.type === 'TemplateLiteral')
          add(n, 'UNSUPPORTED_ERROR_MESSAGE', 'throw template string (6-3)');
        break;
      }
      case 'Literal':
        if (n.regex) add(n, 'UNSUPPORTED_REGEXP', 'RegExp literal (B class: no regexp engine yet)');
        break;
      case 'MemberExpression': {
        const chain = chainNames(n);
        if (chain && chain[0] === 'Intl') add(n, 'UNSUPPORTED_INTL', 'Intl.* (B class: no Intl helpers yet)');
        break;
      }
      case 'ObjectExpression':
        for (const p of n.properties) {
          if (p.type === 'Property' && !p.computed) {
            const kn = p.key && (p.key.name || (p.key.type === 'Literal' ? p.key.value : null));
            if (kn === '__proto__') add(n, 'UNSUPPORTED_PROTO_MUTATION', '__proto__ key in object literal');
          }
        }
        break;
      case 'CallExpression':
        if (isId(n.callee, 'RegExp')) add(n, 'UNSUPPORTED_REGEXP', 'RegExp() (B class: no regexp engine yet)');
        if (isId(n.callee, 'eval')) add(n, 'UNSUPPORTED_EVAL', 'eval()');
        if (isId(n.callee, 'BigInt')) add(n, 'UNSUPPORTED_BIGINT', 'BigInt() call (6-1b)');
        if (n.callee.type === 'MemberExpression') {
          const o = n.callee.object, mn = memberName(n.callee);
          if (isId(o, 'Reflect')) add(n, 'UNSUPPORTED_REFLECT_META', 'Reflect.*');
          if (isId(o, 'Array') && mn === 'isArray') add(n, 'UNSUPPORTED_ARRAY_ISARRAY', 'Array.isArray (dynamic tag surface)');
          if (isId(o, 'Proxy')) add(n, 'UNSUPPORTED_REFLECT_META', 'Proxy.*');
        }
        if (isId(n.callee, 'Proxy')) add(n, 'UNSUPPORTED_REFLECT_META', 'Proxy');
        break;
      case 'NewExpression':
        if (isId(n.callee, 'RegExp')) add(n, 'UNSUPPORTED_REGEXP', 'new RegExp (B class: no regexp engine yet)');
        if (isId(n.callee, 'Function')) add(n, 'UNSUPPORTED_DYNAMIC_EXEC', 'new Function()');
        if (isId(n.callee, 'Proxy')) add(n, 'UNSUPPORTED_REFLECT_META', 'new Proxy()');
        if (isId(n.callee, 'Map') || isId(n.callee, 'Set') || isId(n.callee, 'WeakMap') || isId(n.callee, 'WeakSet'))
          add(n, 'UNSUPPORTED_MAP_SET', 'Map/Set (B class: sa_std native helpers not in batch 1)');
        break;
      case 'AssignmentExpression': {
        // prototype mutation: any assignment whose target chain mentions .prototype
        let t = n.left, proto = false;
        const unwrapP = (x) => { while (x && (x.type === 'TSAsExpression' || x.type === 'TSSatisfiesExpression' || x.type === 'TSNonNullExpression' || x.type === 'ParenthesizedExpression')) x = x.expression; return x; };
        t = unwrapP(t);
        while (t && t.type === 'MemberExpression') { if (memberName(t) === 'prototype') proto = true; t = unwrapP(t.object); }
        if (proto) add(n, 'UNSUPPORTED_PROTO_MUTATION', 'prototype mutation');
        if (n.left.type === 'MemberExpression' && n.left.computed && n.left.property.type === 'Literal' && n.left.property.value === '__proto__')
          add(n, 'UNSUPPORTED_PROTO_MUTATION', '__proto__ write');
        break;
      }
      case 'ClassExpression': {
        if (n.superClass) {
          const sc = n.superClass;
          if (!(sc.type === 'Identifier' && fileCtx.classNames.has(sc.name)))
            add(n, 'UNSUPPORTED_MIXIN_REFLECTION', 'class extends non-class value (mixin)');
          else add(n, 'UNSUPPORTED_CLASS_EXPRESSION', 'class expression');
        } else add(n, 'UNSUPPORTED_CLASS_EXPRESSION', 'class expression');
        break;
      }
      case 'ClassDeclaration':
        if (n.superClass && n.superClass.type === 'Identifier' && !fileCtx.classNames.has(n.superClass.name))
          add(n, 'UNSUPPORTED_MIXIN_REFLECTION', 'class extends undeclared base ' + n.superClass.name);
        break;
      case 'BinaryExpression':
        if (n.operator === 'in') add(n, 'UNSUPPORTED_IN_OPERATOR', 'in operator');
        break;
    }
  }
  if (triggers.length) {
    triggers.sort((a, b) => a.start - b.start);
    throw new Reject(triggers[0].code, triggers[0].detail);
  }
}

// ---------------- type resolution ----------------
export function resolveTypeNode(tn, fc, tps) {
  if (!tn) return ANY;
  tps = tps || new Set();
  switch (tn.type) {
    case 'TSNumberKeyword': return NUM;
    case 'TSStringKeyword': return STR;
    case 'TSBooleanKeyword': return BOOL;
    case 'TSVoidKeyword': return VOID;
    case 'TSNullKeyword': return NULLT;
    case 'TSUndefinedKeyword': return UNDEF;
    case 'TSAnyKeyword': case 'TSUnknownKeyword': case 'TSObjectKeyword': return ANY;
    case 'TSNeverKeyword': return VOID;
    case 'TSSymbolKeyword': return SYM;
    case 'TSBigIntKeyword': throw unsupported('BIGINT', 'bigint type (6-1b)');
    case 'TSArrayType': return arrT(resolveTypeNode(tn.elementType, fc, tps));
    case 'TSTupleType':
      return tupT(tn.elementTypes.map(e => resolveTypeNode(unwrapTupleElem(e), fc, tps)));
    case 'TSParenthesizedType': return resolveTypeNode(tn.typeAnnotation, fc, tps);
    case 'TSLiteralType': {
      const l = tn.literal;
      if (!l) return ANY;
      if (l.type === 'TemplateLiteral') return STR;
      if (typeof l.value === 'string') return litT(STR, l.value);
      if (typeof l.value === 'number') return litT(NUM, l.value);
      if (typeof l.value === 'boolean') return litT(BOOL, l.value);
      return ANY;
    }
    case 'TSTemplateLiteralType': return STR;
    case 'TSUnionType': {
      let opts = [];
      for (const o of tn.types) { const r = resolveTypeNode(o, fc, tps); if (r.k === 'union') opts.push(...r.opts); else if (r.k !== 'void') opts.push(r); }
      const nonNull = opts.filter(o => o.k !== 'null' && o.k !== 'undef');
      if (nonNull.length === 0) return opts[0] || UNDEF;
      if (nonNull.length === 1 && opts.length > 1) return optT(nonNull[0]);
      if (opts.every(o => o.k === 'obj')) return mergeObjTypes(opts);
      if (opts.length === 1) return opts[0];
      return unionT(opts);
    }
    case 'TSIntersectionType': {
      const parts = tn.types.map(t => resolveTypeNode(t, fc, tps));
      const objs = parts.filter(p => p.k === 'obj');
      if (objs.length === parts.length) return mergeObjTypes(objs);
      return parts.find(p => p.k !== 'any') || ANY;
    }
    case 'TSTypeLiteral': {
      const mapped = (tn.members || []).filter(m => m.type === 'TSMappedType');
      if (mapped.length) {
        if ((tn.members || []).length === 1) return evalMappedType(mapped[0], fc, tps);
        return ANY;
      }
      return objFromTypeLiteral(tn, fc, tps);
    }
    case 'TSFunctionType': case 'TSConstructorType': {
      const params = (tn.parameters || tn.params || []).map(p => paramFromNode(p, fc, tps)).filter(Boolean);
      const ret = tn.returnType ? resolveTypeNode(tn.returnType.typeAnnotation || tn.returnType, fc, tps) : VOID;
      return fnT(params, ret);
    }
    case 'TSTypeReference': return resolveTypeRef(tn, fc, tps);
    case 'TSTypeOperator': {
      if (tn.operator === 'keyof') {
        const inner = resolveTypeNode(tn.typeAnnotation, fc, tps);
        if (inner.k === 'obj') { const ks = inner.fields.filter(f => f.symId == null).map(f => litT(STR, f.name)); return ks.length === 1 ? ks[0] : unionT(ks); }
        if (inner.k === 'union') { const per = inner.opts.map(o => o.k === 'obj' ? o.fields.filter(f => f.symId == null).map(f => f.name) : []); const common = per.length ? per[0].filter(n => per.every(p => p.includes(n))) : []; return common.length === 1 ? litT(STR, common[0]) : unionT(common.map(n => litT(STR, n))); }
        return STR;
      }
      if (tn.operator === 'unique') return SYM;
      return resolveTypeNode(tn.typeAnnotation, fc, tps);
    }
    case 'TSIndexedAccessType': {
      const ot = resolveTypeNode(tn.objectType, fc, tps);
      const it = resolveTypeNode(tn.indexType, fc, tps);
      const pick = (o, idx) => {
        if (o.k === 'obj' && idx.k === 'lit' && typeof idx.value === 'string') { const fi = findField(o.fields, idx.value); return fi >= 0 ? (fieldIsOpt(o.fields[fi]) ? optT(o.fields[fi].ty) : o.fields[fi].ty) : ANY; }
        if (o.k === 'arr' && idx.k === 'lit') return o.elem;
        if (o.k === 'tup' && idx.k === 'lit' && typeof idx.value === 'number') return o.elems[idx.value] || ANY;
        if (o.k === 'union') { const rs = o.opts.map(x => pick(x, idx)); return rs.length === 1 ? rs[0] : unionT(rs); }
        return ANY;
      };
      if (it.k === 'union') { const rs = it.opts.map(x => pick(ot, x)); const seen = new Map(); for (const r of rs) seen.set(typeKey(r), r); const u = [...seen.values()]; return u.length === 1 ? u[0] : unionT(u); }
      return pick(ot, it);
    }
    case 'TSConditionalType': case 'TSInferType':
      return ANY; // D class: erased; values take their type from initializers
    case 'TSMappedType': return evalMappedType(tn, fc, tps);
    case 'TSTypeQuery': {
      const nm = tn.exprName && tn.exprName.name;
      const fd = nm ? findFunction(fc, nm) : null;
      return fd ? fnTypeOfFd(fd, null) : ANY;
    }
    case 'TSRestType': return arrT(resolveTypeNode(tn.typeAnnotation, fc, tps));
    case 'TSOptionalType': return optT(resolveTypeNode(tn.typeAnnotation, fc, tps));
    default: return ANY;
  }
}
function unwrapTupleElem(e) {
  if (e.type === 'TSNamedTupleMember') return e.elementType;
  if (e.type === 'TSRestType' || e.type === 'TSOptionalType') return e.typeAnnotation;
  return e;
}
export function mergeObjTypes(objs) {
  const fields = [];
  const seen = new Map();
  for (const o of objs) for (const f of o.fields) {
    if (f.symId != null) { fields.push(f); continue; }
    if (seen.has(f.name)) {
      const ex = fields[seen.get(f.name)];
      if (typeKey(ex.ty) !== typeKey(f.ty)) ex.ty = ANY;
    } else { seen.set(f.name, fields.length); fields.push({ ...f }); }
  }
  // fields not present in every obj become optional
  for (const f of fields) {
    if (f.symId != null) continue;
    if (!objs.every(o => o.fields.some(g => g.name === f.name))) f.opt = true;
  }
  const lits = {};
  for (const o of objs) if (o.lits) for (const k of Object.keys(o.lits)) {
    if (lits[k] === undefined) lits[k] = o.lits[k];
    else if (lits[k] !== o.lits[k]) delete lits[k];
  }
  return objT(fields, Object.keys(lits).length ? lits : null);
}
function objFromTypeLiteral(tn, fc, tps) {
  const fields = [];
  const lits = {};
  for (const m of tn.members || []) {
    if (m.type === 'TSPropertySignature') {
      const name = m.key.name || m.key.value;
      let ty = m.typeAnnotation ? resolveTypeNode(m.typeAnnotation.typeAnnotation, fc, tps) : ANY;
      if (ty.k === 'lit') { lits[name] = ty.value; ty = ty.base; }
      if (m.computed && m.key.type === 'Identifier' && fc.symbols.has(m.key.name)) {
        fields.push({ name: null, symId: fc.symbols.get(m.key.name), ty, opt: !!m.optional });
      } else fields.push({ name, ty, opt: !!m.optional });
    } else if (m.type === 'TSMethodSignature') {
      const name = m.key.name || m.key.value;
      fields.push({ name, ty: fnTypeFromSig(m, fc, tps), opt: !!m.optional });
    } else if (m.type === 'TSCallSignatureDeclaration') {
      fields.push({ name: '__call', ty: fnTypeFromSig(m, fc, tps), opt: false });
    } else if (m.type === 'TSIndexSignature') {
      const p = (m.parameters || [])[0];
      const ann = p && p.typeAnnotation ? p.typeAnnotation.typeAnnotation : null;
      const symName = ann && ann.type === 'TSSymbolKeyword' && p.type === 'Identifier' ? p.name : (ann && ann.type === 'Identifier' ? ann.name : (!ann && p && p.type === 'Identifier' ? p.name : null));
      if (symName && fc.symbols.has(symName)) {
        fields.push({ name: null, symId: fc.symbols.get(symName), ty: m.typeAnnotation ? resolveTypeNode(m.typeAnnotation.typeAnnotation, fc, tps) : ANY, opt: false });
      }
    }
  }
  return objT(fields, Object.keys(lits).length ? lits : null);
}
export function substTypeNode(node, map) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(x => substTypeNode(x, map));
  if (node.type === 'TSTypeReference' && node.typeName && node.typeName.type === 'Identifier' && map[node.typeName.name] && !node.typeArguments && !node.typeParameters) {
    const rep = map[node.typeName.name];
    if (rep.type === 'TSTypeReference' && rep.typeName && rep.typeName.name === node.typeName.name && !rep.typeArguments && !rep.typeParameters) return rep;
    return substTypeNode(rep, map);
  }
  const out = {};
  for (const k of Object.keys(node)) out[k] = substTypeNode(node[k], map);
  return out;
}
export function evalMappedType(m, fc, tps) {
  // {[K in C]: V} — homomorphic (keyof) and key-subset (Pick-style) forms
  const keyName = m.key && m.key.name;
  let keys = null, srcTy = null;
  if (m.constraint && m.constraint.type === 'TSTypeOperator' && m.constraint.operator === 'keyof') {
    srcTy = resolveTypeNode(m.constraint.typeAnnotation, fc, tps);
    if (srcTy.k === 'obj') keys = srcTy.fields.filter(f => f.symId == null).map(f => f.name);
  } else {
    const ct = m.constraint ? resolveTypeNode(m.constraint, fc, tps) : ANY;
    const collect = (x) => { if (x.k === 'lit' && typeof x.value === 'string') (keys = keys || []).push(x.value); else if (x.k === 'union') x.opts.forEach(collect); };
    collect(ct);
    if (m.typeAnnotation && m.typeAnnotation.type === 'TSIndexedAccessType') srcTy = resolveTypeNode(m.typeAnnotation.objectType, fc, tps);
  }
  if (!keys || !srcTy || srcTy.k !== 'obj') return ANY;
  const fields = [];
  for (const k of keys) {
    let vty = null;
    if (m.typeAnnotation) {
      const sub = substTypeNode(m.typeAnnotation, { [keyName]: { type: 'TSLiteralType', literal: { type: 'Literal', value: k } } });
      vty = resolveTypeNode(sub, fc, tps);
    }
    const sf = srcTy.fields[findField(srcTy.fields, k)];
    fields.push({ name: k, ty: vty && vty.k !== 'any' ? vty : (sf ? sf.ty : ANY), opt: m.optional === '+' ? true : (sf ? !!sf.opt : false) });
  }
  return objT(fields, srcTy.lits);
}
export function fnTypeFromSig(m, fc, tps) {
  const params = (m.parameters || m.params || []).map(p => paramFromNode(p, fc, tps)).filter(Boolean);
  const ret = m.returnType ? resolveTypeNode(m.returnType.typeAnnotation, fc, tps) : VOID;
  return fnT(params, ret);
}
export function paramFromNode(p, fc, tps) {
  let node = p, def = null, rest = false;
  if (p.type === 'AssignmentPattern') { node = p.left; def = p.right; }
  if (p.type === 'RestElement') { node = p.argument; rest = true; }
  if (node.type === 'TSParameterProperty') node = node.parameter;
  if (node.type === 'Identifier' && node.name === 'this') return null; // TS this-parameter: served by the self register
  const name = node.type === 'Identifier' ? node.name : '_';
  let ty = ANY;
  const annNode = node.typeAnnotation || p.typeAnnotation;
  if (annNode) ty = resolveTypeNode(annNode.typeAnnotation, fc, tps);
  let restArr = false;
  if (rest && ty.k !== 'arr') {
    if (ty.k === 'tp') restArr = true; // annotation IS the array type (e.g. ...items: T)
    else ty = arrT(ty);
  }
  return { name, ty, opt: !!(node.optional || def), def, rest, restArr };
}
function resolveTypeRef(tn, fc, tps) {
  const name = tn.typeName && tn.typeName.type === 'Identifier' ? tn.typeName.name : null;
  if (!name) return ANY;
  if (tps.has(name)) return tpT(name);
  const args = (tn.typeArguments && tn.typeArguments.params) || tn.typeParameters && tn.typeParameters.params || [];
  switch (name) {
    case 'Array': case 'ReadonlyArray': return arrT(args[0] ? resolveTypeNode(args[0], fc, tps) : ANY);
    case 'Promise': return args[0] ? resolveTypeNode(args[0], fc, tps) : VOID;
    case 'Partial': case 'Required': case 'Readonly': {
      const t = args[0] ? resolveTypeNode(args[0], fc, tps) : ANY;
      if (t.k !== 'obj' || name === 'Readonly') return t;
      return objT(t.fields.map(f => ({ ...f, opt: name === 'Partial' ? true : false })), t.lits);
    }
    case 'NonNullable': {
      const t = args[0] ? resolveTypeNode(args[0], fc, tps) : ANY;
      if (t.k === 'opt') return t.inner;
      if (t.k === 'union') { const o = t.opts.filter(x => x.k !== 'null' && x.k !== 'undef'); return o.length === 1 ? o[0] : unionT(o); }
      return t;
    }
    case 'Pick': case 'Omit': {
      const t = args[0] ? resolveTypeNode(args[0], fc, tps) : ANY;
      const kt = args[1] ? resolveTypeNode(args[1], fc, tps) : ANY;
      if (t.k !== 'obj') return t;
      const names = new Set();
      const collect = (x) => { if (x.k === 'lit') names.add(x.value); else if (x.k === 'union') x.opts.forEach(collect); else if (x.k === 'str') t.fields.forEach(f => names.add(f.name)); };
      collect(kt);
      return objT(t.fields.filter(f => name === 'Pick' ? names.has(f.name) : !names.has(f.name)), t.lits);
    }
    case 'Record': return objT([]);
    case 'Date': return { k: 'date' };
    case 'ReturnType': {
      const q = args[0];
      if (q && q.type === 'TSTypeQuery' && q.exprName && q.exprName.name) {
        const fd = fc.functions.get(q.exprName.name);
        if (fd) { const sig = fd.sigs[0]; return sig ? sig.retTy : ANY; }
      }
      return ANY;
    }
    case 'Exclude': case 'Extract': {
      const a = args[0] ? resolveTypeNode(args[0], fc, tps) : ANY;
      const b = args[1] ? resolveTypeNode(args[1], fc, tps) : ANY;
      const bKeys = new Set(); const collect = (x) => { bKeys.add(typeKey(x)); if (x.k === 'union') x.opts.forEach(collect); }; collect(b);
      const match = (x) => bKeys.has(typeKey(x)) || (x.k === 'lit' && bKeys.has(typeKey(x.base))) || (b.k !== 'union' && b.k === x.k && b.k !== 'lit' && x.k !== 'lit');
      if (a.k === 'union') { const o = a.opts.filter(x => name === 'Exclude' ? !match(x) : match(x)); return o.length === 0 ? VOID : o.length === 1 ? o[0] : unionT(o); }
      return name === 'Exclude' ? (match(a) ? VOID : a) : (match(a) ? a : VOID);
    }
    case 'Map': case 'Set': throw unsupported('MAP_SET', 'Map/Set type');
  }
  if (fc.enums.has(name)) return enumT(name);
  if (fc.classes.has(name)) {
    const ci = fc.classes.get(name);
    if (ci.typeParams && ci.typeParams.length && args.length) return clsT(name, args.map(a => resolveTypeNode(a, fc, tps)));
    return clsT(name);
  }
  if (fc.ifaces.has(name)) {
    const d = fc.ifaces.get(name);
    return instantiateNamed(d, args, fc, tps);
  }
  if (fc.aliases.has(name)) {
    const d = fc.aliases.get(name);
    return instantiateNamed(d, args, fc, tps);
  }
  if (fc.importedTypes && fc.importedTypes.has(name)) {
    const it = fc.importedTypes.get(name);
    return resolveTypeRef({ ...tn, typeName: { type: 'Identifier', name: it.imported } }, it.fc, tps);
  }
  return ANY;
}
// Structural key for a TS type node (always terminates: walks the finite AST,
// never resolves types). Used to guard recursive generic alias instantiation.
export function typeNodeKey(node) {
  if (!node || typeof node !== 'object') return 'void';
  switch (node.type) {
    case 'TSNumberKeyword': return 'num';
    case 'TSStringKeyword': return 'str';
    case 'TSBooleanKeyword': return 'bool';
    case 'TSVoidKeyword': return 'void';
    case 'TSNullKeyword': return 'null';
    case 'TSUndefinedKeyword': return 'undef';
    case 'TSAnyKeyword': return 'any';
    case 'TSUnknownKeyword': return 'unknown';
    case 'TSNeverKeyword': return 'never';
    case 'TSObjectKeyword': return 'obj';
    case 'TSSymbolKeyword': return 'sym';
    case 'TSBigIntKeyword': return 'bigint';
    case 'TSTypeReference': {
      const n = node.typeName && node.typeName.type === 'Identifier' ? node.typeName.name : (node.typeName && node.typeName.type === 'TSQualifiedName' ? node.typeName.right.name : '?');
      const tps = node.typeArguments && node.typeArguments.params ? node.typeArguments.params : (node.typeParameters && node.typeParameters.params ? node.typeParameters.params : []);
      return n + (tps.length ? '<' + tps.map(x => typeNodeKey(x)).join(',') + '>' : '');
    }
    case 'TSArrayType': return 'arr<' + typeNodeKey(node.elementType) + '>';
    case 'TSUnionType': return 'union<' + (node.types || []).map(x => typeNodeKey(x)).join('|') + '>';
    case 'TSIntersectionType': return 'inter<' + (node.types || []).map(x => typeNodeKey(x)).join('&') + '>';
    case 'TSLiteralType': return 'lit<' + JSON.stringify(node.literal && node.literal.value) + '>';
    case 'TSTypeLiteral': return 'objlit<' + (node.members || []).map(m => (m.key && (m.key.name || m.key.value) || '?') + ':' + (m.typeAnnotation ? typeNodeKey(m.typeAnnotation.typeAnnotation) : '?')).join(',') + '>';
    case 'TSFunctionType': case 'TSConstructorType': return 'fn';
    case 'TSTypeOperator': return 'op<' + typeNodeKey(node.typeAnnotation) + '>';
    case 'TSIndexedAccessType': return 'idx<' + typeNodeKey(node.objectType) + ',' + typeNodeKey(node.indexType) + '>';
    case 'TSTupleType': return 'tup<' + (node.elementTypes || []).map(x => typeNodeKey(x)).join(',') + '>';
    case 'TSParenthesizedType': return typeNodeKey(node.typeAnnotation);
    default: return node.type || '?';
  }
}
function instantiateNamed(d, args, fc, tps) {
  // d: {typeParams:[names], body: tsTypeNode, fc}
  if (!d.typeParams || !d.typeParams.length || !args.length) {
    if (d.resolved) return d.resolved;
    if (d._resolving) return ANY;
    d._resolving = true;
    try {
      const r = resolveTypeNode(d.body, d.fc || fc, new Set(d.typeParams || []));
      if (!d.typeParams || !d.typeParams.length) d.resolved = r;
      return r;
    } finally { d._resolving = false; }
  }
  // Generic-with-args path: guard against recursive alias instantiation
  // (e.g. type Node<T> = { value: T; next?: Node<T> }). Without this, the
  // substituted body re-resolves the same alias with the same args forever
  // (RangeError: Maximum call stack size exceeded). Mirrors the non-generic
  // path's _resolving guard, keyed by the structural arg key so distinct
  // instantiations of the same alias are not conflated. The recursive
  // occurrence is LOUDLY REJECTED (UNSUPPORTED_RECURSIVE_TYPE): expanding a
  // recursive alias fully never terminates, and returning ANY for it produced
  // a broken .sa (dead register + wrong opt tag) — a silent wrong translation.
  // The translator does not (yet) support recursive generic aliases/interfaces;
  // saying so loudly is the correct behaviour until it does.
  const argKey = args.map(a => typeNodeKey(a)).join(',');
  d._resolvingArgs = d._resolvingArgs || new Set();
  if (d._resolvingArgs.has(argKey)) throw unsupported('RECURSIVE_TYPE', 'recursive generic ' + (d.isIface ? 'interface' : 'type alias') + ' ' + (d.name || '?') + '<' + argKey + '>');
  d._resolvingArgs.add(argKey);
  try {
    const amap = {};
    d.typeParams.forEach((tp, i) => { if (args[i]) amap[tp] = args[i]; });
    if (Object.keys(amap).length) {
      const bodyNode = d.isIface ? { type: 'TSTypeLiteral', members: d.members || [] } : d.body;
      return resolveTypeNode(substTypeNode(bodyNode, amap), d.fc || fc, new Set());
    }
    const map = {};
    d.typeParams.forEach((tp, i) => { if (args[i]) map[tp] = resolveTypeNode(args[i], fc, tps); });
    const r = resolveTypeNode(d.body, d.fc || fc, new Set(d.typeParams));
    return substType(r, map);
  } finally {
    d._resolvingArgs.delete(argKey);
  }
}

// ---------------- declaration collection ----------------
export function collectFileDecls(fc) {
  const prog = fc.program;
  const visit = (stmts, nsPrefix, nsInfo) => {
    for (const st of stmts) {
      switch (st.type) {
        case 'FunctionDeclaration': case 'TSDeclareFunction':
          if (st.id) {
            const name = nsPrefix ? nsPrefix + '_' + st.id.name : st.id.name;
            registerFunction(fc, name, st, nsInfo);
          }
          break;
        case 'ClassDeclaration':
          if (st.id) registerClass(fc, st.id.name, st);
          break;
        case 'TSEnumDeclaration':
          if (st.id) registerEnum(fc, st.id.name, st);
          break;
        case 'TSInterfaceDeclaration':
          if (st.id) {
            const tps = (st.typeParameters && st.typeParameters.params || []).map(p => p.name.name || p.name);
            let body = { type: 'TSTypeLiteral', members: [] };
            // merge: extends + own members are handled at resolve time via a synthetic literal
            const members = [...(st.body ? st.body.body : [])];
            const ext = (st.extends || []).map(e => e.expression && e.expression.name).filter(Boolean);
            const prev = fc.ifaces.get(st.id.name);
            if (prev && prev.isIface) { prev.members.push(...members); prev.ext.push(...ext); }
            else fc.ifaces.set(st.id.name, { name: st.id.name, typeParams: tps, body, members, ext, fc, isIface: true });
          }
          break;
        case 'TSTypeAliasDeclaration':
          if (st.id) {
            const tps = (st.typeParameters && st.typeParameters.params || []).map(p => p.name.name || p.name);
            fc.aliases.set(st.id.name, { name: st.id.name, typeParams: tps, body: st.typeAnnotation, fc });
          }
          break;
        case 'TSModuleDeclaration':
          if (st.body && st.body.type === 'TSModuleBlock' && st.id && st.id.type === 'Identifier') {
            const qn = nsPrefix ? nsPrefix + '_' + st.id.name : st.id.name;
            visit(st.body.body, qn, { ns: qn });
          }
          break;
        case 'ExportNamedDeclaration':
          if (st.declaration) visit([st.declaration], nsPrefix, nsInfo);
          break;
        case 'VariableDeclaration':
          for (const d of st.declarations) {
            if (d.id.type === 'Identifier' && d.init && d.init.type === 'CallExpression' && isId(d.init.callee, 'Symbol')) {
              if (!fc.symbols.has(d.id.name)) fc.symbols.set(d.id.name, G.symDecls++);
            }
            // (export-const-bridge) module-level `const f = (...) => ...` or
            // `const f = function (...) {...}`: register as a function so the
            // name binds across modules exactly like `export function`
            // (findFunction already follows fc.imports). `let`/`var` are
            // excluded: they can be reassigned, so the function identity is
            // not fixed and the value must stay a runtime closure. Async /
            // generator inits are rejected by rejectScan before emission.
            if (st.kind === 'const' && d.id.type === 'Identifier' && d.init &&
                (d.init.type === 'ArrowFunctionExpression' || d.init.type === 'FunctionExpression')) {
              const cname = nsPrefix ? nsPrefix + '_' + d.id.name : d.id.name;
              registerFunction(fc, cname, d.init, nsInfo);
            }
          }
          break;
      }
    }
  };
  visit(prog.body, '', null);
  // interfaces with extends: fold into resolved obj lazily via body members + ext names
  for (const [name, d] of fc.ifaces) {
    if (d.isIface) {
      Object.defineProperty(d, 'resolved', {
        configurable: true, enumerable: false,
        get() {
          const holder = objT([]);
          Object.defineProperty(d, 'resolved', { value: holder, configurable: true });
          const parts = [];
          for (const e of d.ext || []) {
            const ed = fc.ifaces.get(e);
            if (ed) parts.push(resolveTypeNode({ type: 'TSTypeLiteral', members: ed.members || [] }, fc, new Set(ed.typeParams || [])));
          }
          parts.push(objFromTypeLiteral({ members: d.members }, fc, new Set(d.typeParams || [])));
          const objs = parts.filter(p => p.k === 'obj');
          const r = objs.length ? mergeObjTypes(objs) : ANY;
          if (r.k === 'obj') { holder.fields = r.fields; holder.lits = r.lits; return holder; }
          Object.defineProperty(d, 'resolved', { value: r, configurable: true });
          return r;
        }
      });
    }
  }
}
function registerFunction(fc, name, node, nsInfo) {
  const tps = new Set(((node.typeParameters && node.typeParameters.params) || []).map(p => p.name.name || p.name));
  const sig = {
    params: (node.params || []).map(p => paramFromNode(p, fc, tps)).filter(Boolean),
    retTy: node.returnType ? resolveTypeNode(node.returnType.typeAnnotation, fc, tps) : null,
    node,
  };
  let fd = fc.functions.get(name);
  if (!fd) { fd = { name, sigs: [], impl: null, fc, nsInfo, typeParams: [...tps] }; fc.functions.set(name, fd); }
  fd.sigs.push(sig);
  if (node.body) fd.impl = { node, sig };
}
function registerEnum(fc, name, node) {
  let val = 0; const members = [];
  for (const m of (node.body ? node.body.members : node.members) || []) {
    const mname = m.id.name || m.id.value;
    if (m.initializer) {
      if (m.initializer.type === 'Literal' && typeof m.initializer.value === 'number') val = m.initializer.value;
      else if (m.initializer.type === 'UnaryExpression' && m.initializer.operator === '-' && m.initializer.argument.type === 'Literal') val = -m.initializer.argument.value;
      else if (m.initializer.type === 'BinaryExpression') val = evalConstNum(m.initializer, members);
      else throw unsupported('ENUM_VALUE', 'non-numeric enum initializer in ' + name);
    }
    members.push({ name: mname, value: val }); val = val + 1;
  }
  fc.enums.set(name, { name, members, fc });
  G.enums.set(fc.prefix + ':' + name, fc.enums.get(name));
}
function evalConstNum(e, members) {
  if (e.type === 'Literal') return e.value;
  if (e.type === 'UnaryExpression') return -evalConstNum(e.argument, members);
  if (e.type === 'BinaryExpression') {
    const l = evalConstNum(e.left, members), r = evalConstNum(e.right, members);
    switch (e.operator) { case '+': return l + r; case '-': return l - r; case '*': return l * r; case '/': return l / r; case '|': return l | r; case '&': return l & r; case '<<': return l << r; case '>>': return l >> r; }
  }
  if (e.type === 'Identifier') { const m = members.find(x => x.name === e.name); if (m) return m.value; }
  throw unsupported('ENUM_VALUE', 'enum const expr');
}
function registerClass(fc, name, node) {
  const ci = {
    name, fc, node,
    superName: node.superClass && node.superClass.type === 'Identifier' ? node.superClass.name : null,
    typeParams: ((node.typeParameters && node.typeParameters.params) || []).map(p => p.name.name || p.name),
    ownFields: [], methods: new Map(), statics: { fields: [], methods: new Map() },
    ctor: null, abstract: !!node.abstract,
  };
  for (const m of node.body.body) {
    if (m.type === 'PropertyDefinition') {
      const key = m.key.type === 'PrivateIdentifier' ? '#' + m.key.name : (m.key.name || m.key.value);
      const tps = new Set(ci.typeParams);
      let fty = m.typeAnnotation ? resolveTypeNode(m.typeAnnotation.typeAnnotation, fc, tps) : ANY;
      let fopt = !!m.optional;
      if (fty.k === 'opt') { fty = fty.inner; fopt = true; }
      const f = {
        name: key, ty: fty, opt: fopt,
        init: m.value || null, declare: !!m.declare, paramProp: false,
      };
      if (m.static) ci.statics.fields.push(f); else ci.ownFields.push(f);
    } else if (m.type === 'MethodDefinition' || m.type === 'TSDeclareMethod' || m.type === 'TSAbstractMethodDefinition') {
      const key = m.key.type === 'PrivateIdentifier' ? '#' + m.key.name : (m.key.name || m.key.value);
      const md = {
        name: key, kind: m.kind, node: m, abstract: m.type === 'TSDeclareMethod' || m.type === 'TSAbstractMethodDefinition' || !m.value || !m.value.body,
        decorators: (m.decorators || []).map(d => d.expression),
        owner: name,
      };
      if (m.kind === 'constructor') { if (!m.static) ci.ctor = md; }
      else if (m.static) ci.statics.methods.set(key + ':' + m.kind, md);
      else ci.methods.set(key + ':' + m.kind, md);
    } else if (m.type === 'StaticBlock') {
      (ci.staticBlocks = ci.staticBlocks || []).push(m);
    }
  }
  // constructor param properties become fields
  if (ci.ctor && ci.ctor.node.value) {
    for (const p of ci.ctor.node.value.params || []) {
      if (p.type === 'TSParameterProperty') {
        const inner = p.parameter;
        ci.ownFields.push({
          name: inner.name, ty: inner.typeAnnotation ? resolveTypeNode(inner.typeAnnotation.typeAnnotation, fc, new Set(ci.typeParams)) : ANY,
          init: null, paramProp: true, paramName: inner.name,
        });
      }
    }
  }
  fc.classes.set(name, ci);
  G.classes.set(name, ci);
}
// full field list (base first) + vtable layout for a class
export function classLayout(ci) {
  if (ci._layout) return ci._layout;
  const chain = [];
  let cur = ci;
  while (cur) { chain.unshift(cur); cur = cur.superName ? (cur.fc.classes.get(cur.superName) || G.classes.get(cur.superName)) : null; }
  const fields = [];
  for (const c of chain) for (const f of c.ownFields) if (!fields.some(g => g.name === f.name)) fields.push(f);
  // vtable: all non-static methods/get/set across chain, base first; overrides reuse slot
  const vt = []; const vtIndex = new Map();
  for (const c of chain) for (const [k, md] of c.methods) {
    if (vtIndex.has(k)) { vt[vtIndex.get(k)] = { key: k, md }; }
    else { vtIndex.set(k, vt.length); vt.push({ key: k, md }); }
  }
  ci._layout = { chain, fields, vt, vtIndex };
  return ci._layout;
}

// ---------------- SA emitter ----------------
// Discipline (verified empirically against the sci referee):
//  - operators and calls do NOT consume register operands;
//  - every register must be dropped exactly once (!r) on each path after
//    its last use, or moved out via `return`;
//  - stack_alloc slot registers are exempt;
//  - a register used by `br` is dropped at the start of each successor.
export class Fn {
  constructor(name, saParams, saRet) {
    this.name = name; this.saParams = saParams; this.saRet = saRet;
    this.blocks = []; this.cur = null; this.regN = 0; this.blkN = 0;
    this.entryDrops = new Map(); this.terminated = false;
  }
  fresh(pfx) { return (pfx || 'r') + (this.regN++); }
  block(name) {
    const b = { name: name || ('L' + (this.blkN++)), lines: [] };
    this.blocks.push(b); this.cur = b; this.terminated = false;
    const drops = this.entryDrops.get(b.name);
    if (drops) for (const r of drops) this.ins('!' + r);
    return b;
  }
  ins(s) {
    // heap roots: a register produced by a raw `alloc` is a malloc root in the
    // SA backend — dropping it frees the block while aliases may still point at
    // it (tcache clobbers the first 16 bytes). Route every codegen allocation
    // through @__ts_alloc so user-code registers are call results, whose drops
    // are pure register releases.
    const m = /^(\S+) = alloc (.+)$/.exec(s);
    if (m) s = m[1] + ' = call @__ts_alloc(' + m[2] + ')';
    this.cur.lines.push('    ' + s);
  }
  dropAt(blockName, reg) {
    if (!this.entryDrops.has(blockName)) this.entryDrops.set(blockName, []);
    this.entryDrops.get(blockName).push(reg);
  }
  jmp(l) { this.ins('jmp ' + l); this.terminated = true; }
  br(cond, l1, l2) { this.dropAt(l1, cond); this.dropAt(l2, cond); this.ins('br ' + cond + ' -> ' + l1 + ', ' + l2); this.terminated = true; }
  ret(reg) { this.ins(reg ? 'return ' + reg : 'return'); this.terminated = true; }
  render() {
    // Prune blocks unreachable from the entry block. The SA referee
    // analyzes a dead block against its physical predecessor's exit state,
    // so a dead continuation block after a return-with-drops (e.g. a try
    // whose try and catch both return) reads as UseAfterMove on params.
    const byName = new Map(this.blocks.map(b => [b.name, b]));
    const reach = new Set();
    const queue = this.blocks.length ? [this.blocks[0].name] : [];
    while (queue.length) {
      const n = queue.pop();
      if (reach.has(n) || !byName.has(n)) continue;
      reach.add(n);
      for (const l of byName.get(n).lines) {
        const t = l.trim();
        if (t.startsWith('jmp ')) queue.push(t.split(/\s+/)[1]);
        else if (t.startsWith('br ')) {
          const m = /->\s*([\w]+),\s*([\w]+)/.exec(t);
          if (m) { queue.push(m[1]); queue.push(m[2]); }
        }
      }
    }
    let out = '@' + this.name + '(' + this.saParams.join(', ') + ') -> ' + this.saRet + ':\n';
    for (const b of this.blocks) {
      if (!reach.has(b.name)) continue;
      out += b.name + ':\n';
      for (const l of b.lines) out += l + '\n';
    }
    return out;
  }
}
export function typeNameOf(t) {
  switch (t.k) {
    case 'num': case 'enum': return 'number';
    case 'str': return 'string';
    case 'bool': return 'boolean';
    case 'undef': return 'undefined';
    case 'null': return 'object';
    case 'fn': return 'function';
    case 'sym': return 'symbol';
    case 'lit': return typeof t.value;
    default: return 'object';
  }
}
export function saTy(t) {
  if (!t) return 'void';
  switch (t.k) {
    case 'num': case 'enum': return 'f64';
    case 'date': return 'f64'; // dates are f64 ms everywhere (e.g. @__ts_date_iso(ms: f64))
    case 'lit': return saTy(t.base);
    case 'bool': return 'i64';
    case 'void': return 'void';
    default: return 'ptr';
  }
}
export function saTyVal(t) { return t && t.k === 'opt' ? saTy(t.inner) : saTy(t); }
// undefined sentinel bits for numeric slots (quiet NaN, payload 1)
export const UNDEF_NUM_BITS = '9221120237041090561';

// ---------------- runtime prelude (emitted SA) ----------------
export const PRELUDE = `
@import "sa_std/io/print.sai"
@import "sa_std/io/io.sai"
@import "sa_std/fmt.sai"
@import "sa_std/math.sai"

@const TSC_NAN_S = utf8:"NaN"
@const TSC_INF_S = utf8:"Infinity"
@const TSC_NINF_S = utf8:"-Infinity"
@const TSC_TRUE_S = utf8:"true"
@const TSC_FALSE_S = utf8:"false"
@const TSC_NULL_S = utf8:"null"
@const TSC_UNDEF_S = utf8:"undefined"
@const TSC_EMPTY_S = utf8:""
@const TSC_ZERO_S = utf8:"0"
@const TSC_SP_S = utf8:" "
@const TSC_DASH_S = utf8:"-"
@const TSC_T_S = utf8:"T"
@const TSC_COLON_S = utf8:":"
@const TSC_DOT_S = utf8:"."
@const TSC_Z_S = utf8:"Z"
@const TSC_DIGITS_S = utf8:"0123456789abcdefghijklmnopqrstuvwxyz"
@const TSC_INT64MIN_S = utf8:"-9223372036854775808"

@__ts_alloc(n: i64) -> ptr:
L_ENTRY:
    a = alloc n
    !n
    return a

@__ts_memcpy(dst: ptr, src: ptr, n: u64) -> void:
L_ENTRY:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_B, L_E
L_B:
    !more
    d = ptr_add dst, i
    s = ptr_add src, i
    b = load s+0 as u8
    store d+0, b as u8
    !d
    !s
    !b
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !more
    !i
    !dst
    !src
    !n
    return

@__ts_memzero(dst: ptr, n: u64) -> void:
L_ENTRY:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_B, L_E
L_B:
    !more
    d = ptr_add dst, i
    store d+0, 0 as u8
    !d
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !more
    !i
    !dst
    !n
    return

@__ts_str_const(cptr: ptr, len: u64) -> ptr:
L_ENTRY:
    tot = add len, 8
    s = alloc tot
    !tot
    store s+0, len as u64
    body = ptr_add s, 8
    call @__ts_memcpy(body, cptr, len)
    !body
    !cptr
    !len
    return s

@__ts_str_bytes(s: ptr) -> ptr:
L_ENTRY:
    body = ptr_add s, 8
    !s
    return body

@__ts_str_len(s: ptr) -> u64:
L_ENTRY:
    n = load s+0 as u64
    !s
    return n

@__ts_str_concat(a: ptr, b: ptr) -> ptr:
L_ENTRY:
    la = load a+0 as u64
    lb = load b+0 as u64
    tot = add la, lb
    allocsz = add tot, 8
    s = alloc allocsz
    !allocsz
    store s+0, tot as u64
    !tot
    ba = ptr_add a, 8
    bs = ptr_add s, 8
    call @__ts_memcpy(bs, ba, la)
    !ba
    !bs
    bend = ptr_add s, 8
    bend2 = ptr_add bend, la
    !bend
    bb = ptr_add b, 8
    call @__ts_memcpy(bend2, bb, lb)
    !bend2
    !bb
    !la
    !lb
    !a
    !b
    return s

@__ts_str_empty() -> ptr:
L_ENTRY:
    s = alloc 8
    store s+0, 0 as u64
    return s

@__ts_str_lower(s: ptr) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    nb = add n, 8
    out = alloc nb
    !nb
    store out+0, n as u64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    done = uge i, n
    br done -> L_E, L_B
L_B:
    !done
    src = ptr_add s, 8
    src2 = ptr_add src, i
    !src
    b = load src2+0 as u8
    !src2
    lo = uge b, 65
    br lo -> L_T1, L_W
L_T1:
    !lo
    hi = ule b, 90
    br hi -> L_UP, L_W2
L_UP:
    !hi
    b2 = add b, 32
    !b
    jmp L_ST
L_W:
    !lo
    b2 = add b, 0
    !b
    jmp L_ST
L_W2:
    !hi
    b2 = add b, 0
    !b
    jmp L_ST
L_ST:
    dst = ptr_add out, 8
    dst2 = ptr_add dst, i
    !dst
    store dst2+0, b2 as u8
    !dst2
    !b2
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !done
    !i
    !n
    !s
    return out

@__ts_str_indexof_from(s: ptr, sub: ptr, from: i64) -> i64:
L_ENTRY:
    ls = load s+0 as u64
    lsub = load sub+0 as u64
    neg = slt from, 0
    br neg -> L_Z, L_K
L_Z:
    !neg
    !from
    st = 0
    jmp L_IN
L_K:
    !neg
    st = zext from as u64
    !from
    jmp L_IN
L_IN:
    i_slot = stack_alloc 8
    store i_slot+0, st as u64
    !st
    res_slot = stack_alloc 8
    store res_slot+0, -1 as i64
    empty = eq lsub, 0
    br empty -> L_EM, L_C0
L_C0:
    !empty
    jmp L_C
L_EM:
    !empty
    i0 = load i_slot+0 as u64
    big = ugt i0, ls
    br big -> L_EMB, L_EMK
L_EMB:
    !big
    r0 = sext ls as i64
    store res_slot+0, r0 as i64
    !r0
    !i0
    jmp L_DONE2
L_EMK:
    !big
    r0b = sext i0 as i64
    store res_slot+0, r0b as i64
    !r0b
    !i0
    jmp L_DONE2
L_C:
    i = load i_slot+0 as u64
    lim = add i, lsub
    ok = ule lim, ls
    !lim
    br ok -> L_TRY, L_DONE0
L_TRY:
    !ok
    off = ptr_add s, 8
    win = ptr_add off, i
    !off
    eqr = call @__ts_mem_eq(win, sub, lsub)
    !win
    br eqr -> L_FOUND, L_NEXT
L_FOUND:
    !eqr
    is = sext i as i64
    store res_slot+0, is as i64
    !is
    jmp L_DONE
L_NEXT:
    !eqr
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_DONE0:
    !ok
    jmp L_DONE
L_DONE:
    !i
    r = load res_slot+0 as i64
    !ls
    !lsub
    !s
    !sub
    return r
L_DONE2:
    r9 = load res_slot+0 as i64
    !ls
    !lsub
    !s
    !sub
    return r9

@__ts_str_lastindexof(s: ptr, sub: ptr) -> i64:
L_ENTRY:
    ls = load s+0 as u64
    lsub = load sub+0 as u64
    i_slot = stack_alloc 8
    st = sub ls, lsub
    store i_slot+0, st as u64
    !st
    res_slot = stack_alloc 8
    store res_slot+0, -1 as i64
    empty = eq lsub, 0
    br empty -> L_EM, L_C0
L_C0:
    !empty
    jmp L_C
L_EM:
    !empty
    r0 = sext ls as i64
    store res_slot+0, r0 as i64
    !r0
    jmp L_DONE2
L_C:
    i = load i_slot+0 as u64
    is = sext i as i64
    neg = slt is, 0
    !is
    br neg -> L_DONE0, L_TRY
L_TRY:
    !neg
    off = ptr_add s, 8
    win = ptr_add off, i
    !off
    eqr = call @__ts_mem_eq(win, sub, lsub)
    !win
    br eqr -> L_FOUND, L_NEXT
L_FOUND:
    !eqr
    is2 = sext i as i64
    store res_slot+0, is2 as i64
    !is2
    jmp L_DONE
L_NEXT:
    !eqr
    nx = sub i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_DONE0:
    !neg
    jmp L_DONE
L_DONE:
    !i
    r = load res_slot+0 as i64
    !ls
    !lsub
    !s
    !sub
    return r
L_DONE2:
    r2 = load res_slot+0 as i64
    !ls
    !lsub
    !s
    !sub
    return r2

@__ts_str_trim(s: ptr) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    lo_slot = stack_alloc 8
    store lo_slot+0, 0 as u64
    jmp L_C1
L_C1:
    lo = load lo_slot+0 as u64
    ge = uge lo, n
    br ge -> L_D1, L_B1
L_B1:
    !ge
    p = ptr_add s, 8
    p2 = ptr_add p, lo
    !p
    b = load p2+0 as u8
    !p2
    ws = ule b, 32
    !b
    br ws -> L_I1, L_D1B
L_I1:
    !ws
    nx = add lo, 1
    store lo_slot+0, nx as u64
    !nx
    !lo
    jmp L_C1
L_D1B:
    !ws
    jmp L_D1X
L_D1:
    !ge
    jmp L_D1X
L_D1X:
    !lo
    hi_slot = stack_alloc 8
    st0 = add n, 0
    store hi_slot+0, st0 as u64
    !st0
    jmp L_C2
L_C2:
    hi = load hi_slot+0 as u64
    lo2 = load lo_slot+0 as u64
    le = ule hi, lo2
    !lo2
    br le -> L_D2, L_B2
L_B2:
    !le
    hm = sub hi, 1
    p3 = ptr_add s, 8
    p4 = ptr_add p3, hm
    !p3
    !hm
    b2 = load p4+0 as u8
    !p4
    ws2 = ule b2, 32
    !b2
    br ws2 -> L_I2, L_D2B
L_I2:
    !ws2
    nx2 = sub hi, 1
    store hi_slot+0, nx2 as u64
    !nx2
    !hi
    jmp L_C2
L_D2B:
    !ws2
    jmp L_D2X
L_D2:
    !le
    jmp L_D2X
L_D2X:
    !hi
    lo3 = load lo_slot+0 as u64
    hi3 = load hi_slot+0 as u64
    lo4 = sext lo3 as i64
    !lo3
    hi4 = sext hi3 as i64
    !hi3
    r = call @__ts_str_slice(s, lo4, hi4)
    !lo4
    !hi4
    !n
    !s
    return r

@__ts_str_repeat(s: ptr, n: i64) -> ptr:
L_ENTRY:
    acc_slot = stack_alloc 8
    e = call @__ts_str_empty()
    store acc_slot+0, e as ptr
    !e
    i_slot = stack_alloc 8
    store i_slot+0, 0 as i64
    jmp L_C
L_C:
    i = load i_slot+0 as i64
    done = sge i, n
    br done -> L_E, L_B
L_B:
    !done
    acc = load acc_slot+0 as ptr
    na = call @__ts_str_concat(acc, s)
    !acc
    store acc_slot+0, na as ptr
    !na
    nx = add i, 1
    store i_slot+0, nx as i64
    !nx
    !i
    jmp L_C
L_E:
    !done
    !i
    out = load acc_slot+0 as ptr
    !n
    !s
    return out

@__ts_str_codeat(s: ptr, i: i64) -> i64:
L_ENTRY:
    n = load s+0 as u64
    neg = slt i, 0
    br neg -> L_O, L_G
L_G:
    !neg
    iu = zext i as u64
    oob = uge iu, n
    !iu
    br oob -> L_O2, L_B
L_B:
    !oob
    p = ptr_add s, 8
    iu2 = zext i as u64
    !i
    p2 = ptr_add p, iu2
    !p
    !iu2
    b = load p2+0 as u8
    !p2
    r = zext b as i64
    !b
    !n
    !s
    return r
L_O:
    !neg
    !i
    !n
    !s
    return -1
L_O2:
    !oob
    !i
    !n
    !s
    return -1

@__ts_str_substring(s: ptr, a: i64, b: i64) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    a_slot = stack_alloc 8
    store a_slot+0, a as i64
    !a
    b_slot = stack_alloc 8
    store b_slot+0, b as i64
    !b
    av = load a_slot+0 as i64
    neg1 = slt av, 0
    br neg1 -> L_Z1, L_K1
L_Z1:
    !neg1
    store a_slot+0, 0 as i64
    !av
    jmp L_K1X
L_K1:
    !neg1
    au = zext av as u64
    big1 = ugt au, n
    !au
    br big1 -> L_M1, L_K1X2
L_M1:
    !big1
    mx = sext n as i64
    store a_slot+0, mx as i64
    !mx
    !av
    jmp L_K2
L_K1X:
    jmp L_K2
L_K1X2:
    !big1
    !av
    jmp L_K2
L_K2:
    bv = load b_slot+0 as i64
    neg2 = slt bv, 0
    br neg2 -> L_Z2, L_K3
L_Z2:
    !neg2
    store b_slot+0, 0 as i64
    !bv
    jmp L_K3X
L_K3:
    !neg2
    bu = zext bv as u64
    big2 = ugt bu, n
    !bu
    br big2 -> L_M2, L_K3X2
L_M2:
    !big2
    mx2 = sext n as i64
    store b_slot+0, mx2 as i64
    !mx2
    !bv
    jmp L_K4
L_K3X:
    jmp L_K4
L_K3X2:
    !big2
    !bv
    jmp L_K4
L_K4:
    fa = load a_slot+0 as i64
    fb = load b_slot+0 as i64
    swap = sgt fa, fb
    br swap -> L_SW, L_GO
L_SW:
    !swap
    store a_slot+0, fb as i64
    store b_slot+0, fa as i64
    !fa
    !fb
    jmp L_GO2
L_GO:
    !swap
    !fa
    !fb
    jmp L_GO2
L_GO2:
    fa2 = load a_slot+0 as i64
    fb2 = load b_slot+0 as i64
    r = call @__ts_str_slice(s, fa2, fb2)
    !fa2
    !fb2
    !n
    !s
    return r

@__ts_str_eq(a: ptr, b: ptr) -> i64:
L_ENTRY:
    la = load a+0 as u64
    lb = load b+0 as u64
    same = eq la, lb
    br same -> L_CMP, L_NE
L_CMP:
    !same
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    res_slot = stack_alloc 8
    store res_slot+0, 1 as i64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, la
    br more -> L_B, L_DONEM
L_B:
    !more
    pa = ptr_add a, 8
    pai = ptr_add pa, i
    !pa
    ca = load pai+0 as u8
    !pai
    pb = ptr_add b, 8
    pbi = ptr_add pb, i
    !pb
    cb = load pbi+0 as u8
    !pbi
    ne = ne ca, cb
    !ca
    !cb
    br ne -> L_SETNE, L_NEXT
L_SETNE:
    !ne
    store res_slot+0, 0 as i64
    jmp L_DONE
L_NEXT:
    !ne
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_DONEM:
    !more
    jmp L_DONE
L_DONE:
    !i
    r = load res_slot+0 as i64
    !la
    !lb
    !a
    !b
    return r
L_NE:
    !same
    !la
    !lb
    !a
    !b
    return 0

@__ts_fmtbuf_str(h: u64) -> ptr:
L_ENTRY:
    p = call @sa_fmt_buffer_data(h)
    n = call @sa_fmt_buffer_len(h)
    s = call @__ts_str_const(p, n)
    !p
    !n
    fr = call @sa_fmt_buffer_free(^h)
    !fr
    return s

@__ts_num_str(v: f64) -> ptr:
L_ENTRY:
    bits = bitcast v as u64
    exp = lshr bits, 52
    expm = and exp, 2047
    !exp
    isexp = eq expm, 2047
    !expm
    br isexp -> L_SPECIAL, L_FIN
L_SPECIAL:
    !isexp
    mant = and bits, 4503599627370495
    isnan = ne mant, 0
    !mant
    br isnan -> L_NAN, L_INF
L_NAN:
    !isnan
    !bits
    !v
    s1 = call @__ts_str_const(&TSC_NAN_S, 3)
    return s1
L_INF:
    !isnan
    sign = lshr bits, 63
    !bits
    isneg = eq sign, 1
    !sign
    br isneg -> L_NINF, L_PINF
L_NINF:
    !isneg
    !v
    s2 = call @__ts_str_const(&TSC_NINF_S, 9)
    return s2
L_PINF:
    !isneg
    !v
    s3 = call @__ts_str_const(&TSC_INF_S, 8)
    return s3
L_FIN:
    !isexp
    !bits
    iszero = fcmp_eq v, 0.0
    br iszero -> L_ZERO, L_NZ
L_ZERO:
    !iszero
    !v
    s4 = call @__ts_str_const(&TSC_ZERO_S, 1)
    return s4
L_NZ:
    !iszero
    big = fcmp_ge v, 9007199254740992.0
    br big -> L_FRAC_BIG, L_NZ2
L_NZ2:
    !big
    small = fcmp_ge v, -9007199254740992.0
    br small -> L_NZ3, L_FRAC_SM
L_NZ3:
    !small
    iv = fptosi v as i64
    fv = sitofp iv as f64
    isint = fcmp_eq fv, v
    !fv
    br isint -> L_INT3, L_FRAC_NZ
L_INT3:
    !isint
    !v
    s5 = call @__ts_i64_str(iv)
    !iv
    return s5
L_FRAC_NZ:
    !isint
    !iv
    jmp L_FRAC
L_FRAC_BIG:
    !big
    jmp L_FRAC
L_FRAC_SM:
    !small
    jmp L_FRAC
L_FRAC:
    p_slot = stack_alloc 8
    store p_slot+0, 1 as u64
    res_slot = stack_alloc 8
    store res_slot+0, 0 as ptr
    jmp L_PC
L_PC:
    p = load p_slot+0 as u64
    more = ule p, 17
    br more -> L_PB, L_PDONE_M
L_PB:
    !more
    pu = trunc p as u32
    h2 = call @sa_fmt_f64(v, pu)
    !pu
    dp = call @sa_fmt_buffer_data(h2)
    dn = call @sa_fmt_buffer_len(h2)
    back = call @__ts_parse_fixed(dp, dn)
    !dp
    !dn
    eqv = fcmp_eq back, v
    !back
    br eqv -> L_PFOUND, L_PNEXT
L_PFOUND:
    !eqv
    s6 = call @__ts_fmtbuf_str(h2)
    !h2
    store res_slot+0, s6 as ptr
    !s6
    jmp L_PDONE
L_PNEXT:
    !eqv
    fr2 = call @sa_fmt_buffer_free(^h2)
    !fr2
    nx = add p, 1
    store p_slot+0, nx as u64
    !nx
    !p
    jmp L_PC
L_PDONE_M:
    !more
    jmp L_PDONE
L_PDONE:
    !p
    r = load res_slot+0 as ptr
    has = ne r, 0
    br has -> L_HAS, L_FB
L_HAS:
    !has
    !v
    return r
L_FB:
    !has
    !r
    h3 = call @sa_fmt_f64(v, 17)
    !v
    s7 = call @__ts_fmtbuf_str(h3)
    !h3
    return s7

@__ts_parse_fixed(d: ptr, n: u64) -> f64:
L_ENTRY:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    ip_slot = stack_alloc 8
    store ip_slot+0, 0 as u64
    fr_slot = stack_alloc 8
    store fr_slot+0, 0 as u64
    fc_slot = stack_alloc 8
    store fc_slot+0, 0 as u64
    neg_slot = stack_alloc 8
    store neg_slot+0, 0 as i64
    dot_slot = stack_alloc 8
    store dot_slot+0, 0 as i64
    c0 = load d+0 as u8
    isneg = eq c0, 45
    !c0
    br isneg -> L_NEG, L_LOOPD
L_NEG:
    !isneg
    store neg_slot+0, 1 as i64
    store i_slot+0, 1 as u64
    jmp L_LOOP
L_LOOPD:
    !isneg
    jmp L_LOOP
L_LOOP:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_CH, L_DONE
L_CH:
    !more
    pi = ptr_add d, i
    c = load pi+0 as u8
    !pi
    isdot = eq c, 46
    br isdot -> L_DOT, L_DIG
L_DOT:
    !isdot
    !c
    store dot_slot+0, 1 as i64
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_LOOP
L_DIG:
    !isdot
    dig = sub c, 48
    !c
    du = zext dig as u64
    !dig
    seen = load dot_slot+0 as i64
    isfr = ne seen, 0
    !seen
    br isfr -> L_FR, L_IP
L_IP:
    !isfr
    ipv = load ip_slot+0 as u64
    t = mul ipv, 10
    !ipv
    nv = add t, du
    !t
    store ip_slot+0, nv as u64
    !nv
    !du
    nx2 = add i, 1
    store i_slot+0, nx2 as u64
    !nx2
    !i
    jmp L_LOOP
L_FR:
    !isfr
    frv = load fr_slot+0 as u64
    t2 = mul frv, 10
    !frv
    nv2 = add t2, du
    !t2
    store fr_slot+0, nv2 as u64
    !nv2
    !du
    fcv = load fc_slot+0 as u64
    nf = add fcv, 1
    !fcv
    store fc_slot+0, nf as u64
    !nf
    nx3 = add i, 1
    store i_slot+0, nx3 as u64
    !nx3
    !i
    jmp L_LOOP
L_DONE:
    !more
    !i
    ipv2 = load ip_slot+0 as u64
    res = sitofp ipv2 as f64
    !ipv2
    frv2 = load fr_slot+0 as u64
    fcv2 = load fc_slot+0 as u64
    pw = call @__ts_pow10(fcv2)
    !fcv2
    frf = sitofp frv2 as f64
    !frv2
    part = fdiv frf, pw
    !frf
    !pw
    res2 = fadd res, part
    !res
    !part
    ng = load neg_slot+0 as i64
    isneg2 = ne ng, 0
    !ng
    br isneg2 -> L_NEGATE, L_RET
L_NEGATE:
    !isneg2
    out = fsub 0.0, res2
    !res2
    !d
    !n
    return out
L_RET:
    !isneg2
    !d
    !n
    return res2

@__ts_pow10(k: u64) -> f64:
L_ENTRY:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    r_slot = stack_alloc 8
    store r_slot+0, 1.0 as f64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, k
    br more -> L_B, L_E
L_B:
    !more
    rv = load r_slot+0 as f64
    nv = fmul rv, 10.0
    !rv
    store r_slot+0, nv as f64
    !nv
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !more
    !i
    r = load r_slot+0 as f64
    !k
    return r

@__ts_bool_str(b: i64) -> ptr:
L_ENTRY:
    t = ne b, 0
    br t -> L_T, L_F
L_T:
    !t
    !b
    s = call @__ts_str_const(&TSC_TRUE_S, 4)
    return s
L_F:
    !t
    !b
    s2 = call @__ts_str_const(&TSC_FALSE_S, 5)
    return s2

@__ts_to_fixed(v: f64, digits: u32) -> ptr:
L_ENTRY:
    h = call @sa_fmt_f64(v, digits)
    !v
    !digits
    s = call @__ts_fmtbuf_str(h)
    !h
    return s

@__ts_str_slice(s: ptr, a: i64, b: i64) -> ptr:
L_ENTRY:
    len = load s+0 as u64
    lens = sext len as i64
    !len
    na = call @__ts_slice_bound(a, lens, 0)
    !a
    nb = call @__ts_slice_bound(b, lens, 1)
    !b
    cnt = sub nb, na
    neg = slt cnt, 0
    br neg -> L_EMPTY, L_DO
L_EMPTY:
    !neg
    !cnt
    !na
    !nb
    !lens
    !s
    e = alloc 8
    store e+0, 0 as u64
    return e
L_DO:
    !neg
    cntu = trunc cnt as u64
    !cnt
    tot = add cntu, 8
    out = alloc tot
    !tot
    store out+0, cntu as u64
    src = ptr_add s, 8
    srco = ptr_add src, na
    !src
    dst = ptr_add out, 8
    call @__ts_memcpy(dst, srco, cntu)
    !dst
    !srco
    !cntu
    !na
    !nb
    !lens
    !s
    return out

@__ts_slice_bound(x: i64, len: i64, isEnd: i32) -> i64:
L_ENTRY:
    isneg = slt x, 0
    br isneg -> L_NEG, L_POS
L_NEG:
    !isneg
    v = add len, x
    small = slt v, 0
    br small -> L_ZERO, L_OK
L_ZERO:
    !small
    !v
    !x
    !len
    !isEnd
    return 0
L_OK:
    !small
    !x
    !len
    !isEnd
    return v
L_POS:
    !isneg
    big = sgt x, len
    br big -> L_CLAMP, L_OK2
L_CLAMP:
    !big
    !x
    !isEnd
    return len
L_OK2:
    !big
    !len
    !isEnd
    return x

@__ts_str_indexof(s: ptr, sub: ptr) -> i64:
L_ENTRY:
    ls = load s+0 as u64
    lsub = load sub+0 as u64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    res_slot = stack_alloc 8
    store res_slot+0, -1 as i64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    lim = add i, lsub
    ok = ule lim, ls
    !lim
    br ok -> L_TRY, L_DONE0
L_TRY:
    !ok
    off = ptr_add s, 8
    win = ptr_add off, i
    !off
    eqr = call @__ts_mem_eq(win, sub, lsub)
    !win
    br eqr -> L_FOUND, L_NEXT
L_FOUND:
    !eqr
    is = sext i as i64
    store res_slot+0, is as i64
    !is
    jmp L_DONE
L_NEXT:
    !eqr
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_DONE0:
    !ok
    jmp L_DONE
L_DONE:
    !i
    r = load res_slot+0 as i64
    !ls
    !lsub
    !s
    !sub
    return r

@__ts_mem_eq(a: ptr, b: ptr, n: u64) -> i64:
L_ENTRY:
    boff = ptr_add b, 8
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    res_slot = stack_alloc 8
    store res_slot+0, 1 as i64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_B, L_DONEM
L_B:
    !more
    pa = ptr_add a, i
    ca = load pa+0 as u8
    !pa
    pb = ptr_add boff, i
    cb = load pb+0 as u8
    !pb
    ne = ne ca, cb
    !ca
    !cb
    br ne -> L_NE, L_NEXT
L_NE:
    !ne
    store res_slot+0, 0 as i64
    jmp L_DONE
L_NEXT:
    !ne
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_DONEM:
    !more
    jmp L_DONE
L_DONE:
    !i
    r = load res_slot+0 as i64
    !boff
    !a
    !b
    !n
    return r

@__ts_str_upper(s: ptr) -> ptr:
L_ENTRY:
    len = load s+0 as u64
    tot = add len, 8
    out = alloc tot
    !tot
    store out+0, len as u64
    sb = ptr_add s, 8
    ob = ptr_add out, 8
    call @__ts_memcpy(ob, sb, len)
    !sb
    !ob
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, len
    br more -> L_B, L_E
L_B:
    !more
    po = ptr_add out, 8
    poi = ptr_add po, i
    !po
    c = load poi+0 as u8
    lo = uge c, 97
    br lo -> L_HI, L_NEXT
L_HI:
    !lo
    hi = ule c, 122
    br hi -> L_UP, L_NEXT2
L_UP:
    !hi
    nc = sub c, 32
    store poi+0, nc as u8
    !nc
    jmp L_NEXT3
L_NEXT2:
    !hi
    jmp L_NEXT3
L_NEXT:
    !lo
    jmp L_NEXT3
L_NEXT3:
    !c
    !poi
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !more
    !i
    !len
    !s
    return out

@__ts_floor(v: f64) -> f64:
L_ENTRY:
    big = fcmp_ge v, 9007199254740992.0
    br big -> L_ID, L_SM
L_ID:
    !big
    return v
L_SM:
    !big
    small = fcmp_le v, -9007199254740992.0
    br small -> L_ID2, L_DO
L_ID2:
    !small
    return v
L_DO:
    !small
    iv = fptosi v as i64
    fv = sitofp iv as f64
    !iv
    gt = fcmp_gt fv, v
    br gt -> L_SUB, L_OK
L_SUB:
    !gt
    out = fsub fv, 1.0
    !fv
    !v
    return out
L_OK:
    !gt
    !v
    return fv

@__ts_trunc(v: f64) -> f64:
L_ENTRY:
    big = fcmp_ge v, 9007199254740992.0
    br big -> L_ID, L_SM
L_ID:
    !big
    return v
L_SM:
    !big
    small = fcmp_le v, -9007199254740992.0
    br small -> L_ID2, L_DO
L_ID2:
    !small
    return v
L_DO:
    !small
    iv = fptosi v as i64
    fv = sitofp iv as f64
    !iv
    !v
    return fv

@__ts_mod(a: f64, b: f64) -> f64:
L_ENTRY:
    q = fdiv a, b
    t = call @__ts_trunc(q)
    !q
    m = fmul t, b
    !t
    r = fsub a, m
    !m
    !a
    !b
    return r

@__ts_arr_grow(a: ptr) -> ptr:
L_ENTRY:
    len = load a+0 as u64
    cap = load a+8 as u64
    nc_slot = stack_alloc 8
    dbl = mul cap, 2
    store nc_slot+0, dbl as u64
    !dbl
    isz = eq cap, 0
    br isz -> L_FOUR, L_ALLOC
L_FOUR:
    store nc_slot+0, 4 as u64
    jmp L_ALLOC
L_ALLOC:
    !isz
    nc2 = load nc_slot+0 as u64
    esz = mul nc2, 8
    tot = add esz, 16
    !esz
    na = alloc tot
    !tot
    used = mul len, 8
    tot2 = add used, 16
    !used
    call @__ts_memcpy(na, a, tot2)
    !tot2
    store na+0, len as u64
    store na+8, nc2 as u64
    !nc2
    !len
    !cap
    !a
    return na

@__ts_print_str(s: ptr) -> void:
L_ENTRY:
    n = load s+0 as u64
    body = ptr_add s, 8
    call @sa_print_bytes(&body, n)
    !body
    !n
    !s
    return

@__ts_print_num(v: f64) -> void:
L_ENTRY:
    s = call @__ts_num_str(v)
    !v
    call @__ts_print_str(s)
    !s
    return

@__ts_print_bool(b: i64) -> void:
L_ENTRY:
    t = ne b, 0
    br t -> L_T, L_F
L_T:
    !t
    !b
    call @sa_print_bytes(&TSC_TRUE_S, 4)
    return
L_F:
    !t
    !b
    call @sa_print_bytes(&TSC_FALSE_S, 5)
    return

@__ts_print_const(cptr: ptr, len: u64) -> void:
L_ENTRY:
    call @sa_print_bytes(&cptr, len)
    !cptr
    !len
    return

@__ts_str_cmp(a: ptr, b: ptr) -> i64:
L_ENTRY:
    la = load a+0 as u64
    lb = load b+0 as u64
    m_slot = stack_alloc 8
    alt = ult la, lb
    br alt -> L_MA, L_MB
L_MA:
    !alt
    store m_slot+0, la as u64
    jmp L_INIT
L_MB:
    !alt
    store m_slot+0, lb as u64
    jmp L_INIT
L_INIT:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    m = load m_slot+0 as u64
    more = ult i, m
    !m
    br more -> L_B, L_TAIL
L_B:
    !more
    pa = ptr_add a, 8
    pai = ptr_add pa, i
    !pa
    ba = load pai+0 as u8
    !pai
    pb = ptr_add b, 8
    pbi = ptr_add pb, i
    !pb
    bb = load pbi+0 as u8
    !pbi
    ne = ne ba, bb
    br ne -> L_DIFF, L_NX
L_DIFF:
    !ne
    lt = ult ba, bb
    !ba
    !bb
    !i
    !la
    !lb
    !a
    !b
    br lt -> L_NEG, L_POSV
L_NEG:
    !lt
    return -1
L_POSV:
    !lt
    return 1
L_NX:
    !ne
    !ba
    !bb
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_TAIL:
    !more
    !i
    eq = eq la, lb
    br eq -> L_ZERO, L_LEN
L_ZERO:
    !eq
    !la
    !lb
    !a
    !b
    return 0
L_LEN:
    !eq
    lt2 = ult la, lb
    !la
    !lb
    !a
    !b
    br lt2 -> L_NEG2, L_POS2
L_NEG2:
    !lt2
    return -1
L_POS2:
    !lt2
    return 1

@__ts_utf8_pack(s: ptr, pos: u64) -> i64:
L_ENTRY:
    n = load s+0 as u64
    oob = uge pos, n
    br oob -> L_OOB, L_B0
L_OOB:
    !oob
    !n
    !pos
    !s
    return -1
L_B0:
    !oob
    p = ptr_add s, 8
    pp = ptr_add p, pos
    !p
    b0u = load pp+0 as u8
    !pp
    b0 = zext b0u as i64
    !b0u
    lt80 = ult b0, 128
    br lt80 -> L_A, L_C2
L_A:
    !lt80
    pk = mul b0, 16
    !b0
    pk2 = add pk, 1
    !pk
    !pos
    !n
    !s
    return pk2
L_C2:
    !lt80
    ltE0 = ult b0, 224
    br ltE0 -> L_W2, L_C3
L_W2:
    !ltE0
    w = 2
    base = and b0, 31
    !b0
    jmp L_RD
L_C3:
    !ltE0
    ltF0 = ult b0, 240
    br ltF0 -> L_W3, L_C4
L_W3:
    !ltF0
    w = 3
    base = and b0, 15
    !b0
    jmp L_RD
L_C4:
    !ltF0
    ltF8 = ult b0, 248
    br ltF8 -> L_W4, L_W1
L_W4:
    !ltF8
    w = 4
    base = and b0, 7
    !b0
    jmp L_RD
L_W1:
    !ltF8
    pk1 = mul b0, 16
    !b0
    pk1b = add pk1, 1
    !pk1
    !pos
    !n
    !s
    return pk1b
L_RD:
    i_slot = stack_alloc 8
    store i_slot+0, 1 as i64
    acc_slot = stack_alloc 8
    store acc_slot+0, base as i64
    !base
    jmp L_RC
L_RC:
    i = load i_slot+0 as i64
    done = sge i, w
    br done -> L_DONE, L_RB
L_RB:
    !done
    iu = zext i as u64
    posi = add pos, iu
    !iu
    q = ptr_add s, 8
    q2 = ptr_add q, posi
    !q
    !posi
    bu = load q2+0 as u8
    !q2
    b = zext bu as i64
    !bu
    low = and b, 63
    !b
    acc = load acc_slot+0 as i64
    acc2 = mul acc, 64
    !acc
    acc3 = add acc2, low
    !acc2
    !low
    store acc_slot+0, acc3 as i64
    !acc3
    nx = add i, 1
    store i_slot+0, nx as i64
    !nx
    !i
    jmp L_RC
L_DONE:
    !done
    !i
    accf = load acc_slot+0 as i64
    pk = mul accf, 16
    !accf
    pk2 = add pk, w
    !pk
    !w
    !pos
    !n
    !s
    return pk2

@__ts_str_cplen(s: ptr) -> u64:
L_ENTRY:
    n = load s+0 as u64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    c_slot = stack_alloc 8
    store c_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    done = uge i, n
    br done -> L_E, L_B
L_B:
    !done
    p = ptr_add s, 8
    p2 = ptr_add p, i
    !p
    b = load p2+0 as u8
    !p2
    cont = uge b, 128
    br cont -> L_CT, L_LD
L_CT:
    !cont
    hi = ult b, 192
    br hi -> L_SKIP, L_CNT
L_CNT:
    !hi
    !b
    jmp L_INC
L_SKIP:
    !hi
    !b
    jmp L_NX
L_LD:
    !cont
    !b
    jmp L_INC
L_INC:
    c = load c_slot+0 as u64
    c2 = add c, 1
    !c
    store c_slot+0, c2 as u64
    !c2
    jmp L_NX
L_NX:
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !done
    !i
    !n
    !s
    out = load c_slot+0 as u64
    return out

@__ts_str_cp_count_to(s: ptr, bpos: u64) -> i64:
L_ENTRY:
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    c_slot = stack_alloc 8
    store c_slot+0, 0 as i64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    done = uge i, bpos
    br done -> L_E, L_B
L_B:
    !done
    p = ptr_add s, 8
    p2 = ptr_add p, i
    !p
    b = load p2+0 as u8
    !p2
    cont = uge b, 128
    br cont -> L_CT, L_LD
L_CT:
    !cont
    hi = ult b, 192
    br hi -> L_SKIP, L_CNT
L_CNT:
    !hi
    !b
    jmp L_INC
L_SKIP:
    !hi
    !b
    jmp L_NX
L_LD:
    !cont
    !b
    jmp L_INC
L_INC:
    c = load c_slot+0 as i64
    c2 = add c, 1
    !c
    store c_slot+0, c2 as i64
    !c2
    jmp L_NX
L_NX:
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_E:
    !done
    !i
    !bpos
    !s
    out = load c_slot+0 as i64
    return out

@__ts_str_cp_bpos(s: ptr, idx: i64) -> i64:
L_ENTRY:
    neg = slt idx, 0
    br neg -> L_ZERO, L_K
L_ZERO:
    !neg
    !idx
    !s
    return 0
L_K:
    !neg
    n = load s+0 as u64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    c_slot = stack_alloc 8
    store c_slot+0, 0 as i64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    ge = uge i, n
    br ge -> L_END, L_B
L_B:
    !ge
    p = ptr_add s, 8
    p2 = ptr_add p, i
    !p
    b = load p2+0 as u8
    !p2
    cont = uge b, 128
    br cont -> L_CT, L_LD1
L_LD1:
    !cont
    jmp L_LD
L_CT:
    !cont
    hi = ult b, 192
    br hi -> L_SKIP, L_LD0
L_SKIP:
    !hi
    !b
    jmp L_NX
L_LD0:
    !hi
    jmp L_LD
L_LD:
    c = load c_slot+0 as i64
    hit = eq c, idx
    br hit -> L_HIT, L_INC
L_HIT:
    !hit
    !c
    !b
    ii = sext i as i64
    !i
    !n
    !idx
    !s
    return ii
L_INC:
    !hit
    !c
    !b
    c2r = load c_slot+0 as i64
    c3 = add c2r, 1
    !c2r
    store c_slot+0, c3 as i64
    !c3
    jmp L_NX
L_NX:
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_C
L_END:
    !ge
    !i
    nn = sext n as i64
    !n
    !idx
    !s
    return nn

@__ts_str_cp_code(s: ptr, idx: i64) -> i64:
L_ENTRY:
    neg = slt idx, 0
    br neg -> L_O, L_K
L_O:
    !neg
    !idx
    !s
    return -1
L_K:
    !neg
    bp = call @__ts_str_cp_bpos(s, idx)
    !idx
    bpu = zext bp as u64
    pk = call @__ts_utf8_pack(s, bpu)
    !bpu
    !bp
    isneg = slt pk, 0
    br isneg -> L_O2, L_OK
L_O2:
    !isneg
    !pk
    !s
    return -1
L_OK:
    !isneg
    cp = sdiv pk, 16
    !pk
    !s
    return cp

@__ts_str_slice_cp(s: ptr, a: i64, b: i64) -> ptr:
L_ENTRY:
    clu = call @__ts_str_cplen(s)
    cl = sext clu as i64
    !clu
    na = call @__ts_slice_bound(a, cl, 0)
    !a
    nb = call @__ts_slice_bound(b, cl, 1)
    !b
    !cl
    ba = call @__ts_str_cp_bpos(s, na)
    !na
    bb = call @__ts_str_cp_bpos(s, nb)
    !nb
    r = call @__ts_str_slice(s, ba, bb)
    !ba
    !bb
    !s
    return r

@__ts_str_substring_cp(s: ptr, a: i64, b: i64) -> ptr:
L_ENTRY:
    clu = call @__ts_str_cplen(s)
    cl = sext clu as i64
    !clu
    a_slot = stack_alloc 8
    b_slot = stack_alloc 8
    an = slt a, 0
    br an -> L_AZ, L_AK
L_AZ:
    !an
    !a
    store a_slot+0, 0 as i64
    jmp L_BC
L_AK:
    !an
    abig = sgt a, cl
    br abig -> L_AC, L_AS
L_AC:
    !abig
    !a
    store a_slot+0, cl as i64
    jmp L_BC
L_AS:
    !abig
    store a_slot+0, a as i64
    !a
    jmp L_BC
L_BC:
    bn = slt b, 0
    br bn -> L_BZ, L_BK
L_BZ:
    !bn
    !b
    store b_slot+0, 0 as i64
    jmp L_SW
L_BK:
    !bn
    bbig = sgt b, cl
    br bbig -> L_BCL, L_BS
L_BCL:
    !bbig
    !b
    store b_slot+0, cl as i64
    jmp L_SW
L_BS:
    !bbig
    store b_slot+0, b as i64
    !b
    jmp L_SW
L_SW:
    av = load a_slot+0 as i64
    bv = load b_slot+0 as i64
    gt = sgt av, bv
    br gt -> L_SWP, L_GO
L_SWP:
    !gt
    store a_slot+0, bv as i64
    !bv
    store b_slot+0, av as i64
    !av
    jmp L_GO2
L_GO:
    !gt
    !av
    !bv
    jmp L_GO2
L_GO2:
    fa = load a_slot+0 as i64
    fb = load b_slot+0 as i64
    ba = call @__ts_str_cp_bpos(s, fa)
    !fa
    bb = call @__ts_str_cp_bpos(s, fb)
    !fb
    r = call @__ts_str_slice(s, ba, bb)
    !ba
    !bb
    !cl
    !s
    return r

@__ts_str_indexof_cp(s: ptr, sub: ptr, from: i64) -> i64:
L_ENTRY:
    fn = slt from, 0
    br fn -> L_Z, L_K
L_Z:
    !fn
    !from
    fs = 0
    jmp L_IN
L_K:
    !fn
    fs = add from, 0
    !from
    jmp L_IN
L_IN:
    bp = call @__ts_str_cp_bpos(s, fs)
    !fs
    bi = call @__ts_str_indexof_from(s, sub, bp)
    !bp
    neg = slt bi, 0
    br neg -> L_NO, L_YES
L_NO:
    !neg
    !bi
    !sub
    !s
    return -1
L_YES:
    !neg
    biu = zext bi as u64
    !bi
    cnt = call @__ts_str_cp_count_to(s, biu)
    !biu
    !sub
    !s
    return cnt

@__ts_str_lastindexof_cp(s: ptr, sub: ptr, from: i64) -> i64:
L_ENTRY:
    lsub = load sub+0 as u64
    es = eq lsub, 0
    br es -> L_EM, L_NE
L_EM:
    !es
    !lsub
    clu = call @__ts_str_cplen(s)
    cl = sext clu as i64
    !clu
    fn2 = slt from, 0
    br fn2 -> L_EMZ, L_EMK
L_EMZ:
    !fn2
    !from
    !cl
    !sub
    !s
    return 0
L_EMK:
    !fn2
    big = sgt from, cl
    br big -> L_EMC, L_EMR
L_EMC:
    !big
    !from
    !sub
    !s
    return cl
L_EMR:
    !big
    !cl
    !sub
    !s
    return from
L_NE:
    !es
    !lsub
    fc = slt from, 0
    br fc -> L_FZ, L_FK
L_FZ:
    !fc
    !from
    fv = 0
    jmp L_GO
L_FK:
    !fc
    fv = add from, 0
    !from
    jmp L_GO
L_GO:
    mb = call @__ts_str_cp_bpos(s, fv)
    !fv
    pos_slot = stack_alloc 8
    store pos_slot+0, 0 as i64
    last_slot = stack_alloc 8
    store last_slot+0, -1 as i64
    jmp L_C
L_C:
    pos = load pos_slot+0 as i64
    idx = call @__ts_str_indexof_from(s, sub, pos)
    !pos
    bad = slt idx, 0
    br bad -> L_DONE, L_CHK
L_CHK:
    !bad
    over = sgt idx, mb
    br over -> L_DONE2, L_KEEP
L_KEEP:
    !over
    store last_slot+0, idx as i64
    np = add idx, 1
    !idx
    store pos_slot+0, np as i64
    !np
    jmp L_C
L_DONE:
    !bad
    !idx
    jmp L_FIN
L_DONE2:
    !over
    !idx
    jmp L_FIN
L_FIN:
    last = load last_slot+0 as i64
    ln = slt last, 0
    br ln -> L_NO, L_YES
L_NO:
    !ln
    !last
    !mb
    !sub
    !s
    return -1
L_YES:
    !ln
    lu = zext last as u64
    !last
    cnt = call @__ts_str_cp_count_to(s, lu)
    !lu
    !mb
    !sub
    !s
    return cnt

@__ts_str_at_cp(s: ptr, i: i64) -> ptr:
L_ENTRY:
    clu = call @__ts_str_cplen(s)
    cl = sext clu as i64
    !clu
    neg = slt i, 0
    br neg -> L_N, L_P
L_N:
    !neg
    adj = add cl, i
    !i
    jmp L_K
L_P:
    !neg
    adj = add i, 0
    !i
    jmp L_K
L_K:
    lo = slt adj, 0
    br lo -> L_E, L_HI
L_E:
    !lo
    !adj
    !cl
    !s
    e = call @__ts_str_empty()
    return e
L_HI:
    !lo
    hi = sge adj, cl
    br hi -> L_E2, L_DO
L_E2:
    !hi
    !adj
    !cl
    !s
    e = call @__ts_str_empty()
    return e
L_DO:
    !hi
    b1 = add adj, 1
    r = call @__ts_str_slice_cp(s, adj, b1)
    !adj
    !b1
    !cl
    !s
    return r

@__ts_utf8_encode(s: ptr, pos: u64, cp: i64) -> u64:
L_ENTRY:
    lt = slt cp, 128
    br lt -> L_1, L_C2
L_1:
    !lt
    pa = ptr_add s, 8
    pa2 = ptr_add pa, pos
    !pa
    bu = trunc cp as u8
    !cp
    store pa2+0, bu as u8
    !bu
    !pa2
    np = add pos, 1
    !pos
    !s
    return np
L_C2:
    !lt
    lt2 = slt cp, 2048
    br lt2 -> L_2, L_C3
L_2:
    !lt2
    hi = sdiv cp, 64
    b0 = or hi, 192
    !hi
    lo = and cp, 63
    b1 = or lo, 128
    !lo
    !cp
    pa = ptr_add s, 8
    pa2 = ptr_add pa, pos
    !pa
    b0u = trunc b0 as u8
    !b0
    store pa2+0, b0u as u8
    !b0u
    !pa2
    pos1 = add pos, 1
    pb = ptr_add s, 8
    pb2 = ptr_add pb, pos1
    !pb
    b1u = trunc b1 as u8
    !b1
    store pb2+0, b1u as u8
    !b1u
    !pb2
    np = add pos1, 1
    !pos1
    !pos
    !s
    return np
L_C3:
    !lt2
    lt3 = slt cp, 65536
    br lt3 -> L_3, L_4
L_3:
    !lt3
    c1 = sdiv cp, 4096
    b0 = or c1, 224
    !c1
    c2 = sdiv cp, 64
    c2m = and c2, 63
    !c2
    b1 = or c2m, 128
    !c2m
    lo = and cp, 63
    b2 = or lo, 128
    !lo
    !cp
    pa = ptr_add s, 8
    pa2 = ptr_add pa, pos
    !pa
    b0u = trunc b0 as u8
    !b0
    store pa2+0, b0u as u8
    !b0u
    !pa2
    pos1 = add pos, 1
    pb = ptr_add s, 8
    pb2 = ptr_add pb, pos1
    !pb
    b1u = trunc b1 as u8
    !b1
    store pb2+0, b1u as u8
    !b1u
    !pb2
    pos2 = add pos1, 1
    !pos1
    pc = ptr_add s, 8
    pc2 = ptr_add pc, pos2
    !pc
    b2u = trunc b2 as u8
    !b2
    store pc2+0, b2u as u8
    !b2u
    !pc2
    np = add pos2, 1
    !pos2
    !pos
    !s
    return np
L_4:
    !lt3
    c1 = sdiv cp, 262144
    b0 = or c1, 240
    !c1
    c2 = sdiv cp, 4096
    c2m = and c2, 63
    !c2
    b1 = or c2m, 128
    !c2m
    c3 = sdiv cp, 64
    c3m = and c3, 63
    !c3
    b2 = or c3m, 128
    !c3m
    lo = and cp, 63
    b3 = or lo, 128
    !lo
    !cp
    pa = ptr_add s, 8
    pa2 = ptr_add pa, pos
    !pa
    b0u = trunc b0 as u8
    !b0
    store pa2+0, b0u as u8
    !b0u
    !pa2
    pos1 = add pos, 1
    pb = ptr_add s, 8
    pb2 = ptr_add pb, pos1
    !pb
    b1u = trunc b1 as u8
    !b1
    store pb2+0, b1u as u8
    !b1u
    !pb2
    pos2 = add pos1, 1
    !pos1
    pc = ptr_add s, 8
    pc2 = ptr_add pc, pos2
    !pc
    b2u = trunc b2 as u8
    !b2
    store pc2+0, b2u as u8
    !b2u
    !pc2
    pos3 = add pos2, 1
    !pos2
    pd = ptr_add s, 8
    pd2 = ptr_add pd, pos3
    !pd
    b3u = trunc b3 as u8
    !b3
    store pd2+0, b3u as u8
    !b3u
    !pd2
    np = add pos3, 1
    !pos3
    !pos
    !s
    return np

@__ts_cp_isws(cp: i64) -> i64:
L_ENTRY:
    r_slot = stack_alloc 8
    store r_slot+0, 0 as i64
    c1 = sle cp, 32
    br c1 -> L_S1, L_BIG
L_S1:
    !c1
    e0 = eq cp, 32
    br e0 -> L_Y0, L_S2
L_Y0:
    !e0
    store r_slot+0, 1 as i64
    jmp L_DONE
L_S2:
    !e0
    s1 = sge cp, 9
    br s1 -> L_S2K, L_DONE0
L_S2K:
    !s1
    s2 = sle cp, 13
    br s2 -> L_Y1, L_DONE0B
L_Y1:
    !s2
    store r_slot+0, 1 as i64
    jmp L_DONE
L_DONE0B:
    !s2
    jmp L_DONE
L_DONE0:
    !s1
    jmp L_DONE
L_BIG:
    !c1
    e1 = eq cp, 160
    br e1 -> L_Y2, L_N1
L_Y2:
    !e1
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N1:
    !e1
    e2 = eq cp, 5760
    br e2 -> L_Y3, L_N2
L_Y3:
    !e2
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N2:
    !e2
    r1 = sge cp, 8192
    br r1 -> L_R1K, L_N3
L_R1K:
    !r1
    r2 = sle cp, 8202
    br r2 -> L_Y4, L_N3B
L_Y4:
    !r2
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N3B:
    !r2
    jmp L_N3X
L_N3:
    !r1
    jmp L_N3X
L_N3X:
    e3 = eq cp, 8232
    br e3 -> L_Y5, L_N4
L_Y5:
    !e3
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N4:
    !e3
    e4 = eq cp, 8233
    br e4 -> L_Y6, L_N5
L_Y6:
    !e4
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N5:
    !e4
    e5 = eq cp, 8239
    br e5 -> L_Y7, L_N6
L_Y7:
    !e5
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N6:
    !e5
    e6 = eq cp, 8287
    br e6 -> L_Y8, L_N7
L_Y8:
    !e6
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N7:
    !e6
    e7 = eq cp, 12288
    br e7 -> L_Y9, L_N8
L_Y9:
    !e7
    store r_slot+0, 1 as i64
    jmp L_DONE
L_N8:
    !e7
    e8 = eq cp, 65279
    br e8 -> L_Y10, L_DONE1
L_Y10:
    !e8
    store r_slot+0, 1 as i64
    jmp L_DONE
L_DONE1:
    !e8
    jmp L_DONE
L_DONE:
    !cp
    out = load r_slot+0 as i64
    return out

@__ts_cp_upper(cp: i64) -> i64:
L_ENTRY:
    r_slot = stack_alloc 8
    store r_slot+0, cp as i64
    t1 = sge cp, 97
    br t1 -> L_T1K, L_N2
L_T1K:
    !t1
    u1 = sle cp, 122
    br u1 -> L_H1, L_N2B
L_H1:
    !u1
    v1 = sub cp, 32
    store r_slot+0, v1 as i64
    !v1
    jmp L_OUT
L_N2B:
    !u1
    jmp L_N2X
L_N2:
    !t1
    jmp L_N2X
L_N2X:
    t2 = sge cp, 224
    br t2 -> L_T2K, L_N3A
L_T2K:
    !t2
    u2 = sle cp, 254
    br u2 -> L_H2, L_N3B
L_H2:
    !u2
    x2 = eq cp, 247
    br x2 -> L_X2, L_D2
L_X2:
    !x2
    jmp L_N3
L_D2:
    !x2
    v2 = sub cp, 32
    store r_slot+0, v2 as i64
    !v2
    jmp L_OUT
L_N3B:
    !u2
    jmp L_N3
L_N3A:
    !t2
    jmp L_N3
L_N3:
    e3 = eq cp, 255
    br e3 -> L_Y3, L_N4
L_Y3:
    !e3
    store r_slot+0, 376 as i64
    jmp L_OUT
L_N4:
    !e3
    e4 = eq cp, 181
    br e4 -> L_Y4, L_N5
L_Y4:
    !e4
    store r_slot+0, 924 as i64
    jmp L_OUT
L_N5:
    !e4
    e5 = eq cp, 305
    br e5 -> L_Y5, L_N6
L_Y5:
    !e5
    store r_slot+0, 73 as i64
    jmp L_OUT
L_N6:
    !e5
    e6 = eq cp, 383
    br e6 -> L_Y6, L_N7
L_Y6:
    !e6
    store r_slot+0, 83 as i64
    jmp L_OUT
L_N7:
    !e6
    t7 = sge cp, 314
    br t7 -> L_T7K, L_N8A
L_T7K:
    !t7
    u7 = sle cp, 328
    br u7 -> L_H7, L_N8B
L_H7:
    !u7
    p7 = srem cp, 2
    q7 = eq p7, 0
    !p7
    br q7 -> L_D7, L_N8C
L_D7:
    !q7
    v7 = sub cp, 1
    store r_slot+0, v7 as i64
    !v7
    jmp L_OUT
L_N8C:
    !q7
    jmp L_N8
L_N8B:
    !u7
    jmp L_N8
L_N8A:
    !t7
    jmp L_N8
L_N8:
    t8 = sge cp, 257
    br t8 -> L_T8K, L_N9A
L_T8K:
    !t8
    u8 = sle cp, 311
    br u8 -> L_H8, L_N9B
L_H8:
    !u8
    p8 = srem cp, 2
    q8 = eq p8, 1
    !p8
    br q8 -> L_D8, L_N9C
L_D8:
    !q8
    v8 = sub cp, 1
    store r_slot+0, v8 as i64
    !v8
    jmp L_OUT
L_N9C:
    !q8
    jmp L_N9
L_N9B:
    !u8
    jmp L_N9
L_N9A:
    !t8
    jmp L_N9
L_N9:
    t9 = sge cp, 331
    br t9 -> L_T9K, L_N10A
L_T9K:
    !t9
    u9 = sle cp, 375
    br u9 -> L_H9, L_N10B
L_H9:
    !u9
    p9 = srem cp, 2
    q9 = eq p9, 1
    !p9
    br q9 -> L_D9, L_N10C
L_D9:
    !q9
    v9 = sub cp, 1
    store r_slot+0, v9 as i64
    !v9
    jmp L_OUT
L_N10C:
    !q9
    jmp L_N10
L_N10B:
    !u9
    jmp L_N10
L_N10A:
    !t9
    jmp L_N10
L_N10:
    t10 = sge cp, 378
    br t10 -> L_T10K, L_N11A
L_T10K:
    !t10
    u10 = sle cp, 382
    br u10 -> L_H10, L_N11B
L_H10:
    !u10
    p10 = srem cp, 2
    q10 = eq p10, 0
    !p10
    br q10 -> L_D10, L_N11C
L_D10:
    !q10
    v10 = sub cp, 1
    store r_slot+0, v10 as i64
    !v10
    jmp L_OUT
L_N11C:
    !q10
    jmp L_N11
L_N11B:
    !u10
    jmp L_N11
L_N11A:
    !t10
    jmp L_N11
L_N11:
    t11 = sge cp, 945
    br t11 -> L_T11K, L_N12A
L_T11K:
    !t11
    u11 = sle cp, 961
    br u11 -> L_H11, L_N12B
L_H11:
    !u11
    v11 = sub cp, 32
    store r_slot+0, v11 as i64
    !v11
    jmp L_OUT
L_N12B:
    !u11
    jmp L_N12
L_N12A:
    !t11
    jmp L_N12
L_N12:
    e12 = eq cp, 962
    br e12 -> L_Y12, L_N13
L_Y12:
    !e12
    store r_slot+0, 931 as i64
    jmp L_OUT
L_N13:
    !e12
    t13 = sge cp, 963
    br t13 -> L_T13K, L_N14A
L_T13K:
    !t13
    u13 = sle cp, 971
    br u13 -> L_H13, L_N14B
L_H13:
    !u13
    v13 = sub cp, 32
    store r_slot+0, v13 as i64
    !v13
    jmp L_OUT
L_N14B:
    !u13
    jmp L_N14
L_N14A:
    !t13
    jmp L_N14
L_N14:
    e14 = eq cp, 940
    br e14 -> L_Y14, L_N15
L_Y14:
    !e14
    store r_slot+0, 902 as i64
    jmp L_OUT
L_N15:
    !e14
    e15 = eq cp, 941
    br e15 -> L_Y15, L_N16
L_Y15:
    !e15
    store r_slot+0, 904 as i64
    jmp L_OUT
L_N16:
    !e15
    e16 = eq cp, 942
    br e16 -> L_Y16, L_N17
L_Y16:
    !e16
    store r_slot+0, 905 as i64
    jmp L_OUT
L_N17:
    !e16
    e17 = eq cp, 943
    br e17 -> L_Y17, L_N18
L_Y17:
    !e17
    store r_slot+0, 906 as i64
    jmp L_OUT
L_N18:
    !e17
    e18 = eq cp, 972
    br e18 -> L_Y18, L_N19
L_Y18:
    !e18
    store r_slot+0, 908 as i64
    jmp L_OUT
L_N19:
    !e18
    e19 = eq cp, 973
    br e19 -> L_Y19, L_N20
L_Y19:
    !e19
    store r_slot+0, 910 as i64
    jmp L_OUT
L_N20:
    !e19
    e20 = eq cp, 974
    br e20 -> L_Y20, L_N21
L_Y20:
    !e20
    store r_slot+0, 911 as i64
    jmp L_OUT
L_N21:
    !e20
    t21 = sge cp, 1072
    br t21 -> L_T21K, L_N22A
L_T21K:
    !t21
    u21 = sle cp, 1103
    br u21 -> L_H21, L_N22B
L_H21:
    !u21
    v21 = sub cp, 32
    store r_slot+0, v21 as i64
    !v21
    jmp L_OUT
L_N22B:
    !u21
    jmp L_N22
L_N22A:
    !t21
    jmp L_N22
L_N22:
    t22 = sge cp, 1104
    br t22 -> L_T22K, L_OUT0
L_T22K:
    !t22
    u22 = sle cp, 1119
    br u22 -> L_H22, L_OUT0B
L_H22:
    !u22
    v22 = sub cp, 80
    store r_slot+0, v22 as i64
    !v22
    jmp L_OUT
L_OUT0B:
    !u22
    jmp L_OUT
L_OUT0:
    !t22
    jmp L_OUT
L_OUT:
    !cp
    out = load r_slot+0 as i64
    return out

@__ts_cp_lower(cp: i64) -> i64:
L_ENTRY:
    r_slot = stack_alloc 8
    store r_slot+0, cp as i64
    e0 = eq cp, 304
    br e0 -> L_Y0, L_N1
L_Y0:
    !e0
    jmp L_OUT
L_N1:
    !e0
    t1 = sge cp, 65
    br t1 -> L_T1K, L_N2
L_T1K:
    !t1
    u1 = sle cp, 90
    br u1 -> L_H1, L_N2B
L_H1:
    !u1
    v1 = add cp, 32
    store r_slot+0, v1 as i64
    !v1
    jmp L_OUT
L_N2B:
    !u1
    jmp L_N2X
L_N2:
    !t1
    jmp L_N2X
L_N2X:
    t2 = sge cp, 192
    br t2 -> L_T2K, L_N3A
L_T2K:
    !t2
    u2 = sle cp, 222
    br u2 -> L_H2, L_N3B
L_H2:
    !u2
    x2 = eq cp, 215
    br x2 -> L_X2, L_D2
L_X2:
    !x2
    jmp L_N3
L_D2:
    !x2
    v2 = add cp, 32
    store r_slot+0, v2 as i64
    !v2
    jmp L_OUT
L_N3B:
    !u2
    jmp L_N3
L_N3A:
    !t2
    jmp L_N3
L_N3:
    e3 = eq cp, 376
    br e3 -> L_Y3, L_N4
L_Y3:
    !e3
    store r_slot+0, 255 as i64
    jmp L_OUT
L_N4:
    !e3
    t4 = sge cp, 313
    br t4 -> L_T4K, L_N5A
L_T4K:
    !t4
    u4 = sle cp, 327
    br u4 -> L_H4, L_N5B
L_H4:
    !u4
    p4 = srem cp, 2
    q4 = eq p4, 1
    !p4
    br q4 -> L_D4, L_N5C
L_D4:
    !q4
    v4 = add cp, 1
    store r_slot+0, v4 as i64
    !v4
    jmp L_OUT
L_N5C:
    !q4
    jmp L_N5
L_N5B:
    !u4
    jmp L_N5
L_N5A:
    !t4
    jmp L_N5
L_N5:
    t5 = sge cp, 256
    br t5 -> L_T5K, L_N6A
L_T5K:
    !t5
    u5 = sle cp, 310
    br u5 -> L_H5, L_N6B
L_H5:
    !u5
    p5 = srem cp, 2
    q5 = eq p5, 0
    !p5
    br q5 -> L_D5, L_N6C
L_D5:
    !q5
    v5 = add cp, 1
    store r_slot+0, v5 as i64
    !v5
    jmp L_OUT
L_N6C:
    !q5
    jmp L_N6
L_N6B:
    !u5
    jmp L_N6
L_N6A:
    !t5
    jmp L_N6
L_N6:
    t6 = sge cp, 330
    br t6 -> L_T6K, L_N7A
L_T6K:
    !t6
    u6 = sle cp, 374
    br u6 -> L_H6, L_N7B
L_H6:
    !u6
    p6 = srem cp, 2
    q6 = eq p6, 0
    !p6
    br q6 -> L_D6, L_N7C
L_D6:
    !q6
    v6 = add cp, 1
    store r_slot+0, v6 as i64
    !v6
    jmp L_OUT
L_N7C:
    !q6
    jmp L_N7
L_N7B:
    !u6
    jmp L_N7
L_N7A:
    !t6
    jmp L_N7
L_N7:
    t7 = sge cp, 377
    br t7 -> L_T7K, L_N8A
L_T7K:
    !t7
    u7 = sle cp, 381
    br u7 -> L_H7, L_N8B
L_H7:
    !u7
    p7 = srem cp, 2
    q7 = eq p7, 1
    !p7
    br q7 -> L_D7, L_N8C
L_D7:
    !q7
    v7 = add cp, 1
    store r_slot+0, v7 as i64
    !v7
    jmp L_OUT
L_N8C:
    !q7
    jmp L_N8
L_N8B:
    !u7
    jmp L_N8
L_N8A:
    !t7
    jmp L_N8
L_N8:
    t8 = sge cp, 913
    br t8 -> L_T8K, L_N9A
L_T8K:
    !t8
    u8 = sle cp, 929
    br u8 -> L_H8, L_N9B
L_H8:
    !u8
    v8 = add cp, 32
    store r_slot+0, v8 as i64
    !v8
    jmp L_OUT
L_N9B:
    !u8
    jmp L_N9
L_N9A:
    !t8
    jmp L_N9
L_N9:
    t9 = sge cp, 931
    br t9 -> L_T9K, L_N10A
L_T9K:
    !t9
    u9 = sle cp, 939
    br u9 -> L_H9, L_N10B
L_H9:
    !u9
    v9 = add cp, 32
    store r_slot+0, v9 as i64
    !v9
    jmp L_OUT
L_N10B:
    !u9
    jmp L_N10
L_N10A:
    !t9
    jmp L_N10
L_N10:
    e10 = eq cp, 902
    br e10 -> L_Y10, L_N11
L_Y10:
    !e10
    store r_slot+0, 940 as i64
    jmp L_OUT
L_N11:
    !e10
    e11 = eq cp, 904
    br e11 -> L_Y11, L_N12
L_Y11:
    !e11
    store r_slot+0, 941 as i64
    jmp L_OUT
L_N12:
    !e11
    e12 = eq cp, 905
    br e12 -> L_Y12, L_N13
L_Y12:
    !e12
    store r_slot+0, 942 as i64
    jmp L_OUT
L_N13:
    !e12
    e13 = eq cp, 906
    br e13 -> L_Y13, L_N14
L_Y13:
    !e13
    store r_slot+0, 943 as i64
    jmp L_OUT
L_N14:
    !e13
    e14 = eq cp, 908
    br e14 -> L_Y14, L_N15
L_Y14:
    !e14
    store r_slot+0, 972 as i64
    jmp L_OUT
L_N15:
    !e14
    e15 = eq cp, 910
    br e15 -> L_Y15, L_N16
L_Y15:
    !e15
    store r_slot+0, 973 as i64
    jmp L_OUT
L_N16:
    !e15
    e16 = eq cp, 911
    br e16 -> L_Y16, L_N17
L_Y16:
    !e16
    store r_slot+0, 974 as i64
    jmp L_OUT
L_N17:
    !e16
    t17 = sge cp, 1040
    br t17 -> L_T17K, L_N18A
L_T17K:
    !t17
    u17 = sle cp, 1071
    br u17 -> L_H17, L_N18B
L_H17:
    !u17
    v17 = add cp, 32
    store r_slot+0, v17 as i64
    !v17
    jmp L_OUT
L_N18B:
    !u17
    jmp L_N18
L_N18A:
    !t17
    jmp L_N18
L_N18:
    t18 = sge cp, 1024
    br t18 -> L_T18K, L_OUT0
L_T18K:
    !t18
    u18 = sle cp, 1039
    br u18 -> L_H18, L_OUT0B
L_H18:
    !u18
    v18 = add cp, 80
    store r_slot+0, v18 as i64
    !v18
    jmp L_OUT
L_OUT0B:
    !u18
    jmp L_OUT
L_OUT0:
    !t18
    jmp L_OUT
L_OUT:
    !cp
    out = load r_slot+0 as i64
    return out

@__ts_str_upper_u(s: ptr) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    cap = mul n, 2
    tot = add cap, 16
    !cap
    out = alloc tot
    !tot
    store out+0, 0 as u64
    pos_slot = stack_alloc 8
    store pos_slot+0, 0 as u64
    w_slot = stack_alloc 8
    store w_slot+0, 0 as u64
    jmp L_C
L_C:
    pos = load pos_slot+0 as u64
    done = uge pos, n
    br done -> L_E, L_B
L_B:
    !done
    pk = call @__ts_utf8_pack(s, pos)
    isneg = slt pk, 0
    br isneg -> L_E2, L_OK
L_E2:
    !isneg
    !pk
    !pos
    jmp L_E3
L_OK:
    !isneg
    cp = sdiv pk, 16
    w = srem pk, 16
    !pk
    ss = eq cp, 223
    br ss -> L_SS, L_MAP
L_SS:
    !ss
    !cp
    wp = load w_slot+0 as u64
    wp1 = call @__ts_utf8_encode(out, wp, 83)
    !wp
    wp2 = call @__ts_utf8_encode(out, wp1, 83)
    !wp1
    store w_slot+0, wp2 as u64
    !wp2
    jmp L_ADV
L_MAP:
    !ss
    mc = call @__ts_cp_upper(cp)
    !cp
    wp = load w_slot+0 as u64
    nwp = call @__ts_utf8_encode(out, wp, mc)
    !wp
    !mc
    store w_slot+0, nwp as u64
    !nwp
    jmp L_ADV
L_ADV:
    wu = zext w as u64
    !w
    nx = add pos, wu
    !wu
    !pos
    store pos_slot+0, nx as u64
    !nx
    jmp L_C
L_E:
    !done
    !pos
    jmp L_E3
L_E3:
    wl = load w_slot+0 as u64
    store out+0, wl as u64
    !wl
    !n
    !s
    return out

@__ts_str_lower_u(s: ptr) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    cap = mul n, 2
    tot = add cap, 16
    !cap
    out = alloc tot
    !tot
    store out+0, 0 as u64
    pos_slot = stack_alloc 8
    store pos_slot+0, 0 as u64
    w_slot = stack_alloc 8
    store w_slot+0, 0 as u64
    jmp L_C
L_C:
    pos = load pos_slot+0 as u64
    done = uge pos, n
    br done -> L_E, L_B
L_B:
    !done
    pk = call @__ts_utf8_pack(s, pos)
    isneg = slt pk, 0
    br isneg -> L_E2, L_OK
L_E2:
    !isneg
    !pk
    !pos
    jmp L_E3
L_OK:
    !isneg
    cp = sdiv pk, 16
    w = srem pk, 16
    !pk
    mc = call @__ts_cp_lower(cp)
    !cp
    wp = load w_slot+0 as u64
    nwp = call @__ts_utf8_encode(out, wp, mc)
    !wp
    !mc
    store w_slot+0, nwp as u64
    !nwp
    jmp L_ADV
L_ADV:
    wu = zext w as u64
    !w
    nx = add pos, wu
    !wu
    !pos
    store pos_slot+0, nx as u64
    !nx
    jmp L_C
L_E:
    !done
    !pos
    jmp L_E3
L_E3:
    wl = load w_slot+0 as u64
    store out+0, wl as u64
    !wl
    !n
    !s
    return out

@__ts_str_trim_u(s: ptr, mode: i64) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    lo_slot = stack_alloc 8
    store lo_slot+0, 0 as u64
    hi_slot = stack_alloc 8
    store hi_slot+0, n as u64
    m2 = eq mode, 2
    br m2 -> L_EP0, L_SS0
L_SS0:
    !m2
    jmp L_SC
L_EP0:
    !m2
    jmp L_EP
L_SC:
    lo = load lo_slot+0 as u64
    ge = uge lo, n
    br ge -> L_SD0, L_SB
L_SD0:
    !ge
    !lo
    jmp L_EP
L_SB:
    !ge
    pk = call @__ts_utf8_pack(s, lo)
    cp = sdiv pk, 16
    w = srem pk, 16
    !pk
    ws = call @__ts_cp_isws(cp)
    !cp
    isw = eq ws, 1
    !ws
    br isw -> L_SI, L_SD1
L_SI:
    !isw
    wu = zext w as u64
    !w
    nx = add lo, wu
    !wu
    !lo
    store lo_slot+0, nx as u64
    !nx
    jmp L_SC
L_SD1:
    !isw
    !w
    !lo
    jmp L_EP
L_EP:
    m1 = eq mode, 1
    br m1 -> L_FIN0, L_ES0
L_FIN0:
    !m1
    jmp L_FIN
L_ES0:
    !m1
    pos_slot = stack_alloc 8
    store pos_slot+0, 0 as u64
    end_slot = stack_alloc 8
    store end_slot+0, 0 as u64
    jmp L_EC
L_EC:
    pos = load pos_slot+0 as u64
    ge2 = uge pos, n
    br ge2 -> L_ED, L_EB
L_ED:
    !ge2
    !pos
    lastend = load end_slot+0 as u64
    store hi_slot+0, lastend as u64
    !lastend
    jmp L_FIN
L_EB:
    !ge2
    pk2 = call @__ts_utf8_pack(s, pos)
    cp2 = sdiv pk2, 16
    w2 = srem pk2, 16
    !pk2
    ws2 = call @__ts_cp_isws(cp2)
    !cp2
    wu2 = zext w2 as u64
    !w2
    adv = add pos, wu2
    !wu2
    isw2 = eq ws2, 1
    !ws2
    br isw2 -> L_EW, L_EN
L_EW:
    !isw2
    jmp L_EA
L_EN:
    !isw2
    store end_slot+0, adv as u64
    jmp L_EA
L_EA:
    store pos_slot+0, adv as u64
    !adv
    !pos
    jmp L_EC
L_FIN:
    lov = load lo_slot+0 as u64
    hiv = load hi_slot+0 as u64
    loi = sext lov as i64
    !lov
    hii = sext hiv as i64
    !hiv
    r = call @__ts_str_slice(s, loi, hii)
    !loi
    !hii
    !mode
    !n
    !s
    return r

@__ts_str_replaceall(s: ptr, search: ptr, repl: ptr) -> ptr:
L_ENTRY:
    lsub = load search+0 as u64
    es = eq lsub, 0
    br es -> L_EMP, L_NORM
L_NORM:
    !es
    acc_slot = stack_alloc 8
    e0 = call @__ts_str_empty()
    store acc_slot+0, e0 as ptr
    !e0
    pos_slot = stack_alloc 8
    store pos_slot+0, 0 as i64
    jmp L_C
L_C:
    pos = load pos_slot+0 as i64
    idx = call @__ts_str_indexof_from(s, search, pos)
    !pos
    bad = slt idx, 0
    br bad -> L_TAIL, L_F
L_F:
    !bad
    pos2 = load pos_slot+0 as i64
    piece = call @__ts_str_slice(s, pos2, idx)
    !pos2
    acc = load acc_slot+0 as ptr
    na = call @__ts_str_concat(acc, piece)
    !acc
    !piece
    na2 = call @__ts_str_concat(na, repl)
    !na
    store acc_slot+0, na2 as ptr
    !na2
    sl = sext lsub as i64
    np = add idx, sl
    !sl
    !idx
    store pos_slot+0, np as i64
    !np
    jmp L_C
L_TAIL:
    !bad
    !idx
    pos3 = load pos_slot+0 as i64
    ln = load s+0 as u64
    lni = sext ln as i64
    !ln
    tail = call @__ts_str_slice(s, pos3, lni)
    !pos3
    !lni
    acc2 = load acc_slot+0 as ptr
    fin = call @__ts_str_concat(acc2, tail)
    !acc2
    !tail
    !lsub
    !search
    !repl
    !s
    return fin
L_EMP:
    !es
    !lsub
    acc_slot = stack_alloc 8
    e1 = call @__ts_str_empty()
    store acc_slot+0, e1 as ptr
    !e1
    clu = call @__ts_str_cplen(s)
    cl = sext clu as i64
    !clu
    i_slot = stack_alloc 8
    store i_slot+0, 0 as i64
    jmp L_EC
L_EC:
    i = load i_slot+0 as i64
    done = sge i, cl
    br done -> L_ED, L_EB
L_EB:
    !done
    acc = load acc_slot+0 as ptr
    na = call @__ts_str_concat(acc, repl)
    !acc
    store acc_slot+0, na as ptr
    !na
    ip1 = add i, 1
    ch = call @__ts_str_slice_cp(s, i, ip1)
    !ip1
    acc2 = load acc_slot+0 as ptr
    na2 = call @__ts_str_concat(acc2, ch)
    !acc2
    !ch
    store acc_slot+0, na2 as ptr
    !na2
    nx = add i, 1
    store i_slot+0, nx as i64
    !nx
    !i
    jmp L_EC
L_ED:
    !done
    !i
    acc3 = load acc_slot+0 as ptr
    fin = call @__ts_str_concat(acc3, repl)
    !acc3
    !cl
    !search
    !repl
    !s
    return fin

@__ts_sign(v: f64) -> f64:
L_ENTRY:
    bits = bitcast v as u64
    exp = lshr bits, 52
    expm = and exp, 2047
    !exp
    isexp = eq expm, 2047
    !expm
    br isexp -> L_EXP, L_FIN
L_EXP:
    mant = and bits, 4503599627370495
    isnan = ne mant, 0
    !mant
    br isnan -> L_NAN, L_SGNT1
L_SGNT1:
    !isnan
    jmp L_SGN
L_NAN:
    !isnan
    !isexp
    !bits
    return v
L_FIN:
    iszero = fcmp_eq v, 0.0
    br iszero -> L_ZERO, L_SGNT2
L_SGNT2:
    !iszero
    jmp L_SGN
L_ZERO:
    !iszero
    !isexp
    !bits
    return v
L_SGN:
    !isexp
    sign = lshr bits, 63
    !bits
    isneg = eq sign, 1
    !sign
    !v
    br isneg -> L_NEG, L_POS
L_NEG:
    !isneg
    out = fsub 0.0, 1.0
    return out
L_POS:
    !isneg
    out2 = fadd 1.0, 0.0
    return out2

@__ts_is_int(v: f64) -> i64:
L_ENTRY:
    fin = call @__ts_is_finite(v)
    t = call @__ts_trunc(v)
    eqv = fcmp_eq t, v
    !t
    !v
    e2 = zext eqv as i64
    !eqv
    r = and fin, e2
    !fin
    !e2
    return r

@__ts_json_num(v: f64) -> ptr:
L_ENTRY:
    fin = call @__ts_is_finite(v)
    isf = ne fin, 0
    !fin
    br isf -> L_FIN, L_NULL
L_FIN:
    !isf
    s = call @__ts_num_str(v)
    !v
    return s
L_NULL:
    !isf
    !v
    s2 = call @__ts_str_const(&TSC_NULL_S, 4)
    return s2

@__ts_json_esc_len(s: ptr) -> u64:
L_ENTRY:
    n = load s+0 as u64
    body = ptr_add s, 8
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    acc_slot = stack_alloc 8
    store acc_slot+0, 2 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_B, L_E
L_B:
    !more
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    isq = eq ch, 34
    br isq -> L_ADD2, L_NQ
L_NQ:
    isbs = eq ch, 92
    !isq
    br isbs -> L_ADD2B, L_NB
L_ADD2B:
    !isbs
    jmp L_ADD2M
L_NB:
    !isbs
    isctl = ult ch, 32
    br isctl -> L_CTL, L_ADD1
L_CTL:
    !isctl
    c1 = eq ch, 8
    br c1 -> L_ADD2C, L_C2
L_ADD2C:
    !c1
    jmp L_ADD2M
L_C2:
    c2 = eq ch, 9
    !c1
    br c2 -> L_ADD2D, L_C3
L_ADD2D:
    !c2
    jmp L_ADD2M
L_C3:
    c3 = eq ch, 10
    !c2
    br c3 -> L_ADD2E, L_C4
L_ADD2E:
    !c3
    jmp L_ADD2M
L_C4:
    c4 = eq ch, 12
    !c3
    br c4 -> L_ADD2F, L_C5
L_ADD2F:
    !c4
    jmp L_ADD2M
L_C5:
    c5 = eq ch, 13
    !c4
    br c5 -> L_ADD2G, L_ADD6
L_ADD2G:
    !c5
    jmp L_ADD2M
L_ADD6:
    !c5
    acc6 = load acc_slot+0 as u64
    na6 = add acc6, 6
    !acc6
    store acc_slot+0, na6 as u64
    !na6
    jmp L_NEXT
L_ADD2:
    !isq
    jmp L_ADD2M
L_ADD2M:
    acc2 = load acc_slot+0 as u64
    na2 = add acc2, 2
    !acc2
    store acc_slot+0, na2 as u64
    !na2
    jmp L_NEXT
L_ADD1:
    !isctl
    acc1 = load acc_slot+0 as u64
    na1 = add acc1, 1
    !acc1
    store acc_slot+0, na1 as u64
    !na1
    jmp L_NEXT
L_NEXT:
    !ch
    ci = load i_slot+0 as u64
    ni = add ci, 1
    !ci
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_C
L_E:
    !more
    !i
    !body
    !n
    !s
    r = load acc_slot+0 as u64
    return r

@__ts_json_quote(s: ptr) -> ptr:
L_ENTRY:
    n = load s+0 as u64
    tot = call @__ts_json_esc_len(s)
    allocsz = add tot, 8
    out = alloc allocsz
    !allocsz
    store out+0, tot as u64
    !tot
    body = ptr_add s, 8
    obody = ptr_add out, 8
    store obody+0, 34 as u8
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    j_slot = stack_alloc 8
    store j_slot+0, 1 as u64
    let_slot = stack_alloc 8
    store let_slot+0, 0 as i64
    hc_slot = stack_alloc 8
    store hc_slot+0, 0 as u64
    hc2_slot = stack_alloc 8
    store hc2_slot+0, 0 as u64
    jmp L_C
L_C:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_B, L_E
L_B:
    !more
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    isq = eq ch, 34
    br isq -> L_WQ, L_NQ
L_WQ:
    !isq
    j = load j_slot+0 as u64
    dp = ptr_add obody, j
    store dp+0, 92 as u8
    !dp
    nj = add j, 1
    !j
    dp2 = ptr_add obody, nj
    store dp2+0, 34 as u8
    !dp2
    nj2 = add nj, 1
    !nj
    store j_slot+0, nj2 as u64
    !nj2
    jmp L_NEXT
L_NQ:
    isbs = eq ch, 92
    !isq
    br isbs -> L_WBS, L_NB
L_WBS:
    !isbs
    j = load j_slot+0 as u64
    dp = ptr_add obody, j
    store dp+0, 92 as u8
    !dp
    nj = add j, 1
    !j
    dp2 = ptr_add obody, nj
    store dp2+0, 92 as u8
    !dp2
    nj2 = add nj, 1
    !nj
    store j_slot+0, nj2 as u64
    !nj2
    jmp L_NEXT
L_NB:
    !isbs
    isctl = ult ch, 32
    br isctl -> L_CTL, L_WPLAIN
L_WPLAIN:
    !isctl
    j = load j_slot+0 as u64
    dp = ptr_add obody, j
    store dp+0, ch as u8
    !dp
    nj = add j, 1
    !j
    store j_slot+0, nj as u64
    !nj
    jmp L_NEXT
L_CTL:
    !isctl
    c1 = eq ch, 8
    br c1 -> L_S1, L_C2
L_S1:
    !c1
    store let_slot+0, 98 as i64
    jmp L_WSHORT
L_C2:
    c2 = eq ch, 9
    !c1
    br c2 -> L_S2, L_C3
L_S2:
    !c2
    store let_slot+0, 116 as i64
    jmp L_WSHORT
L_C3:
    c3 = eq ch, 10
    !c2
    br c3 -> L_S3, L_C4
L_S3:
    !c3
    store let_slot+0, 110 as i64
    jmp L_WSHORT
L_C4:
    c4 = eq ch, 12
    !c3
    br c4 -> L_S4, L_C5
L_S4:
    !c4
    store let_slot+0, 102 as i64
    jmp L_WSHORT
L_C5:
    c5 = eq ch, 13
    !c4
    br c5 -> L_S5, L_UT
L_S5:
    !c5
    store let_slot+0, 114 as i64
    jmp L_WSHORT
L_UT:
    !c5
    jmp L_WUNI
L_WSHORT:
    j = load j_slot+0 as u64
    dp = ptr_add obody, j
    store dp+0, 92 as u8
    !dp
    nj = add j, 1
    !j
    lt = load let_slot+0 as i64
    ltc = trunc lt as u8
    !lt
    dp2 = ptr_add obody, nj
    store dp2+0, ltc as u8
    !dp2
    !ltc
    nj2 = add nj, 1
    !nj
    store j_slot+0, nj2 as u64
    !nj2
    jmp L_NEXT
L_WUNI:
    hi = lshr ch, 4
    lo = and ch, 15
    hiz = zext hi as u64
    !hi
    loz = zext lo as u64
    !lo
    hlt = ult hiz, 10
    br hlt -> L_HA, L_HB
L_HA:
    !hlt
    hc1 = add hiz, 48
    store hc_slot+0, hc1 as u64
    !hc1
    jmp L_HC2
L_HB:
    !hlt
    hc1b = add hiz, 87
    store hc_slot+0, hc1b as u64
    !hc1b
    jmp L_HC2
L_HC2:
    !hiz
    llt = ult loz, 10
    br llt -> L_LA, L_LB
L_LA:
    !llt
    hc2 = add loz, 48
    store hc2_slot+0, hc2 as u64
    !hc2
    jmp L_WU2
L_LB:
    !llt
    hc2b = add loz, 87
    store hc2_slot+0, hc2b as u64
    !hc2b
    jmp L_WU2
L_WU2:
    !loz
    j = load j_slot+0 as u64
    dp = ptr_add obody, j
    store dp+0, 92 as u8
    !dp
    j1 = add j, 1
    !j
    dp1 = ptr_add obody, j1
    store dp1+0, 117 as u8
    !dp1
    j2 = add j1, 1
    !j1
    dp2 = ptr_add obody, j2
    store dp2+0, 48 as u8
    !dp2
    j3 = add j2, 1
    !j2
    dp3 = ptr_add obody, j3
    store dp3+0, 48 as u8
    !dp3
    j4 = add j3, 1
    !j3
    h1 = load hc_slot+0 as u64
    h1c = trunc h1 as u8
    !h1
    dp4 = ptr_add obody, j4
    store dp4+0, h1c as u8
    !dp4
    !h1c
    j5 = add j4, 1
    !j4
    h2v = load hc2_slot+0 as u64
    h2c = trunc h2v as u8
    !h2v
    dp5 = ptr_add obody, j5
    store dp5+0, h2c as u8
    !dp5
    !h2c
    j6 = add j5, 1
    !j5
    store j_slot+0, j6 as u64
    !j6
    jmp L_NEXT
L_NEXT:
    !ch
    ci = load i_slot+0 as u64
    ni = add ci, 1
    !ci
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_C
L_E:
    !more
    !i
    j = load j_slot+0 as u64
    ep = ptr_add obody, j
    store ep+0, 34 as u8
    !ep
    !j
    !obody
    !body
    !n
    !s
    return out

@__ts_num_radix_str(v: f64, radix: i64) -> ptr:
L_ENTRY:
    is10 = eq radix, 10
    br is10 -> L_DEC, L_CHK
L_DEC:
    !is10
    !radix
    s = call @__ts_num_str(v)
    !v
    return s
L_CHK:
    !is10
    lo = slt radix, 2
    br lo -> L_BAD, L_CHK2
L_BAD:
    !lo
    panic(66020)
L_CHK2:
    hi = sgt radix, 36
    !lo
    br hi -> L_BAD2, L_OK
L_BAD2:
    !hi
    panic(66020)
L_OK:
    !hi
    fin = call @__ts_is_finite(v)
    isf = ne fin, 0
    !fin
    br isf -> L_FIN, L_NANQ
L_NANQ:
    nn = call @__ts_is_nan(v)
    isn = ne nn, 0
    !nn
    br isn -> L_NAN, L_INF
L_NAN:
    !isn
    !isf
    !radix
    !v
    s1 = call @__ts_str_const(&TSC_NAN_S, 3)
    return s1
L_INF:
    isneg = fcmp_lt v, 0.0
    !isn
    !isf
    !radix
    !v
    br isneg -> L_NINF, L_PINF
L_NINF:
    !isneg
    s2 = call @__ts_str_const(&TSC_NINF_S, 9)
    return s2
L_PINF:
    !isneg
    s3 = call @__ts_str_const(&TSC_INF_S, 8)
    return s3
L_FIN:
    !isf
    neg = fcmp_lt v, 0.0
    av = call @__ts_fabs(v)
    !v
    isz = fcmp_eq av, 0.0
    br isz -> L_ZERO, L_CONVERT
L_ZERO:
    !isz
    !neg
    !radix
    !av
    s4 = call @__ts_str_const(&TSC_ZERO_S, 1)
    return s4
L_CONVERT:
    !isz
    ip = call @__ts_trunc(av)
    fr = fsub av, ip
    !av
    buf = stack_alloc 1200
    pos_slot = stack_alloc 8
    store pos_slot+0, 1200 as u64
    ip_slot = stack_alloc 8
    store ip_slot+0, ip as f64
    !ip
    fr_slot = stack_alloc 8
    store fr_slot+0, fr as f64
    !fr
    acc_slot = stack_alloc 8
    store acc_slot+0, 0 as ptr
    cnt_slot = stack_alloc 8
    store cnt_slot+0, 0 as i64
    rf = sitofp radix as f64
    dbp = &TSC_DIGITS_S
    ip0 = load ip_slot+0 as f64
    isz2 = fcmp_eq ip0, 0.0
    br isz2 -> L_ZIP, L_IL0
L_IL0:
    !isz2
    !ip0
    jmp L_IL
L_ZIP:
    !isz2
    !ip0
    pos0 = load pos_slot+0 as u64
    np0 = sub pos0, 1
    !pos0
    store pos_slot+0, np0 as u64
    bp0 = ptr_add buf, np0
    !np0
    store bp0+0, 48 as u8
    !bp0
    jmp L_IDONE
L_IL:
    ipv = load ip_slot+0 as f64
    done = fcmp_lt ipv, 1.0
    br done -> L_IDONE0, L_IB
L_IDONE0:
    !done
    !ipv
    jmp L_IDONE
L_IB:
    !done
    q = fdiv ipv, rf
    qt = call @__ts_trunc(q)
    !q
    prod = fmul qt, rf
    d = fsub ipv, prod
    !prod
    !ipv
    di = fptosi d as i64
    !d
    dp = ptr_add dbp, di
    !di
    ch = load dp+0 as u8
    !dp
    pos = load pos_slot+0 as u64
    np = sub pos, 1
    !pos
    store pos_slot+0, np as u64
    bp = ptr_add buf, np
    !np
    store bp+0, ch as u8
    !bp
    !ch
    store ip_slot+0, qt as f64
    !qt
    jmp L_IL
L_IDONE:
    pos = load pos_slot+0 as u64
    cnt = sub 1200, pos
    bp2 = ptr_add buf, pos
    !pos
    intS = call @__ts_str_const(bp2, cnt)
    !bp2
    !cnt
    frv = load fr_slot+0 as f64
    isfr = fcmp_gt frv, 0.0
    !frv
    br isfr -> L_FRAC, L_SIGN0
L_SIGN0:
    !isfr
    store acc_slot+0, intS as ptr
    !intS
    jmp L_SIGN
L_FRAC:
    !isfr
    dotS = call @__ts_str_const(&TSC_DOT_S, 1)
    store acc_slot+0, dotS as ptr
    !dotS
    jmp L_FL
L_FL:
    frv2 = load fr_slot+0 as f64
    done2 = fcmp_eq frv2, 0.0
    br done2 -> L_FDONE0, L_FLC
L_FDONE0:
    !done2
    !frv2
    jmp L_FDONE
L_FLC:
    cntv = load cnt_slot+0 as i64
    maxed = sge cntv, 64
    !cntv
    br maxed -> L_FDONE1, L_FB
L_FDONE1:
    !maxed
    !done2
    !frv2
    jmp L_FDONE
L_FB:
    !maxed
    !done2
    prod = fmul frv2, rf
    !frv2
    d = call @__ts_trunc(prod)
    nf = fsub prod, d
    !prod
    store fr_slot+0, nf as f64
    !nf
    di = fptosi d as i64
    !d
    dp = ptr_add dbp, di
    !di
    chs = call @__ts_str_const(dp, 1)
    !dp
    acc = load acc_slot+0 as ptr
    na = call @__ts_str_concat(acc, chs)
    !acc
    !chs
    store acc_slot+0, na as ptr
    !na
    c0 = load cnt_slot+0 as i64
    nc = add c0, 1
    !c0
    store cnt_slot+0, nc as i64
    !nc
    jmp L_FL
L_FDONE:
    acc2 = load acc_slot+0 as ptr
    full = call @__ts_str_concat(intS, acc2)
    !intS
    !acc2
    store acc_slot+0, full as ptr
    !full
    jmp L_SIGN
L_SIGN:
    br neg -> L_NEGP, L_RET
L_NEGP:
    !neg
    dash = call @__ts_str_const(&TSC_DASH_S, 1)
    cur = load acc_slot+0 as ptr
    out = call @__ts_str_concat(dash, cur)
    !dash
    !cur
    !radix
    !rf
    !dbp
    return out
L_RET:
    !neg
    out2 = load acc_slot+0 as ptr
    !radix
    !rf
    !dbp
    return out2

@__ts_json_too_deep() -> ptr:
L_ENTRY:
    panic(66015)

@__ts_str_num_class(s: ptr) -> i64:
L_ENTRY:
    n = load s+0 as u64
    body = ptr_add s, 8
    lo_slot = stack_alloc 8
    store lo_slot+0, 0 as u64
    hi_slot = stack_alloc 8
    store hi_slot+0, n as u64
    !n
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    any_slot = stack_alloc 8
    store any_slot+0, 0 as i64
    m_slot = stack_alloc 8
    store m_slot+0, 0 as i64
    k_slot = stack_alloc 8
    store k_slot+0, 0 as u64
    dv_slot = stack_alloc 8
    store dv_slot+0, 0 as u64
    mode_slot = stack_alloc 8
    store mode_slot+0, 0 as i64
    jmp L_T1
L_T1:
    lo = load lo_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge lo, hi
    br ge -> L_EMPTY, L_T1C
L_EMPTY:
    !ge
    !lo
    !hi
    !body
    !s
    return 0
L_T1C:
    !ge
    !hi
    p = ptr_add body, lo
    ch = load p+0 as u8
    !p
    w1 = eq ch, 32
    w2 = eq ch, 9
    o1 = or w1, w2
    !w1
    !w2
    w3 = eq ch, 10
    o2 = or o1, w3
    !o1
    !w3
    w4 = eq ch, 11
    o3 = or o2, w4
    !o2
    !w4
    w5 = eq ch, 12
    o4 = or o3, w5
    !o3
    !w5
    w6 = eq ch, 13
    o5 = or o4, w6
    !o4
    !w6
    br o5 -> L_T1N, L_T2A
L_T1N:
    !o5
    !ch
    ni = add lo, 1
    !lo
    store lo_slot+0, ni as u64
    !ni
    jmp L_T1
L_T2A:
    !o5
    !ch
    !lo
    jmp L_T2
L_T2:
    hi = load hi_slot+0 as u64
    lo = load lo_slot+0 as u64
    hm1 = sub hi, 1
    eqv = eq hm1, lo
    !lo
    br eqv -> L_MAIN0, L_T2C
L_MAIN0:
    !eqv
    !hm1
    !hi
    jmp L_MAIN
L_T2C:
    !eqv
    p = ptr_add body, hm1
    ch = load p+0 as u8
    !p
    w1 = eq ch, 32
    w2 = eq ch, 9
    o1 = or w1, w2
    !w1
    !w2
    w3 = eq ch, 10
    o2 = or o1, w3
    !o1
    !w3
    w4 = eq ch, 11
    o3 = or o2, w4
    !o2
    !w4
    w5 = eq ch, 12
    o4 = or o3, w5
    !o3
    !w5
    w6 = eq ch, 13
    o5 = or o4, w6
    !o4
    !w6
    br o5 -> L_T2N, L_MAIN1
L_T2N:
    !o5
    !ch
    store hi_slot+0, hm1 as u64
    !hm1
    !hi
    jmp L_T2
L_MAIN1:
    !o5
    !ch
    !hm1
    !hi
    jmp L_MAIN
L_MAIN:
    lo = load lo_slot+0 as u64
    store i_slot+0, lo as u64
    !lo
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_NAN1, L_SGC
L_NAN1:
    !ge
    !i
    !hi
    !body
    !s
    return 1
L_SGC:
    !ge
    !hi
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    ismn = eq ch, 45
    br ismn -> L_SGN, L_SM2
L_SGN:
    !ismn
    !ch
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_CHK1
L_SM2:
    ispl = eq ch, 43
    !ismn
    br ispl -> L_SGN2, L_CHK0
L_SGN2:
    !ispl
    !ch
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_CHK1
L_CHK0:
    !ispl
    !ch
    !i
    jmp L_CHK1
L_CHK1:
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_NAN1, L_INFCHK
L_INFCHK:
    !ge
    rem = sub hi, i
    !hi
    is8 = eq rem, 8
    !rem
    br is8 -> L_INFC, L_PFXT
L_PFXT:
    !is8
    jmp L_PFX
L_INFC:
    !is8
    ibp = &TSC_INF_S
    store m_slot+0, 1 as i64
    store k_slot+0, 0 as u64
    jmp L_ILOOP
L_ILOOP:
    k = load k_slot+0 as u64
    morek = ult k, 8
    br morek -> L_ICHK, L_IDONE
L_ICHK:
    !morek
    idx = add i, k
    p = ptr_add body, idx
    !idx
    a = load p+0 as u8
    !p
    q = ptr_add ibp, k
    b = load q+0 as u8
    !q
    eqv = eq a, b
    !a
    !b
    ez = zext eqv as i64
    !eqv
    m0 = load m_slot+0 as i64
    m1 = and m0, ez
    !m0
    !ez
    store m_slot+0, m1 as i64
    !m1
    nk = add k, 1
    store k_slot+0, nk as u64
    !nk
    !k
    jmp L_ILOOP
L_IDONE:
    !morek
    !k
    !ibp
    m = load m_slot+0 as i64
    ism = eq m, 1
    !m
    br ism -> L_ISNUM, L_PFX0
L_ISNUM:
    !ism
    !i
    !body
    !s
    return 2
L_PFX0:
    !ism
    jmp L_PFX
L_PFX:
    !i
    i2 = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    i1 = add i2, 1
    ok = ult i1, hi
    br ok -> L_PFXC, L_DEC0B
L_DEC0B:
    !ok
    !hi
    !i1
    !i2
    jmp L_DEC
L_PFXC:
    !ok
    !hi
    p = ptr_add body, i2
    c0 = load p+0 as u8
    !p
    is0 = eq c0, 48
    br is0 -> L_PFXD, L_DEC0
L_DEC0:
    !is0
    !c0
    !i2
    !i1
    jmp L_DEC
L_PFXD:
    !is0
    !c0
    p2 = ptr_add body, i1
    c1 = load p2+0 as u8
    !p2
    cx = eq c1, 120
    br cx -> L_M16, L_PX2
L_M16:
    !cx
    !c1
    !i1
    !i2
    store mode_slot+0, 16 as i64
    jmp L_ADV2
L_PX2:
    cx2 = eq c1, 88
    !cx
    br cx2 -> L_M16B, L_PX3
L_M16B:
    !cx2
    !c1
    !i1
    !i2
    store mode_slot+0, 16 as i64
    jmp L_ADV2
L_PX3:
    cb = eq c1, 98
    !cx2
    br cb -> L_M2, L_PX4
L_M2:
    !cb
    !c1
    !i1
    !i2
    store mode_slot+0, 2 as i64
    jmp L_ADV2
L_PX4:
    cb2 = eq c1, 66
    !cb
    br cb2 -> L_M2B, L_PX5
L_M2B:
    !cb2
    !c1
    !i1
    !i2
    store mode_slot+0, 2 as i64
    jmp L_ADV2
L_PX5:
    co = eq c1, 111
    !cb2
    br co -> L_M8, L_PX6
L_M8:
    !co
    !c1
    !i1
    !i2
    store mode_slot+0, 8 as i64
    jmp L_ADV2
L_PX6:
    co2 = eq c1, 79
    !co
    br co2 -> L_M8B, L_DEC1
L_M8B:
    !co2
    !c1
    !i1
    !i2
    store mode_slot+0, 8 as i64
    jmp L_ADV2
L_DEC1:
    !co2
    !c1
    !i1
    !i2
    jmp L_DEC
L_ADV2:
    i3 = load i_slot+0 as u64
    ni = add i3, 2
    !i3
    store i_slot+0, ni as u64
    !ni
    i4 = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i4, hi
    !i4
    !hi
    br ge -> L_NAN2, L_RLOOPT
L_RLOOPT:
    !ge
    jmp L_RLOOP
L_NAN2:
    !ge
    !body
    !s
    return 1
L_RLOOP:
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_ISNUM2, L_RCH
L_ISNUM2:
    !ge
    !i
    !hi
    !body
    !s
    return 0
L_RCH:
    !ge
    !hi
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    d0 = sub ch, 48
    is09 = ule d0, 9
    br is09 -> L_RD09, L_RA
L_RD09:
    !is09
    dvv0 = zext d0 as u64
    !d0
    store dv_slot+0, dvv0 as u64
    !dvv0
    jmp L_RCHK
L_RA:
    da = sub ch, 97
    isa = ule da, 25
    !is09
    !d0
    br isa -> L_RDA, L_RB
L_RDA:
    !isa
    dvv = zext da as u64
    !da
    dv = add dvv, 10
    !dvv
    store dv_slot+0, dv as u64
    !dv
    jmp L_RCHK
L_RB:
    dA = sub ch, 65
    isA = ule dA, 25
    !isa
    !da
    br isA -> L_RDB, L_NAN3
L_RDB:
    !isA
    dvv2 = zext dA as u64
    !dA
    dv2 = add dvv2, 10
    !dvv2
    store dv_slot+0, dv2 as u64
    !dv2
    jmp L_RCHK
L_NAN3:
    !isA
    !dA
    !ch
    !i
    !body
    !s
    return 1
L_RCHK:
    mode = load mode_slot+0 as i64
    dvv3 = load dv_slot+0 as u64
    dvi = sext dvv3 as i64
    !dvv3
    bad = sge dvi, mode
    !mode
    !dvi
    br bad -> L_NAN4, L_RNEXT
L_NAN4:
    !bad
    !ch
    !i
    !body
    !s
    return 1
L_RNEXT:
    !bad
    !ch
    ni = add i, 1
    !i
    store i_slot+0, ni as u64
    !ni
    jmp L_RLOOP
L_DEC:
    store any_slot+0, 0 as i64
    jmp L_DINT
L_DINT:
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_DDOTT, L_DICH
L_DDOTT:
    !ge
    !i
    !hi
    jmp L_DDOT
L_DICH:
    !ge
    !hi
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    dig = sub ch, 48
    isd = ule dig, 9
    !dig
    br isd -> L_DIDIG, L_DDOT2
L_DIDIG:
    !isd
    !ch
    store any_slot+0, 1 as i64
    ni = add i, 1
    !i
    store i_slot+0, ni as u64
    !ni
    jmp L_DINT
L_DDOT2:
    !isd
    !ch
    !i
    jmp L_DDOT
L_DDOT:
    i2 = load i_slot+0 as u64
    hi2 = load hi_slot+0 as u64
    lt = ult i2, hi2
    !hi2
    br lt -> L_DDCH, L_DEXPT
L_DEXPT:
    !lt
    !i2
    jmp L_DEXP2
L_DDCH:
    !lt
    p = ptr_add body, i2
    ch = load p+0 as u8
    !p
    isdot = eq ch, 46
    !ch
    br isdot -> L_DFRAC0, L_DEXP1
L_DFRAC0:
    !isdot
    ni = add i2, 1
    !i2
    store i_slot+0, ni as u64
    !ni
    jmp L_DFRAC
L_DEXP1:
    !isdot
    !i2
    jmp L_DEXP2
L_DFRAC:
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_DEXP3, L_DFCH
L_DFCH:
    !ge
    !hi
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    dig = sub ch, 48
    isd = ule dig, 9
    !dig
    br isd -> L_DFDIG, L_DEXP4
L_DFDIG:
    !isd
    !ch
    store any_slot+0, 1 as i64
    ni = add i, 1
    !i
    store i_slot+0, ni as u64
    !ni
    jmp L_DFRAC
L_DEXP4:
    !isd
    !ch
    !i
    jmp L_DEXP2
L_DEXP3:
    !ge
    !i
    !hi
    jmp L_DEXP2
L_DEXP2:
    any = load any_slot+0 as i64
    isa = eq any, 0
    !any
    br isa -> L_NAN5, L_DEXPC
L_NAN5:
    !isa
    !body
    !s
    return 1
L_DEXPC:
    !isa
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_ISNUM3, L_DECH
L_ISNUM3:
    !ge
    !i
    !hi
    !body
    !s
    return 0
L_DECH:
    !ge
    !hi
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    e1 = eq ch, 101
    br e1 -> L_DEDO, L_DE2
L_DE2:
    e2 = eq ch, 69
    !e1
    br e2 -> L_DEDO2, L_NAN6
L_DEDO:
    !e1
    jmp L_DEDO3
L_DEDO2:
    !e2
    jmp L_DEDO3
L_NAN6:
    !e2
    !ch
    !i
    !body
    !s
    return 1
L_DEDO3:
    !ch
    ni = add i, 1
    !i
    store i_slot+0, ni as u64
    !ni
    store any_slot+0, 0 as i64
    i2 = load i_slot+0 as u64
    hi2 = load hi_slot+0 as u64
    lt = ult i2, hi2
    !hi2
    br lt -> L_DESG, L_NAN7
L_NAN7:
    !lt
    !i2
    !body
    !s
    return 1
L_DESG:
    !lt
    p = ptr_add body, i2
    ch = load p+0 as u8
    !p
    sm = eq ch, 45
    br sm -> L_DESN, L_DESM
L_DESN:
    !sm
    !ch
    ni = add i2, 1
    !i2
    store i_slot+0, ni as u64
    !ni
    jmp L_DELOOP
L_DESM:
    sp = eq ch, 43
    !sm
    br sp -> L_DESP, L_DENO
L_DESP:
    !sp
    !ch
    ni = add i2, 1
    !i2
    store i_slot+0, ni as u64
    !ni
    jmp L_DELOOP
L_DENO:
    !sp
    !ch
    !i2
    jmp L_DELOOP
L_DELOOP:
    i = load i_slot+0 as u64
    hi = load hi_slot+0 as u64
    ge = uge i, hi
    br ge -> L_DEF, L_DELCH
L_DELCH:
    !ge
    !hi
    p = ptr_add body, i
    ch = load p+0 as u8
    !p
    dig = sub ch, 48
    isd = ule dig, 9
    !dig
    br isd -> L_DELDIG, L_NAN8
L_DELDIG:
    !isd
    !ch
    store any_slot+0, 1 as i64
    ni = add i, 1
    !i
    store i_slot+0, ni as u64
    !ni
    jmp L_DELOOP
L_NAN8:
    !isd
    !ch
    !i
    !body
    !s
    return 1
L_DEF:
    !ge
    !i
    !hi
    any = load any_slot+0 as i64
    isa = eq any, 0
    !any
    br isa -> L_NAN9, L_ISNUM4
L_NAN9:
    !isa
    !body
    !s
    return 1
L_ISNUM4:
    !isa
    !body
    !s
    return 0

@__ts_i64_str(iv: i64) -> ptr:
L_ENTRY:
    mag_slot = stack_alloc 8
    cnt_slot = stack_alloc 8
    pos_slot = stack_alloc 8
    out_slot = stack_alloc 8
    tmp_slot = stack_alloc 8
    neg_slot = stack_alloc 8
    minv = bitcast 9223372036854775808 as i64
    ismin = eq iv, minv
    !minv
    br ismin -> L_MIN, L_NORM
L_MIN:
    !ismin
    !iv
    s = call @__ts_str_const(&TSC_INT64MIN_S, 20)
    return s
L_NORM:
    !ismin
    neg = slt iv, 0
    br neg -> L_NEG, L_POS
L_NEG:
    !neg
    mag = sub 0, iv
    !iv
    store mag_slot+0, mag as i64
    !mag
    store neg_slot+0, 1 as i64
    jmp L_CNT
L_POS:
    !neg
    store mag_slot+0, iv as i64
    !iv
    store neg_slot+0, 0 as i64
    jmp L_CNT
L_CNT:
    t0 = load mag_slot+0 as i64
    store tmp_slot+0, t0 as i64
    !t0
    store cnt_slot+0, 1 as i64
    jmp L_CNTL
L_CNTL:
    t = load tmp_slot+0 as i64
    ge10 = sge t, 10
    br ge10 -> L_CNTB, L_MK
L_CNTB:
    !ge10
    nt = sdiv t, 10
    !t
    store tmp_slot+0, nt as i64
    !nt
    cv = load cnt_slot+0 as i64
    nc = add cv, 1
    !cv
    store cnt_slot+0, nc as i64
    !nc
    jmp L_CNTL
L_MK:
    !ge10
    !t
    cnt = load cnt_slot+0 as i64
    ng = load neg_slot+0 as i64
    tot = add cnt, ng
    !cnt
    !ng
    store pos_slot+0, tot as i64
    sz = add tot, 8
    !tot
    out = alloc sz
    !sz
    store out_slot+0, out as ptr
    tot2 = load pos_slot+0 as i64
    store out+0, tot2 as u64
    !tot2
    !out
    m = load mag_slot+0 as i64
    store tmp_slot+0, m as i64
    !m
    jmp L_WR
L_WR:
    p = load pos_slot+0 as i64
    ng2 = load neg_slot+0 as i64
    more = sgt p, ng2
    !ng2
    br more -> L_WRB, L_SIGN
L_WRB:
    !more
    t2 = load tmp_slot+0 as i64
    d = srem t2, 10
    nt2 = sdiv t2, 10
    !t2
    store tmp_slot+0, nt2 as i64
    !nt2
    np = sub p, 1
    store pos_slot+0, np as i64
    o = load out_slot+0 as ptr
    ob = ptr_add o, 8
    !o
    dst = ptr_add ob, np
    !ob
    !np
    byte = add d, 48
    !d
    store dst+0, byte as u8
    !dst
    !byte
    !p
    jmp L_WR
L_SIGN:
    !more
    !p
    ng3 = load neg_slot+0 as i64
    isn = ne ng3, 0
    !ng3
    br isn -> L_SIGNB, L_RETP
L_RETP:
    !isn
    jmp L_RET
L_SIGNB:
    !isn
    o2 = load out_slot+0 as ptr
    ob2 = ptr_add o2, 8
    !o2
    store ob2+0, 45 as u8
    !ob2
    jmp L_RET
L_RET:
    o3 = load out_slot+0 as ptr
    return o3

@__ts_eprint_str(s: ptr) -> void:
L_ENTRY:
    n = load s+0 as u64
    body = ptr_add s, 8
    h = call @sa_io_stderr()
    w = call @sa_io_write_all(h, &body, n)
    !w
    !h
    !body
    !n
    !s
    return

@__ts_eprint_num(v: f64) -> void:
L_ENTRY:
    s = call @__ts_num_str(v)
    !v
    call @__ts_eprint_str(s)
    !s
    return

@__ts_eprint_const(cptr: ptr, len: u64) -> void:
L_ENTRY:
    h = call @sa_io_stderr()
    w = call @sa_io_write_all(h, &cptr, len)
    !w
    !h
    !cptr
    !len
    return

@__ts_eprint_bool(b: i64) -> void:
L_ENTRY:
    t = ne b, 0
    br t -> L_T, L_F
L_T:
    !t
    !b
    call @__ts_eprint_const(&TSC_TRUE_S, 4)
    return
L_F:
    !t
    !b
    call @__ts_eprint_const(&TSC_FALSE_S, 5)
    return

@__ts_date_break(ms: f64, out: ptr) -> void:
L_ENTRY:
    days_slot = stack_alloc 8
    rem_slot = stack_alloc 8
    era_slot = stack_alloc 8
    doe_slot = stack_alloc 8
    ok = fcmp_eq ms, ms
    br ok -> L_GO, L_BAD
L_BAD:
    !ok
    store out+0, 0 as i64
    store out+8, 0 as i64
    store out+16, 0 as i64
    store out+24, 0 as i64
    store out+32, 0 as i64
    store out+40, 0 as i64
    store out+48, 0 as i64
    store out+56, 0 as i64
    store out+64, 0 as i64
    !ms
    !out
    return
L_GO:
    !ok
    store out+0, 1 as i64
    t = fptosi ms as i64
    !ms
    d0 = sdiv t, 86400000
    r0 = srem t, 86400000
    !t
    neg = slt r0, 0
    br neg -> L_ADJ, L_OKK
L_ADJ:
    !neg
    r1 = add r0, 86400000
    store rem_slot+0, r1 as u64
    !r1
    d1 = sub d0, 1
    store days_slot+0, d1 as u64
    !d1
    !r0
    !d0
    jmp L_TIME
L_OKK:
    !neg
    store rem_slot+0, r0 as u64
    !r0
    store days_slot+0, d0 as u64
    !d0
    jmp L_TIME
L_TIME:
    rem = load rem_slot+0 as u64
    hh = sdiv rem, 3600000
    store out+40, hh as i64
    !hh
    q1 = srem rem, 3600000
    !rem
    mm = sdiv q1, 60000
    store out+48, mm as i64
    !mm
    q2 = srem q1, 60000
    !q1
    ss = sdiv q2, 1000
    store out+56, ss as i64
    !ss
    ms3 = srem q2, 1000
    store out+64, ms3 as i64
    !ms3
    !q2
    days = load days_slot+0 as u64
    w0 = add days, 4
    !days
    wd0 = srem w0, 7
    !w0
    wneg = slt wd0, 0
    br wneg -> L_WA, L_WB
L_WA:
    !wneg
    wd1 = add wd0, 7
    store out+32, wd1 as i64
    !wd1
    !wd0
    jmp L_CIV
L_WB:
    !wneg
    store out+32, wd0 as i64
    !wd0
    jmp L_CIV
L_CIV:
    days2 = load days_slot+0 as u64
    z = add days2, 719468
    !days2
    e0 = sdiv z, 146097
    er = srem z, 146097
    eneg = slt er, 0
    br eneg -> L_EA, L_EB
L_EA:
    !eneg
    e1 = sub e0, 1
    store era_slot+0, e1 as u64
    !e1
    !e0
    de1 = add er, 146097
    store doe_slot+0, de1 as u64
    !de1
    !er
    !z
    jmp L_YOE
L_EB:
    !eneg
    store era_slot+0, e0 as u64
    !e0
    store doe_slot+0, er as u64
    !er
    !z
    jmp L_YOE
L_YOE:
    doe = load doe_slot+0 as u64
    t1 = sdiv doe, 1460
    t2 = sdiv doe, 36524
    t3 = sdiv doe, 146096
    y0 = sub doe, t1
    !t1
    y1 = add y0, t2
    !y0
    !t2
    y2 = sub y1, t3
    !y1
    !t3
    yoe = sdiv y2, 365
    !y2
    era = load era_slot+0 as u64
    em = mul era, 400
    !era
    yv = add yoe, em
    !em
    a1 = mul yoe, 365
    a2 = sdiv yoe, 4
    a3 = sdiv yoe, 100
    !yoe
    doy0 = sub doe, a1
    !a1
    !doe
    doy1 = sub doy0, a2
    !doy0
    !a2
    doy = add doy1, a3
    !doy1
    !a3
    b1 = mul doy, 5
    b2 = add b1, 2
    !b1
    mp = sdiv b2, 153
    !b2
    c1 = mul mp, 153
    c2 = add c1, 2
    !c1
    c3 = sdiv c2, 5
    !c2
    dd0 = sub doy, c3
    !doy
    !c3
    dd = add dd0, 1
    !dd0
    store out+24, dd as i64
    !dd
    lt10 = slt mp, 10
    br lt10 -> L_M1, L_M2
L_M1:
    !lt10
    mv = add mp, 3
    !mp
    m0a = sub mv, 1
    !mv
    store out+16, m0a as i64
    !m0a
    jmp L_YF
L_M2:
    !lt10
    mv = sub mp, 9
    !mp
    m0a = sub mv, 1
    !mv
    store out+16, m0a as i64
    !m0a
    jmp L_YF
L_YF:
    mov = load out+16 as i64
    le1 = sle mov, 1
    !mov
    br le1 -> L_Y1, L_Y0
L_Y1:
    !le1
    y3 = add yv, 1
    store out+8, y3 as i64
    !y3
    !yv
    !out
    return
L_Y0:
    !le1
    store out+8, yv as i64
    !yv
    !out
    return

@__ts_date_compose(y: i64, mo: i64, d: i64, h: i64, mi: i64, s: i64, mss: i64, adj: i64) -> f64:
L_ENTRY:
    y_slot = stack_alloc 8
    yy_slot = stack_alloc 8
    mm_slot = stack_alloc 8
    ya_slot = stack_alloc 8
    era_slot = stack_alloc 8
    adjn = ne adj, 0
    br adjn -> L_A1, L_A0
L_A1:
    !adjn
    !adj
    ge0 = sge y, 0
    le99 = sle y, 99
    both = and ge0, le99
    !ge0
    !le99
    br both -> L_A2, L_A3
L_A2:
    !both
    y2 = add y, 1900
    !y
    store y_slot+0, y2 as u64
    !y2
    jmp L_NORM
L_A3:
    !both
    store y_slot+0, y as u64
    !y
    jmp L_NORM
L_A0:
    !adjn
    !adj
    store y_slot+0, y as u64
    !y
    jmp L_NORM
L_NORM:
    yv = load y_slot+0 as u64
    tm = mul yv, 12
    !yv
    tm2 = add tm, mo
    !tm
    !mo
    q0 = sdiv tm2, 12
    r0 = srem tm2, 12
    !tm2
    neg = slt r0, 0
    br neg -> L_MADJ, L_MOK
L_MADJ:
    !neg
    yy1 = sub q0, 1
    store yy_slot+0, yy1 as u64
    !yy1
    !q0
    mm1 = add r0, 12
    store mm_slot+0, mm1 as u64
    !mm1
    !r0
    jmp L_YADJ
L_MOK:
    !neg
    store yy_slot+0, q0 as u64
    !q0
    store mm_slot+0, r0 as u64
    !r0
    jmp L_YADJ
L_YADJ:
    yy = load yy_slot+0 as u64
    mm0 = load mm_slot+0 as u64
    le1 = sle mm0, 1
    br le1 -> L_YA, L_YB
L_YA:
    !le1
    ya1 = sub yy, 1
    store ya_slot+0, ya1 as u64
    !ya1
    !yy
    !mm0
    jmp L_ERA
L_YB:
    !le1
    store ya_slot+0, yy as u64
    !yy
    !mm0
    jmp L_ERA
L_ERA:
    ya = load ya_slot+0 as u64
    e0 = sdiv ya, 400
    er = srem ya, 400
    eneg = slt er, 0
    br eneg -> L_EA, L_EB
L_EA:
    !eneg
    e1 = sub e0, 1
    store era_slot+0, e1 as u64
    !e1
    !e0
    !er
    !ya
    jmp L_DOE
L_EB:
    !eneg
    store era_slot+0, e0 as u64
    !e0
    !er
    !ya
    jmp L_DOE
L_DOE:
    era = load era_slot+0 as u64
    ya2 = load ya_slot+0 as u64
    em = mul era, 400
    yoe = sub ya2, em
    !ya2
    !em
    mm0b = load mm_slot+0 as u64
    gt1 = sgt mm0b, 1
    br gt1 -> L_MP1, L_MP2
L_MP1:
    !gt1
    mp1 = sub mm0b, 2
    !mm0b
    jmp L_MP3
L_MP2:
    !gt1
    mp1 = add mm0b, 10
    !mm0b
    jmp L_MP3
L_MP3:
    p1 = mul mp1, 153
    !mp1
    p2 = add p1, 2
    !p1
    p3 = sdiv p2, 5
    !p2
    dm1 = sub d, 1
    !d
    doy = add p3, dm1
    !p3
    !dm1
    q1 = mul yoe, 365
    q2 = sdiv yoe, 4
    q3 = sdiv yoe, 100
    doe0 = add q1, q2
    !q1
    !q2
    doe1 = sub doe0, q3
    !doe0
    !q3
    doe = add doe1, doy
    !doe1
    !doy
    !yoe
    em2 = mul era, 146097
    !era
    days0 = add em2, doe
    !em2
    !doe
    days = sub days0, 719468
    !days0
    dms = mul days, 86400000
    !days
    t1 = mul h, 60
    !h
    t2 = add t1, mi
    !t1
    !mi
    t3 = mul t2, 60
    !t2
    t4 = add t3, s
    !t3
    !s
    t5 = mul t4, 1000
    !t4
    t6 = add t5, mss
    !t5
    !mss
    tot = add dms, t6
    !dms
    !t6
    out = sitofp tot as f64
    !tot
    return out

@__ts_rd2(b: ptr, n: u64, i: i64, out: ptr) -> i64:
L_ENTRY:
    i_slot = stack_alloc 8
    store out+0, 0 as i64
    store out+8, 0 as i64
    store i_slot+0, i as u64
    !i
    jmp L_C
L_C:
    i2 = load i_slot+0 as u64
    more = ult i2, n
    br more -> L_C2, L_X1
L_X1:
    !more
    !i2
    jmp L_DONE
L_C2:
    !more
    cnt = load out+8 as i64
    lt2 = slt cnt, 2
    !cnt
    br lt2 -> L_B, L_X2
L_X2:
    !lt2
    !i2
    jmp L_DONE
L_B:
    !lt2
    p = ptr_add b, i2
    c = load p+0 as u8
    !p
    isd1 = sge c, 48
    br isd1 -> L_D1, L_X3
L_X3:
    !isd1
    !c
    !i2
    jmp L_DONE
L_D1:
    !isd1
    isd2 = sle c, 57
    br isd2 -> L_DIG, L_X4
L_X4:
    !isd2
    !c
    !i2
    jmp L_DONE
L_DIG:
    !isd2
    dig = sub c, 48
    !c
    du = zext dig as u64
    !dig
    v = load out+0 as i64
    t = mul v, 10
    !v
    nv = add t, du
    !t
    !du
    store out+0, nv as i64
    !nv
    cnt2 = load out+8 as i64
    nc = add cnt2, 1
    !cnt2
    store out+8, nc as i64
    !nc
    ni = add i2, 1
    store i_slot+0, ni as u64
    !ni
    !i2
    jmp L_C
L_DONE:
    cnt3 = load out+8 as i64
    isz = eq cnt3, 0
    !cnt3
    br isz -> L_FAIL, L_OK
L_FAIL:
    !isz
    !b
    !n
    !out
    return -1
L_OK:
    !isz
    ri = load i_slot+0 as u64
    !b
    !n
    !out
    return ri

@__ts_rdfrac(b: ptr, n: u64, i: i64, out: ptr) -> i64:
L_ENTRY:
    i_slot = stack_alloc 8
    c3_slot = stack_alloc 8
    store out+0, 0 as i64
    store out+8, 0 as i64
    store i_slot+0, i as u64
    !i
    store c3_slot+0, 0 as i64
    jmp L_C
L_C:
    i2 = load i_slot+0 as u64
    more = ult i2, n
    br more -> L_B, L_X1
L_X1:
    !more
    !i2
    jmp L_DONE
L_B:
    !more
    p = ptr_add b, i2
    c = load p+0 as u8
    !p
    isd1 = sge c, 48
    br isd1 -> L_D1, L_X2
L_X2:
    !isd1
    !c
    !i2
    jmp L_DONE
L_D1:
    !isd1
    isd2 = sle c, 57
    br isd2 -> L_DIG, L_X3
L_X3:
    !isd2
    !c
    !i2
    jmp L_DONE
L_DIG:
    !isd2
    dig = sub c, 48
    !c
    du = zext dig as u64
    !dig
    c3 = load c3_slot+0 as i64
    lt3 = slt c3, 3
    !c3
    br lt3 -> L_USE, L_SKIP
L_USE:
    !lt3
    v = load out+0 as i64
    t = mul v, 10
    !v
    nv = add t, du
    !t
    store out+0, nv as i64
    !nv
    c3b = load c3_slot+0 as i64
    nc3 = add c3b, 1
    !c3b
    store c3_slot+0, nc3 as i64
    !nc3
    jmp L_ADV
L_SKIP:
    !lt3
    jmp L_ADV
L_ADV:
    !du
    tot = load out+8 as i64
    nt = add tot, 1
    !tot
    store out+8, nt as i64
    !nt
    ni = add i2, 1
    store i_slot+0, ni as u64
    !ni
    !i2
    jmp L_C
L_DONE:
    tot2 = load out+8 as i64
    isz = eq tot2, 0
    !tot2
    br isz -> L_FAIL, L_SCALE
L_FAIL:
    !isz
    !b
    !n
    !out
    return -1
L_SCALE:
    !isz
    c3f = load c3_slot+0 as i64
    is1 = eq c3f, 1
    !c3f
    br is1 -> L_S1, L_S2C
L_S1:
    !is1
    v1 = load out+0 as i64
    sv = mul v1, 100
    !v1
    store out+0, sv as i64
    !sv
    jmp L_OK
L_S2C:
    !is1
    c3g = load c3_slot+0 as i64
    is2 = eq c3g, 2
    !c3g
    br is2 -> L_S2, L_X4
L_X4:
    !is2
    jmp L_OK
L_S2:
    !is2
    v2 = load out+0 as i64
    sv2 = mul v2, 10
    !v2
    store out+0, sv2 as i64
    !sv2
    jmp L_OK
L_OK:
    ri = load i_slot+0 as u64
    !b
    !n
    !out
    return ri

@__ts_date_parse(s: ptr) -> f64:
L_ENTRY:
    i_slot = stack_alloc 8
    f_slot = stack_alloc 16
    y_slot = stack_alloc 8
    mo_slot = stack_alloc 8
    d_slot = stack_alloc 8
    hh_slot = stack_alloc 8
    mm_slot = stack_alloc 8
    ss_slot = stack_alloc 8
    ms_slot = stack_alloc 8
    off_slot = stack_alloc 8
    dim_slot = stack_alloc 8
    oh_slot = stack_alloc 8
    om_slot = stack_alloc 8
    n = load s+0 as u64
    b = ptr_add s, 8
    store i_slot+0, 0 as u64
    store mo_slot+0, 1 as i64
    store d_slot+0, 1 as i64
    store hh_slot+0, 0 as i64
    store mm_slot+0, 0 as i64
    store ss_slot+0, 0 as i64
    store ms_slot+0, 0 as i64
    store off_slot+0, 0 as i64
    i0 = load i_slot+0 as u64
    ni = call @__ts_rd2(b, n, i0, f_slot)
    !i0
    store i_slot+0, ni as u64
    bad = slt ni, 0
    !ni
    br bad -> L_N1, L_Y2
L_N1:
    !bad
    jmp L_NAN
L_Y2:
    !bad
    yh = load f_slot+0 as i64
    store y_slot+0, yh as i64
    !yh
    c1 = load f_slot+8 as i64
    nc1 = ne c1, 2
    !c1
    br nc1 -> L_N2, L_Y3
L_N2:
    !nc1
    jmp L_NAN
L_Y3:
    !nc1
    i1 = load i_slot+0 as u64
    ni2 = call @__ts_rd2(b, n, i1, f_slot)
    !i1
    store i_slot+0, ni2 as u64
    bad2 = slt ni2, 0
    !ni2
    br bad2 -> L_N3, L_Y4
L_N3:
    !bad2
    jmp L_NAN
L_Y4:
    !bad2
    c2 = load f_slot+8 as i64
    nc2 = ne c2, 2
    !c2
    br nc2 -> L_N4, L_Y5
L_N4:
    !nc2
    jmp L_NAN
L_Y5:
    !nc2
    yh2 = load y_slot+0 as i64
    yl = load f_slot+0 as i64
    yt = mul yh2, 100
    !yh2
    yv = add yt, yl
    !yt
    !yl
    store y_slot+0, yv as i64
    !yv
    i2 = load i_slot+0 as u64
    done = uge i2, n
    br done -> L_F1, L_SEP1
L_F1:
    !done
    !i2
    jmp L_FIN
L_SEP1:
    !done
    p = ptr_add b, i2
    c = load p+0 as u8
    !p
    isc = eq c, 45
    !c
    br isc -> L_SEP1B, L_N5
L_N5:
    !isc
    !i2
    jmp L_NAN
L_SEP1B:
    !isc
    ni3 = add i2, 1
    !i2
    store i_slot+0, ni3 as u64
    !ni3
    i3 = load i_slot+0 as u64
    ni4 = call @__ts_rd2(b, n, i3, f_slot)
    !i3
    store i_slot+0, ni4 as u64
    bad3 = slt ni4, 0
    !ni4
    br bad3 -> L_N6, L_MO1
L_N6:
    !bad3
    jmp L_NAN
L_MO1:
    !bad3
    mv = load f_slot+0 as i64
    store mo_slot+0, mv as i64
    lo = slt mv, 1
    hi = sgt mv, 12
    !mv
    either = or lo, hi
    !lo
    !hi
    br either -> L_N7, L_MO2
L_N7:
    !either
    jmp L_NAN
L_MO2:
    !either
    i4 = load i_slot+0 as u64
    done2 = uge i4, n
    br done2 -> L_F2, L_SEP2
L_F2:
    !done2
    !i4
    jmp L_FIN
L_SEP2:
    !done2
    p2 = ptr_add b, i4
    c2b = load p2+0 as u8
    !p2
    isc2 = eq c2b, 45
    !c2b
    br isc2 -> L_SEP2B, L_N8
L_N8:
    !isc2
    !i4
    jmp L_NAN
L_SEP2B:
    !isc2
    ni5 = add i4, 1
    !i4
    store i_slot+0, ni5 as u64
    !ni5
    i5 = load i_slot+0 as u64
    ni6 = call @__ts_rd2(b, n, i5, f_slot)
    !i5
    store i_slot+0, ni6 as u64
    bad4 = slt ni6, 0
    !ni6
    br bad4 -> L_N9, L_D1
L_N9:
    !bad4
    jmp L_NAN
L_D1:
    !bad4
    dv = load f_slot+0 as i64
    store d_slot+0, dv as i64
    dlo = slt dv, 1
    dhi = sgt dv, 31
    !dv
    deither = or dlo, dhi
    !dlo
    !dhi
    br deither -> L_N10, L_DIM
L_N10:
    !deither
    jmp L_NAN
L_DIM:
    !deither
    jmp L_D2
L_D2:
    i6 = load i_slot+0 as u64
    done3 = uge i6, n
    br done3 -> L_F3, L_T1
L_F3:
    !done3
    !i6
    jmp L_FIN
L_T1:
    !done3
    p3 = ptr_add b, i6
    c3 = load p3+0 as u8
    !p3
    isT = eq c3, 84
    isSP = eq c3, 32
    !c3
    eith = or isT, isSP
    !isT
    !isSP
    br eith -> L_T2, L_N12
L_N12:
    !eith
    !i6
    jmp L_NAN
L_T2:
    !eith
    ni7 = add i6, 1
    !i6
    store i_slot+0, ni7 as u64
    !ni7
    i7 = load i_slot+0 as u64
    ni8 = call @__ts_rd2(b, n, i7, f_slot)
    !i7
    store i_slot+0, ni8 as u64
    bad5 = slt ni8, 0
    !ni8
    br bad5 -> L_N13, L_H1
L_N13:
    !bad5
    jmp L_NAN
L_H1:
    !bad5
    hv = load f_slot+0 as i64
    store hh_slot+0, hv as i64
    hhi = sgt hv, 24
    !hv
    br hhi -> L_N14, L_H2
L_N14:
    !hhi
    jmp L_NAN
L_H2:
    !hhi
    i8 = load i_slot+0 as u64
    has2 = ult i8, n
    br has2 -> L_COL1, L_N15
L_N15:
    !has2
    !i8
    jmp L_NAN
L_COL1:
    !has2
    p4 = ptr_add b, i8
    c4 = load p4+0 as u8
    !p4
    isco = eq c4, 58
    !c4
    br isco -> L_COL1B, L_N16
L_N16:
    !isco
    !i8
    jmp L_NAN
L_COL1B:
    !isco
    ni9 = add i8, 1
    !i8
    store i_slot+0, ni9 as u64
    !ni9
    i9 = load i_slot+0 as u64
    ni10 = call @__ts_rd2(b, n, i9, f_slot)
    !i9
    store i_slot+0, ni10 as u64
    bad6 = slt ni10, 0
    !ni10
    br bad6 -> L_N17, L_MI1
L_N17:
    !bad6
    jmp L_NAN
L_MI1:
    !bad6
    miv = load f_slot+0 as i64
    store mm_slot+0, miv as i64
    mhi = sgt miv, 59
    !miv
    br mhi -> L_N18, L_S1
L_N18:
    !mhi
    jmp L_NAN
L_S1:
    !mhi
    i10 = load i_slot+0 as u64
    done4 = uge i10, n
    br done4 -> L_F4, L_S2
L_F4:
    !done4
    !i10
    jmp L_FIN
L_S2:
    !done4
    p5 = ptr_add b, i10
    c5 = load p5+0 as u8
    !p5
    isco2 = eq c5, 58
    !c5
    br isco2 -> L_S3, L_FR1P
L_FR1P:
    !isco2
    !i10
    jmp L_FR1
L_S3:
    !isco2
    ni11 = add i10, 1
    !i10
    store i_slot+0, ni11 as u64
    !ni11
    i11 = load i_slot+0 as u64
    ni12 = call @__ts_rd2(b, n, i11, f_slot)
    !i11
    store i_slot+0, ni12 as u64
    bad7 = slt ni12, 0
    !ni12
    br bad7 -> L_N19, L_S4
L_N19:
    !bad7
    jmp L_NAN
L_S4:
    !bad7
    sv = load f_slot+0 as i64
    store ss_slot+0, sv as i64
    shi = sgt sv, 59
    !sv
    br shi -> L_N20, L_FR1Q
L_FR1Q:
    !shi
    jmp L_FR1
L_N20:
    !shi
    jmp L_NAN
L_FR1:
    i12 = load i_slot+0 as u64
    done5 = uge i12, n
    br done5 -> L_F5, L_FR2
L_F5:
    !done5
    !i12
    jmp L_FIN
L_FR2:
    !done5
    p6 = ptr_add b, i12
    c6 = load p6+0 as u8
    !p6
    isdot = eq c6, 46
    !c6
    br isdot -> L_FR3, L_OFF1P
L_OFF1P:
    !isdot
    !i12
    jmp L_OFF1
L_FR3:
    !isdot
    ni13 = add i12, 1
    !i12
    store i_slot+0, ni13 as u64
    !ni13
    i13 = load i_slot+0 as u64
    ni14 = call @__ts_rdfrac(b, n, i13, f_slot)
    !i13
    store i_slot+0, ni14 as u64
    bad8 = slt ni14, 0
    !ni14
    br bad8 -> L_N21, L_FR4
L_N21:
    !bad8
    jmp L_NAN
L_FR4:
    !bad8
    fsv = load f_slot+0 as i64
    store ms_slot+0, fsv as i64
    !fsv
    jmp L_OFF1
L_OFF1:
    i14 = load i_slot+0 as u64
    done6 = uge i14, n
    br done6 -> L_F6, L_OFF2
L_F6:
    !done6
    !i14
    jmp L_FIN
L_OFF2:
    !done6
    p7 = ptr_add b, i14
    c7 = load p7+0 as u8
    !p7
    isZ = eq c7, 90
    br isZ -> L_OFFZ, L_OFF3
L_OFFZ:
    !isZ
    !c7
    ni15 = add i14, 1
    !i14
    store i_slot+0, ni15 as u64
    !ni15
    i15 = load i_slot+0 as u64
    done8 = uge i15, n
    br done8 -> L_F7, L_N22
L_F7:
    !done8
    !i15
    jmp L_FIN
L_N22:
    !done8
    !i15
    jmp L_NAN
L_OFF3:
    !isZ
    isP = eq c7, 43
    isM = eq c7, 45
    !c7
    sgn = or isP, isM
    !isP
    br sgn -> L_OFF4, L_N23
L_N23:
    !sgn
    !isM
    !i14
    jmp L_NAN
L_OFF4:
    !sgn
    store off_slot+0, isM as i64
    !isM
    ni16 = add i14, 1
    !i14
    store i_slot+0, ni16 as u64
    !ni16
    i16 = load i_slot+0 as u64
    ni17 = call @__ts_rd2(b, n, i16, f_slot)
    !i16
    store i_slot+0, ni17 as u64
    bad9 = slt ni17, 0
    !ni17
    br bad9 -> L_N24, L_OFF5
L_N24:
    !bad9
    jmp L_NAN
L_OFF5:
    !bad9
    ohv = load f_slot+0 as i64
    store oh_slot+0, ohv as i64
    ohi = sgt ohv, 23
    !ohv
    br ohi -> L_N25, L_OFF6
L_N25:
    !ohi
    jmp L_NAN
L_OFF6:
    !ohi
    i17 = load i_slot+0 as u64
    has3 = ult i17, n
    br has3 -> L_OFF7, L_N26
L_N26:
    !has3
    !i17
    jmp L_NAN
L_OFF7:
    !has3
    p8 = ptr_add b, i17
    c8 = load p8+0 as u8
    !p8
    isco3 = eq c8, 58
    !c8
    br isco3 -> L_OFF8, L_N27
L_N27:
    !isco3
    !i17
    jmp L_NAN
L_OFF8:
    !isco3
    ni18 = add i17, 1
    !i17
    store i_slot+0, ni18 as u64
    !ni18
    i18 = load i_slot+0 as u64
    ni19 = call @__ts_rd2(b, n, i18, f_slot)
    !i18
    store i_slot+0, ni19 as u64
    bad10 = slt ni19, 0
    !ni19
    br bad10 -> L_N28, L_OFF9
L_N28:
    !bad10
    jmp L_NAN
L_OFF9:
    !bad10
    omv = load f_slot+0 as i64
    store om_slot+0, omv as i64
    omhi = sgt omv, 59
    !omv
    br omhi -> L_N29, L_OFF10
L_N29:
    !omhi
    jmp L_NAN
L_OFF10:
    !omhi
    i19 = load i_slot+0 as u64
    done9 = uge i19, n
    br done9 -> L_OFFCALC, L_N30
L_N30:
    !done9
    !i19
    jmp L_NAN
L_OFFCALC:
    !done9
    !i19
    oh4 = load oh_slot+0 as i64
    om4 = load om_slot+0 as i64
    t61 = mul oh4, 60
    !oh4
    offm = add t61, om4
    !t61
    !om4
    isneg = load off_slot+0 as i64
    ismn = ne isneg, 0
    !isneg
    br ismn -> L_OFFN, L_OFFPOS
L_OFFN:
    !ismn
    negv = sub 0, offm
    !offm
    store off_slot+0, negv as i64
    !negv
    jmp L_FIN
L_OFFPOS:
    !ismn
    store off_slot+0, offm as i64
    !offm
    jmp L_FIN
L_FIN:
    fy = load y_slot+0 as i64
    fmo = load mo_slot+0 as i64
    fmo0 = sub fmo, 1
    !fmo
    fd = load d_slot+0 as i64
    fh = load hh_slot+0 as i64
    fmi = load mm_slot+0 as i64
    fs = load ss_slot+0 as i64
    fms = load ms_slot+0 as i64
    h24 = eq fh, 24
    t1 = or fmi, fs
    t2 = or t1, fms
    !t1
    nz = ne t2, 0
    !t2
    bad24 = and h24, nz
    !h24
    !nz
    br bad24 -> L_N31, L_FIN2
L_N31:
    !bad24
    !fy
    !fmo0
    !fd
    !fh
    !fmi
    !fs
    !fms
    jmp L_NAN
L_FIN2:
    !bad24
    comp = call @__ts_date_compose(fy, fmo0, fd, fh, fmi, fs, fms, 0)
    !fy
    !fmo0
    !fd
    !fh
    !fmi
    !fs
    !fms
    offv = load off_slot+0 as i64
    isoff = ne offv, 0
    br isoff -> L_FINOFF, L_FINRET
L_FINOFF:
    !isoff
    offms = mul offv, 60000
    !offv
    offf = sitofp offms as f64
    !offms
    res = fsub comp, offf
    !comp
    !offf
    !b
    !n
    !s
    return res
L_FINRET:
    !isoff
    !offv
    !b
    !n
    !s
    return comp
L_NAN:
    !b
    !n
    !s
    nan = bitcast 9221120237041090561 as f64
    return nan

@__ts_parse_int(s: ptr, radix: i64) -> f64:
L_ENTRY:
    i_slot = stack_alloc 8
    acc_slot = stack_alloc 8
    any_slot = stack_alloc 8
    sgn_slot = stack_alloc 8
    rad_slot = stack_alloc 8
    dv_slot = stack_alloc 8
    n = load s+0 as u64
    b = ptr_add s, 8
    store i_slot+0, 0 as u64
    store acc_slot+0, 0 as i64
    store any_slot+0, 0 as i64
    store sgn_slot+0, 1 as i64
    store rad_slot+0, radix as i64
    !radix
    jmp L_WS
L_WS:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_WSB, L_WSD
L_WSD:
    !more
    !i
    jmp L_SIGN
L_WSB:
    !more
    p = ptr_add b, i
    c = load p+0 as u8
    !p
    isws = sle c, 32
    br isws -> L_WSADV, L_WSX
L_WSX:
    !isws
    !c
    !i
    jmp L_SIGN
L_WSADV:
    !isws
    !c
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_WS
L_SIGN:
    i2 = load i_slot+0 as u64
    has = ult i2, n
    br has -> L_SIGNB, L_SNAN
L_SNAN:
    !has
    !i2
    jmp L_NAN
L_SIGNB:
    !has
    p2 = ptr_add b, i2
    c2 = load p2+0 as u8
    !p2
    isneg = eq c2, 45
    br isneg -> L_NEG, L_PC
L_NEG:
    !isneg
    !c2
    store sgn_slot+0, -1 as i64
    ni2 = add i2, 1
    store i_slot+0, ni2 as u64
    !ni2
    !i2
    jmp L_RAD
L_PC:
    !isneg
    isplus = eq c2, 43
    !c2
    br isplus -> L_PLUS, L_RADP
L_PLUS:
    !isplus
    ni3 = add i2, 1
    store i_slot+0, ni3 as u64
    !ni3
    !i2
    jmp L_RAD
L_RADP:
    !isplus
    !i2
    jmp L_RAD
L_RAD:
    rad = load rad_slot+0 as i64
    isz = eq rad, 0
    !rad
    br isz -> L_RAD0, L_RAD16C
L_RAD0:
    !isz
    jmp L_PFX
L_RAD16C:
    !isz
    rad2 = load rad_slot+0 as i64
    is16 = eq rad2, 16
    !rad2
    br is16 -> L_PFXP, L_RADVP
L_PFXP:
    !is16
    jmp L_PFX
L_RADVP:
    !is16
    jmp L_RADV
L_PFX:
    i3 = load i_slot+0 as u64
    i3p = add i3, 1
    has2 = ult i3p, n
    !i3p
    br has2 -> L_PFXB, L_PFXN
L_PFXN:
    !has2
    !i3
    jmp L_RADV
L_PFXB:
    !has2
    p3 = ptr_add b, i3
    c3 = load p3+0 as u8
    !p3
    is0 = eq c3, 48
    !c3
    br is0 -> L_PFXB2, L_PFXN2
L_PFXN2:
    !is0
    !i3
    jmp L_RADV
L_PFXB2:
    !is0
    i3q = add i3, 1
    p4 = ptr_add b, i3q
    !i3q
    c4 = load p4+0 as u8
    !p4
    isx = eq c4, 120
    isX = eq c4, 88
    !c4
    either = or isx, isX
    !isx
    !isX
    br either -> L_PFXDO, L_PFXN3
L_PFXN3:
    !either
    !i3
    jmp L_RADV
L_PFXDO:
    !either
    store rad_slot+0, 16 as i64
    ni4 = add i3, 2
    !i3
    store i_slot+0, ni4 as u64
    !ni4
    jmp L_RADV
L_RADV:
    rad3 = load rad_slot+0 as i64
    isz2 = eq rad3, 0
    br isz2 -> L_RADSET, L_RADCK
L_RADSET:
    !isz2
    !rad3
    store rad_slot+0, 10 as i64
    jmp L_DL
L_RADCK:
    !isz2
    lo = slt rad3, 2
    hi = sgt rad3, 36
    !rad3
    either2 = or lo, hi
    !lo
    !hi
    br either2 -> L_RNAN, L_DLP
L_DLP:
    !either2
    jmp L_DL
L_RNAN:
    !either2
    jmp L_NAN
L_DL:
    i4 = load i_slot+0 as u64
    more2 = ult i4, n
    br more2 -> L_DLB, L_DENDP
L_DENDP:
    !more2
    !i4
    jmp L_DEND
L_DLB:
    !more2
    p5 = ptr_add b, i4
    c5 = load p5+0 as u8
    !p5
    g1 = sge c5, 48
    br g1 -> L_DC1, L_DLOWP
L_DLOWP:
    !g1
    jmp L_DLOW
L_DC1:
    !g1
    l1 = sle c5, 57
    br l1 -> L_DDIG, L_DUP
L_DDIG:
    !l1
    dig = sub c5, 48
    !c5
    du = zext dig as u64
    !dig
    store dv_slot+0, du as i64
    !du
    !i4
    jmp L_DCHK
L_DUP:
    !l1
    g2 = sge c5, 65
    br g2 -> L_DC2, L_DENDP2
L_DENDP2:
    !g2
    !c5
    !i4
    jmp L_DEND
L_DC2:
    !g2
    l2 = sle c5, 90
    br l2 -> L_DLET, L_DLOWQ
L_DLOWQ:
    !l2
    jmp L_DLOW
L_DLET:
    !l2
    dig2 = sub c5, 55
    !c5
    du2 = zext dig2 as u64
    !dig2
    store dv_slot+0, du2 as i64
    !du2
    !i4
    jmp L_DCHK
L_DLOW:
    g3 = sge c5, 97
    br g3 -> L_DC3, L_DENDP3
L_DENDP3:
    !g3
    !c5
    !i4
    jmp L_DEND
L_DC3:
    !g3
    l3 = sle c5, 122
    br l3 -> L_DLET2, L_DENDP4
L_DENDP4:
    !l3
    !c5
    !i4
    jmp L_DEND
L_DLET2:
    !l3
    dig3 = sub c5, 87
    !c5
    du3 = zext dig3 as u64
    !dig3
    store dv_slot+0, du3 as i64
    !du3
    !i4
    jmp L_DCHK
L_DCHK:
    dvv = load dv_slot+0 as i64
    rad4 = load rad_slot+0 as i64
    okd = slt dvv, rad4
    !rad4
    br okd -> L_DACC, L_DENDP5
L_DENDP5:
    !okd
    !dvv
    jmp L_DEND
L_DACC:
    !okd
    accf = load acc_slot+0 as f64
    rad5 = load rad_slot+0 as i64
    rf = sitofp rad5 as f64
    !rad5
    prod = fmul accf, rf
    !accf
    !rf
    dvf = sitofp dvv as f64
    !dvv
    nacc = fadd prod, dvf
    !prod
    !dvf
    store acc_slot+0, nacc as f64
    !nacc
    store any_slot+0, 1 as i64
    i5 = load i_slot+0 as u64
    ni5 = add i5, 1
    !i5
    store i_slot+0, ni5 as u64
    !ni5
    jmp L_DL
L_DEND:
    anyv = load any_slot+0 as i64
    isz3 = eq anyv, 0
    !anyv
    br isz3 -> L_NANP, L_FIN2
L_NANP:
    !isz3
    jmp L_NAN
L_FIN2:
    !isz3
    accf2 = load acc_slot+0 as f64
    sgnv = load sgn_slot+0 as i64
    isnegv = slt sgnv, 0
    !sgnv
    br isnegv -> L_NEGR, L_RETR
L_NEGR:
    !isnegv
    out = fsub 0.0, accf2
    !accf2
    !b
    !n
    !s
    return out
L_RETR:
    !isnegv
    !b
    !n
    !s
    return accf2
L_NAN:
    !b
    !n
    !s
    nan = bitcast 9221120237041090561 as f64
    return nan

@__ts_parse_float(s: ptr) -> f64:
L_ENTRY:
    i_slot = stack_alloc 8
    acc_slot = stack_alloc 8
    nd_slot = stack_alloc 8
    fd_slot = stack_alloc 8
    dot_slot = stack_alloc 8
    sgn_slot = stack_alloc 8
    ev_slot = stack_alloc 8
    j_slot = stack_alloc 8
    es_slot = stack_alloc 8
    ec_slot = stack_alloc 8
    n = load s+0 as u64
    b = ptr_add s, 8
    store i_slot+0, 0 as u64
    store acc_slot+0, 0 as i64
    store nd_slot+0, 0 as i64
    store fd_slot+0, 0 as i64
    store dot_slot+0, 0 as i64
    store sgn_slot+0, 1 as i64
    store ev_slot+0, 0 as i64
    jmp L_WS
L_WS:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_WSB, L_WSD
L_WSD:
    !more
    !i
    jmp L_SIGN
L_WSB:
    !more
    p = ptr_add b, i
    c = load p+0 as u8
    !p
    isws = sle c, 32
    br isws -> L_WSADV, L_WSX
L_WSX:
    !isws
    !c
    !i
    jmp L_SIGN
L_WSADV:
    !isws
    !c
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_WS
L_SIGN:
    i2 = load i_slot+0 as u64
    has = ult i2, n
    br has -> L_SIGNB, L_SNAN
L_SNAN:
    !has
    !i2
    jmp L_NAN
L_SIGNB:
    !has
    p2 = ptr_add b, i2
    c2 = load p2+0 as u8
    !p2
    isneg = eq c2, 45
    br isneg -> L_NEG, L_PC
L_NEG:
    !isneg
    !c2
    store sgn_slot+0, -1 as i64
    ni2 = add i2, 1
    store i_slot+0, ni2 as u64
    !ni2
    !i2
    jmp L_INF
L_PC:
    !isneg
    isplus = eq c2, 43
    !c2
    br isplus -> L_PLUS, L_INFP
L_PLUS:
    !isplus
    ni3 = add i2, 1
    store i_slot+0, ni3 as u64
    !ni3
    !i2
    jmp L_INF
L_INFP:
    !isplus
    !i2
    jmp L_INF
L_INF:
    i3 = load i_slot+0 as u64
    rem = sub n, i3
    enough = uge rem, 8
    !rem
    br enough -> L_INFB, L_INFX
L_INFX:
    !enough
    !i3
    jmp L_MANT
L_INFB:
    !enough
    p3 = ptr_add b, i3
    infs = call @__ts_str_const(&TSC_INF_S, 8)
    eqr = call @__ts_mem_eq(p3, infs, 8)
    !p3
    !infs
    isinf = ne eqr, 0
    !eqr
    br isinf -> L_INFOK, L_INFX2
L_INFX2:
    !isinf
    !i3
    jmp L_MANT
L_INFOK:
    !isinf
    !i3
    inf = bitcast 9218868437227405312 as f64
    sgnv = load sgn_slot+0 as i64
    isnegv = slt sgnv, 0
    !sgnv
    br isnegv -> L_INFN, L_INFR
L_INFN:
    !isnegv
    out = fsub 0.0, inf
    !inf
    !b
    !n
    !s
    return out
L_INFR:
    !isnegv
    !b
    !n
    !s
    return inf
L_MANT:
    i4 = load i_slot+0 as u64
    more2 = ult i4, n
    br more2 -> L_MB, L_MENDP
L_MENDP:
    !more2
    !i4
    jmp L_EXP
L_MB:
    !more2
    p4 = ptr_add b, i4
    c4 = load p4+0 as u8
    !p4
    gd = sge c4, 48
    br gd -> L_MD1, L_MDOTQ
L_MD1:
    !gd
    ld = sle c4, 57
    br ld -> L_MDIG, L_MEXPQ
L_MDIG:
    !ld
    dig = sub c4, 48
    !c4
    du = zext dig as u64
    !dig
    accf = load acc_slot+0 as f64
    prod = fmul accf, 10.0
    !accf
    dvf = sitofp du as f64
    !du
    nacc = fadd prod, dvf
    !prod
    !dvf
    store acc_slot+0, nacc as f64
    !nacc
    ndv = load nd_slot+0 as i64
    nnd = add ndv, 1
    !ndv
    store nd_slot+0, nnd as i64
    !nnd
    dtv = load dot_slot+0 as i64
    isdot = ne dtv, 0
    !dtv
    br isdot -> L_MFD, L_MADV
L_MFD:
    !isdot
    fdv = load fd_slot+0 as i64
    nfd = add fdv, 1
    !fdv
    store fd_slot+0, nfd as i64
    !nfd
    jmp L_MADV2
L_MADV:
    !isdot
    jmp L_MADV2
L_MADV2:
    ni4 = add i4, 1
    !i4
    store i_slot+0, ni4 as u64
    !ni4
    jmp L_MANT
L_MDOTQ:
    !gd
    isdotc = eq c4, 46
    !c4
    br isdotc -> L_MDOT, L_MEXPQ2
L_MEXPQ2:
    !isdotc
    !i4
    jmp L_EXP
L_MDOT:
    !isdotc
    dtv2 = load dot_slot+0 as i64
    alr = ne dtv2, 0
    !dtv2
    br alr -> L_MEXPQ3, L_MDOTSET
L_MEXPQ3:
    !alr
    !i4
    jmp L_EXP
L_MDOTSET:
    !alr
    store dot_slot+0, 1 as i64
    ni5 = add i4, 1
    !i4
    store i_slot+0, ni5 as u64
    !ni5
    jmp L_MANT
L_MEXPQ:
    !ld
    !c4
    !i4
    jmp L_EXP
L_EXP:
    ndv2 = load nd_slot+0 as i64
    isz = eq ndv2, 0
    !ndv2
    br isz -> L_NANP2, L_EXPB
L_NANP2:
    !isz
    jmp L_NAN
L_EXPB:
    !isz
    i5 = load i_slot+0 as u64
    has3 = ult i5, n
    br has3 -> L_EXPC, L_FIN3R
L_FIN3R:
    !has3
    !i5
    jmp L_FIN3
L_EXPC:
    !has3
    p5 = ptr_add b, i5
    c5 = load p5+0 as u8
    !p5
    ise1 = eq c5, 101
    ise2 = eq c5, 69
    !c5
    eith = or ise1, ise2
    !ise1
    !ise2
    br eith -> L_EXPD, L_FIN3P
L_FIN3P:
    !eith
    !i5
    jmp L_FIN3
L_EXPD:
    !eith
    j0 = add i5, 1
    !i5
    store j_slot+0, j0 as u64
    !j0
    store es_slot+0, 1 as i64
    store ec_slot+0, 0 as i64
    store ev_slot+0, 0 as i64
    j1 = load j_slot+0 as u64
    has4 = ult j1, n
    br has4 -> L_EXPE, L_EXPF
L_EXPE:
    !has4
    p6 = ptr_add b, j1
    c6 = load p6+0 as u8
    !p6
    isne = eq c6, 45
    br isne -> L_EXPN, L_EXPP
L_EXPN:
    !isne
    !c6
    store es_slot+0, -1 as i64
    j2 = add j1, 1
    !j1
    store j_slot+0, j2 as u64
    !j2
    jmp L_EXPL
L_EXPP:
    !isne
    ispl = eq c6, 43
    !c6
    br ispl -> L_EXPP2, L_EXPLP
L_EXPP2:
    !ispl
    j3 = add j1, 1
    !j1
    store j_slot+0, j3 as u64
    !j3
    jmp L_EXPL
L_EXPLP:
    !ispl
    !j1
    jmp L_EXPL
L_EXPF:
    !has4
    !j1
    jmp L_EXPL
L_EXPL:
    j4 = load j_slot+0 as u64
    has5 = ult j4, n
    br has5 -> L_EXPG, L_EXPH0
L_EXPH0:
    !has5
    !j4
    jmp L_EXPH
L_EXPG:
    !has5
    p7 = ptr_add b, j4
    c7 = load p7+0 as u8
    !p7
    gd2 = sge c7, 48
    br gd2 -> L_EXPG1, L_EXPH2
L_EXPG1:
    !gd2
    ld2 = sle c7, 57
    br ld2 -> L_EXPDIG, L_EXPH3
L_EXPDIG:
    !ld2
    dig2 = sub c7, 48
    !c7
    du2 = zext dig2 as u64
    !dig2
    evv = load ev_slot+0 as i64
    big = sge evv, 10000
    br big -> L_EXPSK, L_EXPACC
L_EXPSK:
    !big
    !evv
    !du2
    jmp L_EXPADV
L_EXPACC:
    !big
    t = mul evv, 10
    !evv
    nev = add t, du2
    !t
    !du2
    store ev_slot+0, nev as i64
    !nev
    jmp L_EXPADV
L_EXPADV:
    ecv = load ec_slot+0 as i64
    nec = add ecv, 1
    !ecv
    store ec_slot+0, nec as i64
    !nec
    j5 = add j4, 1
    !j4
    store j_slot+0, j5 as u64
    !j5
    jmp L_EXPL
L_EXPH2:
    !gd2
    !c7
    !j4
    jmp L_EXPH
L_EXPH3:
    !ld2
    !c7
    !j4
    jmp L_EXPH
L_EXPH:
    ecv2 = load ec_slot+0 as i64
    has6 = ne ecv2, 0
    !ecv2
    br has6 -> L_EXPAPP, L_FIN3Q
L_FIN3Q:
    !has6
    jmp L_FIN3
L_EXPAPP:
    !has6
    esv = load es_slot+0 as i64
    evv2 = load ev_slot+0 as i64
    prod2 = mul esv, evv2
    !esv
    !evv2
    store ev_slot+0, prod2 as i64
    !prod2
    jmp L_FIN3
L_FIN3:
    accf3 = load acc_slot+0 as f64
    iszero = fcmp_eq accf3, 0.0
    br iszero -> L_ZRES, L_FIN4
L_ZRES:
    !iszero
    !accf3
    sgnv2 = load sgn_slot+0 as i64
    isneg2 = slt sgnv2, 0
    !sgnv2
    br isneg2 -> L_ZNEG, L_ZPOS
L_ZNEG:
    !isneg2
    !b
    !n
    !s
    nz = bitcast 9223372036854775808 as f64
    return nz
L_ZPOS:
    !isneg2
    !b
    !n
    !s
    return 0.0
L_FIN4:
    !iszero
    evv3 = load ev_slot+0 as i64
    fdv2 = load fd_slot+0 as i64
    scale = sub evv3, fdv2
    store ev_slot+0, scale as i64
    !evv3
    !fdv2
    big2 = sgt scale, 400
    br big2 -> L_CL1, L_CL2
L_CL1:
    !big2
    !scale
    store ev_slot+0, 400 as i64
    jmp L_FIN5
L_CL2:
    !big2
    sml = slt scale, -400
    !scale
    br sml -> L_CL3, L_FIN5P
L_FIN5P:
    !sml
    jmp L_FIN5
L_CL3:
    !sml
    store ev_slot+0, -400 as i64
    jmp L_FIN5
L_FIN5:
    sc = load ev_slot+0 as i64
    ispos = sgt sc, 0
    br ispos -> L_PW1, L_PW2
L_PW1:
    !ispos
    scu = bitcast sc as u64
    !sc
    pw = call @__ts_pow10(scu)
    !scu
    r = fmul accf3, pw
    !accf3
    !pw
    jmp L_SIGNAPP
L_PW2:
    !ispos
    isneg3 = slt sc, 0
    br isneg3 -> L_PW3, L_PW4
L_PW3:
    !isneg3
    nsc = sub 0, sc
    !sc
    nscu = bitcast nsc as u64
    !nsc
    pw2 = call @__ts_pow10(nscu)
    !nscu
    r = fdiv accf3, pw2
    !accf3
    !pw2
    jmp L_SIGNAPP
L_PW4:
    !isneg3
    !sc
    r = fmul accf3, 1.0
    !accf3
    jmp L_SIGNAPP
L_SIGNAPP:
    sgnv3 = load sgn_slot+0 as i64
    isneg4 = slt sgnv3, 0
    !sgnv3
    br isneg4 -> L_NEGR2, L_RETR2
L_NEGR2:
    !isneg4
    out = fsub 0.0, r
    !r
    !b
    !n
    !s
    return out
L_RETR2:
    !isneg4
    !b
    !n
    !s
    return r
L_NAN:
    !b
    !n
    !s
    nan = bitcast 9221120237041090561 as f64
    return nan

@__ts_is_nan(v: f64) -> i64:
L_ENTRY:
    bits = bitcast v as i64
    !v
    sh = lshr bits, 52
    e2 = and sh, 2047
    !sh
    isexp = eq e2, 2047
    !e2
    man = and bits, 4503599627370495
    !bits
    mannz = ne man, 0
    !man
    r = and isexp, mannz
    !isexp
    !mannz
    return r

@__ts_is_finite(v: f64) -> i64:
L_ENTRY:
    bits = bitcast v as i64
    !v
    sh = lshr bits, 52
    e2 = and sh, 2047
    !sh
    !bits
    r = ne e2, 2047
    !e2
    return r

@__ts_to_number(s: ptr) -> f64:
L_ENTRY:
    lo_slot = stack_alloc 8
    hi_slot = stack_alloc 8
    i_slot = stack_alloc 8
    acc_slot = stack_alloc 8
    nd_slot = stack_alloc 8
    fd_slot = stack_alloc 8
    dot_slot = stack_alloc 8
    sgn_slot = stack_alloc 8
    ev_slot = stack_alloc 8
    rad_slot = stack_alloc 8
    dv_slot = stack_alloc 8
    j_slot = stack_alloc 8
    es2_slot = stack_alloc 8
    ec2_slot = stack_alloc 8
    n = load s+0 as u64
    b = ptr_add s, 8
    store lo_slot+0, 0 as u64
    store hi_slot+0, n as u64
    !n
    store acc_slot+0, 0 as i64
    store nd_slot+0, 0 as i64
    store fd_slot+0, 0 as i64
    store dot_slot+0, 0 as i64
    store sgn_slot+0, 1 as i64
    store ev_slot+0, 0 as i64
    jmp L_TLO
L_TLO:
    lo = load lo_slot+0 as u64
    hi = load hi_slot+0 as u64
    lt = ult lo, hi
    !hi
    br lt -> L_TLOB, L_TLOX
L_TLOX:
    !lt
    !lo
    jmp L_THI
L_TLOB:
    !lt
    p = ptr_add b, lo
    c = load p+0 as u8
    !p
    isws = sle c, 32
    !c
    br isws -> L_TLOADV, L_TLOX2
L_TLOX2:
    !isws
    !lo
    jmp L_THI
L_TLOADV:
    !isws
    nlo = add lo, 1
    !lo
    store lo_slot+0, nlo as u64
    !nlo
    jmp L_TLO
L_THI:
    hi2 = load hi_slot+0 as u64
    lo2 = load lo_slot+0 as u64
    gt = ugt hi2, lo2
    !lo2
    br gt -> L_THIB, L_THIX
L_THIX:
    !gt
    !hi2
    jmp L_BODY
L_THIB:
    !gt
    hm1 = sub hi2, 1
    p2 = ptr_add b, hm1
    !hm1
    c2 = load p2+0 as u8
    !p2
    isws2 = sle c2, 32
    !c2
    br isws2 -> L_THIADV, L_THIX2
L_THIX2:
    !isws2
    !hi2
    jmp L_BODY
L_THIADV:
    !isws2
    nhi = sub hi2, 1
    store hi_slot+0, nhi as u64
    !nhi
    !hi2
    jmp L_THI
L_BODY:
    lo3 = load lo_slot+0 as u64
    hi3 = load hi_slot+0 as u64
    empty = uge lo3, hi3
    !hi3
    br empty -> L_EMPTY, L_SIGN
L_EMPTY:
    !empty
    !lo3
    !b
    !s
    return 0.0
L_SIGN:
    !empty
    store i_slot+0, lo3 as u64
    p3 = ptr_add b, lo3
    !lo3
    c3 = load p3+0 as u8
    !p3
    isneg = eq c3, 45
    br isneg -> L_NEG, L_PC
L_NEG:
    !isneg
    !c3
    store sgn_slot+0, -1 as i64
    i3 = load i_slot+0 as u64
    ni = add i3, 1
    !i3
    store i_slot+0, ni as u64
    !ni
    jmp L_INF
L_PC:
    !isneg
    isplus = eq c3, 43
    !c3
    br isplus -> L_PLUS, L_INFP
L_PLUS:
    !isplus
    i4 = load i_slot+0 as u64
    ni2 = add i4, 1
    !i4
    store i_slot+0, ni2 as u64
    !ni2
    jmp L_INF
L_INFP:
    !isplus
    jmp L_INF
L_INF:
    i5 = load i_slot+0 as u64
    hi4 = load hi_slot+0 as u64
    rem = sub hi4, i5
    !hi4
    is8 = eq rem, 8
    !rem
    br is8 -> L_INFB, L_HEXP
L_HEXP:
    !is8
    !i5
    jmp L_HEX
L_INFB:
    !is8
    p4 = ptr_add b, i5
    infs = call @__ts_str_const(&TSC_INF_S, 8)
    eqr = call @__ts_mem_eq(p4, infs, 8)
    !p4
    !infs
    isinf = ne eqr, 0
    !eqr
    br isinf -> L_INFOK, L_HEXX
L_HEXX:
    !isinf
    !i5
    jmp L_HEX
L_INFOK:
    !isinf
    !i5
    inf = bitcast 9218868437227405312 as f64
    sgnv = load sgn_slot+0 as i64
    isnegv = slt sgnv, 0
    !sgnv
    br isnegv -> L_INFN, L_INFR
L_INFN:
    !isnegv
    out = fsub 0.0, inf
    !inf
    !b
    !s
    return out
L_INFR:
    !isnegv
    !b
    !s
    return inf
L_HEX:
    i6 = load i_slot+0 as u64
    hi5 = load hi_slot+0 as u64
    rem2 = sub hi5, i6
    !hi5
    ge2 = uge rem2, 2
    !rem2
    br ge2 -> L_HEXB, L_DECP3
L_DECP3:
    !ge2
    !i6
    jmp L_DEC
L_HEXB:
    !ge2
    p5 = ptr_add b, i6
    c5 = load p5+0 as u8
    !p5
    is0 = eq c5, 48
    !c5
    br is0 -> L_HEXB2, L_DECP
L_DECP:
    !is0
    !i6
    jmp L_DEC
L_HEXB2:
    !is0
    i6p = add i6, 1
    p6 = ptr_add b, i6p
    !i6p
    c6 = load p6+0 as u8
    !p6
    isx = eq c6, 120
    isX = eq c6, 88
    isb = eq c6, 98
    isB = eq c6, 66
    iso = eq c6, 111
    isO = eq c6, 79
    !c6
    anyx = or isx, isX
    !isx
    !isX
    br anyx -> L_HSET16, L_HEXB3
L_HSET16:
    !anyx
    !isb
    !isB
    !iso
    !isO
    store rad_slot+0, 16 as i64
    jmp L_HADV
L_HEXB3:
    !anyx
    anyb = or isb, isB
    !isb
    !isB
    br anyb -> L_HSET2, L_HEXB4
L_HSET2:
    !anyb
    !iso
    !isO
    store rad_slot+0, 2 as i64
    jmp L_HADV
L_HEXB4:
    !anyb
    anyo = or iso, isO
    !iso
    !isO
    br anyo -> L_HSET8, L_DECP2
L_HSET8:
    !anyo
    store rad_slot+0, 8 as i64
    jmp L_HADV
L_DECP2:
    !anyo
    !i6
    jmp L_DEC
L_HADV:
    ni3 = add i6, 2
    !i6
    store i_slot+0, ni3 as u64
    !ni3
    jmp L_HL
L_HL:
    i7 = load i_slot+0 as u64
    hi6 = load hi_slot+0 as u64
    more3 = ult i7, hi6
    !hi6
    br more3 -> L_HLB, L_HENDP
L_HENDP:
    !more3
    !i7
    jmp L_HEND
L_HLB:
    !more3
    p7 = ptr_add b, i7
    c7 = load p7+0 as u8
    !p7
    g1 = sge c7, 48
    br g1 -> L_HC1, L_HLOWP
L_HLOWP:
    !g1
    jmp L_HLOW
L_HC1:
    !g1
    l1 = sle c7, 57
    br l1 -> L_HDIG, L_HUP
L_HDIG:
    !l1
    dig = sub c7, 48
    !c7
    du = zext dig as u64
    !dig
    store dv_slot+0, du as i64
    !du
    !i7
    jmp L_HCHK
L_HUP:
    !l1
    g2 = sge c7, 65
    br g2 -> L_HC2, L_HNANP
L_HNANP:
    !g2
    !c7
    !i7
    jmp L_NAN
L_HC2:
    !g2
    l2 = sle c7, 90
    br l2 -> L_HLET, L_HLOWQ
L_HLOWQ:
    !l2
    jmp L_HLOW
L_HLET:
    !l2
    dig2 = sub c7, 55
    !c7
    du2 = zext dig2 as u64
    !dig2
    store dv_slot+0, du2 as i64
    !du2
    !i7
    jmp L_HCHK
L_HLOW:
    g3 = sge c7, 97
    br g3 -> L_HC3, L_HNANP2
L_HNANP2:
    !g3
    !c7
    !i7
    jmp L_NAN
L_HC3:
    !g3
    l3 = sle c7, 122
    br l3 -> L_HLET2, L_HNANP3
L_HNANP3:
    !l3
    !c7
    !i7
    jmp L_NAN
L_HLET2:
    !l3
    dig3 = sub c7, 87
    !c7
    du3 = zext dig3 as u64
    !dig3
    store dv_slot+0, du3 as i64
    !du3
    !i7
    jmp L_HCHK
L_HCHK:
    dvv = load dv_slot+0 as i64
    radv = load rad_slot+0 as i64
    okd = slt dvv, radv
    !radv
    br okd -> L_HACC, L_HNANP4
L_HNANP4:
    !okd
    !dvv
    jmp L_NAN
L_HACC:
    !okd
    accf = load acc_slot+0 as f64
    radv2 = load rad_slot+0 as i64
    rf = sitofp radv2 as f64
    !radv2
    prod = fmul accf, rf
    !accf
    !rf
    dvf = sitofp dvv as f64
    !dvv
    nacc = fadd prod, dvf
    !prod
    !dvf
    store acc_slot+0, nacc as f64
    !nacc
    ndv = load nd_slot+0 as i64
    nnd = add ndv, 1
    !ndv
    store nd_slot+0, nnd as i64
    !nnd
    i8 = load i_slot+0 as u64
    ni4 = add i8, 1
    !i8
    store i_slot+0, ni4 as u64
    !ni4
    jmp L_HL
L_HEND:
    ndv2 = load nd_slot+0 as i64
    isz = eq ndv2, 0
    !ndv2
    br isz -> L_NANP5, L_HFIN
L_NANP5:
    !isz
    jmp L_NAN
L_HFIN:
    !isz
    accf2 = load acc_slot+0 as f64
    sgnv2 = load sgn_slot+0 as i64
    isneg2 = slt sgnv2, 0
    !sgnv2
    br isneg2 -> L_HNEGR, L_HRETR
L_HNEGR:
    !isneg2
    out2 = fsub 0.0, accf2
    !accf2
    !b
    !s
    return out2
L_HRETR:
    !isneg2
    !b
    !s
    return accf2
L_DEC:
    i9 = load i_slot+0 as u64
    hi7 = load hi_slot+0 as u64
    more4 = ult i9, hi7
    !hi7
    br more4 -> L_DECB, L_DENDP
L_DENDP:
    !more4
    !i9
    jmp L_DEXP
L_DECB:
    !more4
    p8 = ptr_add b, i9
    c8 = load p8+0 as u8
    !p8
    gd = sge c8, 48
    br gd -> L_DD1, L_DDOTQ
L_DD1:
    !gd
    ld = sle c8, 57
    br ld -> L_DDIG, L_DEXP2P
L_DEXP2P:
    !ld
    !c8
    !i9
    jmp L_DEXP
L_DDIG:
    !ld
    dig4 = sub c8, 48
    !c8
    du4 = zext dig4 as u64
    !dig4
    accf3 = load acc_slot+0 as f64
    prod3 = fmul accf3, 10.0
    !accf3
    dvf2 = sitofp du4 as f64
    !du4
    nacc2 = fadd prod3, dvf2
    !prod3
    !dvf2
    store acc_slot+0, nacc2 as f64
    !nacc2
    ndv3 = load nd_slot+0 as i64
    nnd2 = add ndv3, 1
    !ndv3
    store nd_slot+0, nnd2 as i64
    !nnd2
    dtv = load dot_slot+0 as i64
    isdot = ne dtv, 0
    !dtv
    br isdot -> L_DFD, L_DADV
L_DFD:
    !isdot
    fdv = load fd_slot+0 as i64
    nfd = add fdv, 1
    !fdv
    store fd_slot+0, nfd as i64
    !nfd
    jmp L_DADV2
L_DADV:
    !isdot
    jmp L_DADV2
L_DADV2:
    ni5 = add i9, 1
    !i9
    store i_slot+0, ni5 as u64
    !ni5
    jmp L_DEC
L_DDOTQ:
    !gd
    isdotc = eq c8, 46
    !c8
    br isdotc -> L_DDOT, L_DEXP2Q
L_DEXP2Q:
    !isdotc
    !i9
    jmp L_DEXP
L_DDOT:
    !isdotc
    dtv2 = load dot_slot+0 as i64
    alr = ne dtv2, 0
    !dtv2
    br alr -> L_DEXP3, L_DDOTSET
L_DEXP3:
    !alr
    !i9
    jmp L_DEXP
L_DDOTSET:
    !alr
    store dot_slot+0, 1 as i64
    ni6 = add i9, 1
    !i9
    store i_slot+0, ni6 as u64
    !ni6
    jmp L_DEC
L_DEXP:
    ndv4 = load nd_slot+0 as i64
    isz2 = eq ndv4, 0
    !ndv4
    br isz2 -> L_NANP6, L_DEXPB
L_NANP6:
    !isz2
    jmp L_NAN
L_DEXPB:
    !isz2
    i10 = load i_slot+0 as u64
    hi8 = load hi_slot+0 as u64
    done = uge i10, hi8
    !hi8
    br done -> L_DFINP, L_DEXPC
L_DFINP:
    !done
    !i10
    jmp L_DFIN
L_DEXPC:
    !done
    p9 = ptr_add b, i10
    c9 = load p9+0 as u8
    !p9
    ise1 = eq c9, 101
    ise2 = eq c9, 69
    !c9
    eith = or ise1, ise2
    !ise1
    !ise2
    br eith -> L_DEXPD, L_NANP7
L_NANP7:
    !eith
    !i10
    jmp L_NAN
L_DEXPD:
    !eith
    j0 = add i10, 1
    !i10
    store j_slot+0, j0 as u64
    !j0
    store es2_slot+0, 1 as i64
    store ec2_slot+0, 0 as i64
    store ev_slot+0, 0 as i64
    j1 = load j_slot+0 as u64
    hi9 = load hi_slot+0 as u64
    has4 = ult j1, hi9
    !hi9
    br has4 -> L_DEXPE, L_DEXPF
L_DEXPE:
    !has4
    p10 = ptr_add b, j1
    c10 = load p10+0 as u8
    !p10
    isne = eq c10, 45
    br isne -> L_DEXPN, L_DEXPP
L_DEXPN:
    !isne
    !c10
    store es2_slot+0, -1 as i64
    j2 = add j1, 1
    !j1
    store j_slot+0, j2 as u64
    !j2
    jmp L_DEXPL
L_DEXPP:
    !isne
    ispl = eq c10, 43
    !c10
    br ispl -> L_DEXPP2, L_DEXPLP
L_DEXPP2:
    !ispl
    j3 = add j1, 1
    !j1
    store j_slot+0, j3 as u64
    !j3
    jmp L_DEXPL
L_DEXPLP:
    !ispl
    !j1
    jmp L_DEXPL
L_DEXPF:
    !has4
    !j1
    jmp L_DEXPL
L_DEXPL:
    j4 = load j_slot+0 as u64
    hi10 = load hi_slot+0 as u64
    has5 = ult j4, hi10
    !hi10
    br has5 -> L_DEXPG, L_DEXPH0
L_DEXPH0:
    !has5
    !j4
    jmp L_DEXPH
L_DEXPG:
    !has5
    p11 = ptr_add b, j4
    c11 = load p11+0 as u8
    !p11
    gd2 = sge c11, 48
    br gd2 -> L_DEXPG1, L_DEXPH2
L_DEXPG1:
    !gd2
    ld2 = sle c11, 57
    br ld2 -> L_DEXPDIG, L_DEXPH3
L_DEXPDIG:
    !ld2
    dig5 = sub c11, 48
    !c11
    du5 = zext dig5 as u64
    !dig5
    evv = load ev_slot+0 as i64
    big = sge evv, 10000
    br big -> L_DEXPSK, L_DEXPACC
L_DEXPSK:
    !big
    !evv
    !du5
    jmp L_DEXPADV
L_DEXPACC:
    !big
    t = mul evv, 10
    !evv
    nev = add t, du5
    !t
    !du5
    store ev_slot+0, nev as i64
    !nev
    jmp L_DEXPADV
L_DEXPADV:
    ecv = load ec2_slot+0 as i64
    nec = add ecv, 1
    !ecv
    store ec2_slot+0, nec as i64
    !nec
    j5 = add j4, 1
    !j4
    store j_slot+0, j5 as u64
    !j5
    jmp L_DEXPL
L_DEXPH2:
    !gd2
    !c11
    !j4
    jmp L_DEXPH
L_DEXPH3:
    !ld2
    !c11
    !j4
    jmp L_DEXPH
L_DEXPH:
    ecv2 = load ec2_slot+0 as i64
    isz3 = eq ecv2, 0
    !ecv2
    br isz3 -> L_NANP8, L_DEXPAPP
L_NANP8:
    !isz3
    jmp L_NAN
L_DEXPAPP:
    !isz3
    j6 = load j_slot+0 as u64
    hi11 = load hi_slot+0 as u64
    done2 = uge j6, hi11
    !hi11
    !j6
    br done2 -> L_DEXPAPP2, L_NANP9
L_NANP9:
    !done2
    jmp L_NAN
L_DEXPAPP2:
    !done2
    esv = load es2_slot+0 as i64
    evv2 = load ev_slot+0 as i64
    prod4 = mul esv, evv2
    !esv
    !evv2
    store ev_slot+0, prod4 as i64
    !prod4
    i11 = load j_slot+0 as u64
    store i_slot+0, i11 as u64
    !i11
    jmp L_DFIN
L_DFIN:
    accf4 = load acc_slot+0 as f64
    iszero = fcmp_eq accf4, 0.0
    br iszero -> L_DZRES, L_DFIN4
L_DZRES:
    !iszero
    !accf4
    sgnv3 = load sgn_slot+0 as i64
    isneg3 = slt sgnv3, 0
    !sgnv3
    br isneg3 -> L_DZNEG, L_DZPOS
L_DZNEG:
    !isneg3
    !b
    !s
    nz = bitcast 9223372036854775808 as f64
    return nz
L_DZPOS:
    !isneg3
    !b
    !s
    return 0.0
L_DFIN4:
    !iszero
    evv3 = load ev_slot+0 as i64
    fdv2 = load fd_slot+0 as i64
    scale = sub evv3, fdv2
    store ev_slot+0, scale as i64
    !evv3
    !fdv2
    big2 = sgt scale, 400
    br big2 -> L_DCL1, L_DCL2
L_DCL1:
    !big2
    !scale
    store ev_slot+0, 400 as i64
    jmp L_DFIN5
L_DCL2:
    !big2
    sml = slt scale, -400
    !scale
    br sml -> L_DCL3, L_DFIN5P
L_DFIN5P:
    !sml
    jmp L_DFIN5
L_DCL3:
    !sml
    store ev_slot+0, -400 as i64
    jmp L_DFIN5
L_DFIN5:
    sc = load ev_slot+0 as i64
    ispos = sgt sc, 0
    br ispos -> L_DPW1, L_DPW2
L_DPW1:
    !ispos
    scu = bitcast sc as u64
    !sc
    pw = call @__ts_pow10(scu)
    !scu
    r = fmul accf4, pw
    !accf4
    !pw
    jmp L_DSIGNAPP
L_DPW2:
    !ispos
    isneg4 = slt sc, 0
    br isneg4 -> L_DPW3, L_DPW4
L_DPW3:
    !isneg4
    nsc = sub 0, sc
    !sc
    nscu = bitcast nsc as u64
    !nsc
    pw2 = call @__ts_pow10(nscu)
    !nscu
    r = fdiv accf4, pw2
    !accf4
    !pw2
    jmp L_DSIGNAPP
L_DPW4:
    !isneg4
    !sc
    r = fmul accf4, 1.0
    !accf4
    jmp L_DSIGNAPP
L_DSIGNAPP:
    sgnv4 = load sgn_slot+0 as i64
    isneg5 = slt sgnv4, 0
    !sgnv4
    br isneg5 -> L_DNEGR, L_DRETR
L_DNEGR:
    !isneg5
    out3 = fsub 0.0, r
    !r
    !b
    !s
    return out3
L_DRETR:
    !isneg5
    !b
    !s
    return r
L_NAN:
    !b
    !s
    nan = bitcast 9221120237041090561 as f64
    return nan

@__ts_uri_encode(s: ptr) -> ptr:
L_ENTRY:
    i_slot = stack_alloc 8
    j_slot = stack_alloc 8
    u_slot = stack_alloc 8
    n = load s+0 as u64
    b = ptr_add s, 8
    tot = mul n, 3
    sz = add tot, 8
    !tot
    out = alloc sz
    !sz
    store out+0, 0 as u64
    store i_slot+0, 0 as u64
    store j_slot+0, 0 as u64
    jmp L_L
L_L:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_LB, L_END
L_END:
    !more
    !i
    j = load j_slot+0 as u64
    store out+0, j as u64
    !j
    !b
    !n
    !s
    return out
L_LB:
    !more
    p = ptr_add b, i
    c = load p+0 as u8
    !p
    store u_slot+0, 0 as i64
    a1 = sge c, 65
    br a1 -> L_U1, L_U2P
L_U2P:
    !a1
    jmp L_U2
L_U1:
    !a1
    a2 = sle c, 90
    br a2 -> L_SETUP1, L_U2Q
L_U2Q:
    !a2
    jmp L_U2
L_SETUP1:
    !a2
    !c
    jmp L_SETU
L_U2:
    a3 = sge c, 97
    br a3 -> L_U3, L_U4P
L_U4P:
    !a3
    jmp L_U4
L_U3:
    !a3
    a4 = sle c, 122
    br a4 -> L_SETUP2, L_U4Q
L_U4Q:
    !a4
    jmp L_U4
L_SETUP2:
    !a4
    !c
    jmp L_SETU
L_U4:
    a5 = sge c, 48
    br a5 -> L_U5, L_U6P
L_U6P:
    !a5
    jmp L_U6
L_U5:
    !a5
    a6 = sle c, 57
    br a6 -> L_SETUP3, L_U6Q
L_U6Q:
    !a6
    jmp L_U6
L_SETUP3:
    !a6
    !c
    jmp L_SETU
L_U6:
    e1 = eq c, 45
    e2 = eq c, 95
    e3 = eq c, 46
    e4 = eq c, 33
    e5 = eq c, 126
    e6 = eq c, 42
    e7 = eq c, 39
    e8 = eq c, 40
    e9 = eq c, 41
    !c
    o1 = or e1, e2
    !e1
    !e2
    o2 = or o1, e3
    !o1
    !e3
    o3 = or o2, e4
    !o2
    !e4
    o4 = or o3, e5
    !o3
    !e5
    o5 = or o4, e6
    !o4
    !e6
    o6 = or o5, e7
    !o5
    !e7
    o7 = or o6, e8
    !o6
    !e8
    o8 = or o7, e9
    !o7
    !e9
    br o8 -> L_SETU2, L_ENCP
L_ENCP:
    !o8
    jmp L_ENC
L_SETU2:
    !o8
    jmp L_SETU
L_SETU:
    store u_slot+0, 1 as i64
    jmp L_WR
L_WR:
    uv = load u_slot+0 as i64
    isu = ne uv, 0
    !uv
    br isu -> L_WRC, L_ENC2
L_WRC:
    !isu
    j = load j_slot+0 as u64
    ob = ptr_add out, 8
    dst = ptr_add ob, j
    !ob
    !j
    pc = ptr_add b, i
    cc = load pc+0 as u8
    !pc
    store dst+0, cc as u8
    !dst
    !cc
    j2 = load j_slot+0 as u64
    nj = add j2, 1
    !j2
    store j_slot+0, nj as u64
    !nj
    jmp L_ADV
L_ENC2:
    !isu
    jmp L_ENC
L_ENC:
    j3 = load j_slot+0 as u64
    ob2 = ptr_add out, 8
    d0 = ptr_add ob2, j3
    store d0+0, 37 as u8
    !d0
    pc2 = ptr_add b, i
    cc2 = load pc2+0 as u8
    !pc2
    ci = zext cc2 as i64
    !cc2
    hiv = lshr ci, 4
    lov = and ci, 15
    !ci
    hlt = slt hiv, 10
    br hlt -> L_H1A, L_H1B
L_H1A:
    !hlt
    h1 = add hiv, 48
    !hiv
    jmp L_H1C
L_H1B:
    !hlt
    h1 = add hiv, 55
    !hiv
    jmp L_H1C
L_H1C:
    d1 = ptr_add ob2, j3
    d1o = add d1, 1
    !d1
    store d1o+0, h1 as u8
    !d1o
    !h1
    llt = slt lov, 10
    br llt -> L_H2A, L_H2B
L_H2A:
    !llt
    h2 = add lov, 48
    !lov
    jmp L_H2C
L_H2B:
    !llt
    h2 = add lov, 55
    !lov
    jmp L_H2C
L_H2C:
    d2 = ptr_add ob2, j3
    !ob2
    d2o = add d2, 2
    !d2
    store d2o+0, h2 as u8
    !d2o
    !h2
    !j3
    j4 = load j_slot+0 as u64
    nj2 = add j4, 3
    !j4
    store j_slot+0, nj2 as u64
    !nj2
    jmp L_ADV
L_ADV:
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_L

@__ts_uri_decode(s: ptr) -> ptr:
L_ENTRY:
    i_slot = stack_alloc 8
    j_slot = stack_alloc 8
    dv_slot = stack_alloc 8
    n = load s+0 as u64
    b = ptr_add s, 8
    sz = add n, 8
    out = alloc sz
    !sz
    store out+0, 0 as u64
    store i_slot+0, 0 as u64
    store j_slot+0, 0 as u64
    jmp L_L
L_L:
    i = load i_slot+0 as u64
    more = ult i, n
    br more -> L_LB, L_END
L_END:
    !more
    !i
    j = load j_slot+0 as u64
    store out+0, j as u64
    !j
    !b
    !n
    !s
    return out
L_LB:
    !more
    p = ptr_add b, i
    c = load p+0 as u8
    !p
    isp = eq c, 37
    !c
    br isp -> L_PCT, L_COPY
L_COPY:
    !isp
    j = load j_slot+0 as u64
    ob = ptr_add out, 8
    dst = ptr_add ob, j
    !ob
    !j
    pc = ptr_add b, i
    cc = load pc+0 as u8
    !pc
    store dst+0, cc as u8
    !dst
    !cc
    j2 = load j_slot+0 as u64
    nj = add j2, 1
    !j2
    store j_slot+0, nj as u64
    !nj
    ni = add i, 1
    store i_slot+0, ni as u64
    !ni
    !i
    jmp L_L
L_PCT:
    !isp
    i2 = add i, 2
    has = ult i2, n
    !i2
    br has -> L_PCTB, L_BADP
L_BADP:
    !has
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_PCTB:
    !has
    i1 = add i, 1
    p1 = ptr_add b, i1
    !i1
    c1 = load p1+0 as u8
    !p1
    g1 = sge c1, 48
    br g1 -> L_PC1, L_PL1P
L_PL1P:
    !g1
    jmp L_PL1
L_PC1:
    !g1
    l1 = sle c1, 57
    br l1 -> L_PDIG1, L_PUP1
L_PDIG1:
    !l1
    dig = sub c1, 48
    !c1
    du = zext dig as u64
    !dig
    store dv_slot+0, du as i64
    !du
    jmp L_P2
L_PUP1:
    !l1
    g2 = sge c1, 65
    br g2 -> L_PC2, L_BADP2
L_BADP2:
    !g2
    !c1
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_PC2:
    !g2
    l2 = sle c1, 70
    br l2 -> L_PLET1, L_PL1Q
L_PL1Q:
    !l2
    jmp L_PL1
L_PLET1:
    !l2
    dig2 = sub c1, 55
    !c1
    du2 = zext dig2 as u64
    !dig2
    store dv_slot+0, du2 as i64
    !du2
    jmp L_P2
L_PL1:
    g3 = sge c1, 97
    br g3 -> L_PC3, L_BADP3
L_BADP3:
    !g3
    !c1
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_PC3:
    !g3
    l3 = sle c1, 102
    br l3 -> L_PLET1B, L_BADP4
L_PLET1B:
    !l3
    dig3 = sub c1, 87
    !c1
    du3 = zext dig3 as u64
    !dig3
    store dv_slot+0, du3 as i64
    !du3
    jmp L_P2
L_BADP4:
    !l3
    !c1
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_P2:
    hv = load dv_slot+0 as i64
    hv16 = mul hv, 16
    !hv
    store dv_slot+0, hv16 as i64
    !hv16
    i2b = add i, 2
    p2 = ptr_add b, i2b
    !i2b
    c2 = load p2+0 as u8
    !p2
    g4 = sge c2, 48
    br g4 -> L_PC4, L_PL2P
L_PL2P:
    !g4
    jmp L_PL2
L_PC4:
    !g4
    l4 = sle c2, 57
    br l4 -> L_PDIG2, L_PUP2
L_PDIG2:
    !l4
    dig4 = sub c2, 48
    !c2
    du4 = zext dig4 as u64
    !dig4
    bv = load dv_slot+0 as i64
    tv = add bv, du4
    !bv
    !du4
    store dv_slot+0, tv as i64
    !tv
    jmp L_PWR
L_PUP2:
    !l4
    g5 = sge c2, 65
    br g5 -> L_PC5, L_BADP5
L_BADP5:
    !g5
    !c2
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_PC5:
    !g5
    l5 = sle c2, 70
    br l5 -> L_PLET2, L_PL2Q
L_PL2Q:
    !l5
    jmp L_PL2
L_PLET2:
    !l5
    dig5 = sub c2, 55
    !c2
    du5 = zext dig5 as u64
    !dig5
    bv2 = load dv_slot+0 as i64
    tv2 = add bv2, du5
    !bv2
    !du5
    store dv_slot+0, tv2 as i64
    !tv2
    jmp L_PWR
L_PL2:
    g6 = sge c2, 97
    br g6 -> L_PC6, L_BADP6
L_BADP6:
    !g6
    !c2
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_PC6:
    !g6
    l6 = sle c2, 102
    br l6 -> L_PLET2B, L_BADP7
L_PLET2B:
    !l6
    dig6 = sub c2, 87
    !c2
    du6 = zext dig6 as u64
    !dig6
    bv3 = load dv_slot+0 as i64
    tv3 = add bv3, du6
    !bv3
    !du6
    store dv_slot+0, tv3 as i64
    !tv3
    jmp L_PWR
L_BADP7:
    !l6
    !c2
    !i
    !b
    !n
    !s
    !out
    panic(77051)
L_PWR:
    j3 = load j_slot+0 as u64
    ob2 = ptr_add out, 8
    dst2 = ptr_add ob2, j3
    !ob2
    !j3
    fv = load dv_slot+0 as i64
    store dst2+0, fv as u8
    !dst2
    !fv
    j4 = load j_slot+0 as u64
    nj2 = add j4, 1
    !j4
    store j_slot+0, nj2 as u64
    !nj2
    ni2 = add i, 3
    store i_slot+0, ni2 as u64
    !ni2
    !i
    jmp L_L

`;

// ---------------- codegen ----------------
export class Ctx {
  constructor(fc, opts) {
    this.fc = fc;
    this.fn = opts.fn;                 // Fn emitter
    this.retTy = opts.retTy || VOID;
    this.fnKind = opts.fnKind || 'plain';
    this.clsName = opts.clsName || null;
    this.typeEnv = opts.typeEnv || {};
    this.captures = opts.captures || new Map(); // name -> {off, cell, ty, isThis}
    this.scopes = [new Map()];
    this.loops = [];
    this.tryStack = [];      // [{unwind}] innermost last (batch 2, 6-3)
    this.pendingLabels = []; // label names waiting for their loop/switch/block
    this.labels = 0;
    this.superName = opts.superName || null;
    this.isCtor = !!opts.isCtor;
    this.dead = false; // after terminator in current block flow (set by helpers that jump)
  }
  newLabel(p) { return 'L_' + p + '_' + (this.labels++); }
  pushScope() { this.scopes.push(new Map()); }
  popScope() { this.scopes.pop(); }
  declare(name, info) { this.scopes[this.scopes.length - 1].set(name, info); }
  lookup(name) {
    for (let i = this.scopes.length - 1; i >= 0; i--) { const v = this.scopes[i].get(name); if (v) return v; }
    return null;
  }
  fresh(p) { return this.fn.fresh(p); }
  ins(s) { this.fn.ins(s); }
  dropV(v) { if (!v) return; if (v.reg && !v.borrow) this.ins('!' + v.reg); if (v.present) this.ins('!' + v.present); }
  // allocate a local slot (value slot; +present slot for opt types)
  allocVar(name, ty, opts) {
    opts = opts || {};
    const cell = !!opts.cell;
    let slot = null, cellPtr = null;
    if (cell) {
      cellPtr = this.fresh('c');
      this.ins(cellPtr + ' = alloc 8');
      slot = this.fresh('s');
      this.ins(slot + ' = stack_alloc 8');
      this.ins('store ' + slot + '+0, ' + cellPtr + ' as ptr');
      this.ins('!' + cellPtr);
    } else {
      slot = this.fresh('s');
      this.ins(slot + ' = stack_alloc 8');
    }
    let pslot = null;
    if (ty.k === 'opt') { pslot = this.fresh('s'); this.ins(pslot + ' = stack_alloc 8'); }
    const info = { name, ty, slot, pslot, cell, rtKey: null, maybeUndef: !!opts.maybeUndef, symId: opts.symId };
    this.declare(name, info);
    return info;
  }
  loadVar(info) {
    if (info.rtKey) return rtVarLoad(this, info.rtKey);
    let base = info.slot;
    if (info.cell) {
      const c = this.fresh('r');
      this.ins(c + ' = load ' + info.slot + '+0 as ptr');
      base = c;
      const v = this.loadFrom(base, info.ty);
      this.ins('!' + c);
      if (info.ty.k === 'opt') {
        const p = this.fresh('r');
        this.ins(p + ' = load ' + info.pslot + '+0 as i64');
        return { reg: v, ty: info.ty, present: p };
      }
      return { reg: v, ty: info.ty };
    }
    const v = this.loadFrom(base, info.ty);
    if (info.ty.k === 'opt') {
      const p = this.fresh('r');
      this.ins(p + ' = load ' + info.pslot + '+0 as i64');
      return { reg: v, ty: info.ty, present: p };
    }
    return { reg: v, ty: info.ty };
  }
  loadFrom(baseReg, ty) {
    const v = this.fresh('r');
    this.ins(v + ' = load ' + baseReg + '+0 as ' + saTyVal(ty));
    return v;
  }
  storeVar(info, val) {
    if (info.rtKey) { rtVarStore(this, info.rtKey, val); return; }
    val = this.coerce(val, info.ty);
    if (info.cell) {
      const c = this.fresh('r');
      this.ins(c + ' = load ' + info.slot + '+0 as ptr');
      this.ins('store ' + c + '+0, ' + val.reg + ' as ' + saTyVal(info.ty));
      this.ins('!' + c);
    } else {
      this.ins('store ' + info.slot + '+0, ' + val.reg + ' as ' + saTyVal(info.ty));
    }
    if (info.ty.k === 'opt') {
      this.ins('store ' + info.pslot + '+0, ' + (val.present || '1') + ' as i64');
      if (val.present) this.ins('!' + val.present);
    }
    this.ins('!' + val.reg);
  }
  rtLoad(key) {
    const off = rtSlot(key) * 8;
    const v = this.fresh('r');
    this.ins(v + ' = load rt+' + off + ' as ptr');
    return v;
  }
  rtStore(key, reg) {
    const off = rtSlot(key) * 8;
    this.ins('store rt+' + off + ', ' + reg + ' as ptr');
  }
  // coerce a value to a target type; consumes val, returns new value
  coerce(val, target) {
    if (target && target.k === 'lit') target = target.base;
    if (val && val.ty && val.ty.k === 'lit') val = { reg: val.reg, ty: val.ty.base, present: val.present };
    if (!val || val.ty.k === 'void') return val;
    const t = target;
    if (t.k === 'tp' || val.ty.k === 'tp') return { reg: val.reg, ty: t, present: val.present };
    if ((val.ty.k === 'undef' || val.ty.k === 'null') && t.k !== 'opt' && t.k !== 'any' && t.k !== 'union') {
      if (val.ty.k === t.k) return val; // already the target type; a fresh sentinel here would leak val.reg (gap #2)
      // undefined/null flowing into a scalar slot (e.g. an explicit undefined
      // argument for a defaulted parameter): use the sentinel / JS conversion
      if (t.k === 'num' || t.k === 'enum') {
        if (val.ty.k === 'null') { const z = this.fresh('r'); this.ins(z + ' = 0.0'); return { reg: z, ty: t }; }
        return { reg: this.undefSentinel(t), ty: t };
      }
      if (t.k === 'bool') { const z = this.fresh('r'); this.ins(z + ' = 0'); return { reg: z, ty: t }; }
      return { reg: this.undefSentinel(t), ty: t };
    }
    if (typeKey(val.ty) === typeKey(t)) return val;
    if (t.k === 'any' && val.ty.k !== 'any') return { reg: this.boxAny(val), ty: ANY };
    // (pidx-census) any into a union: if no member is any, the value cannot
    // be placed in the {idx, payload} box without a runtime tag dispatch the
    // translator does not implement - the generic unbox below would load the
    // payload as a pointer and mislabel it (ternary I01/I02 segfault, U01).
    // Reject. If a member IS any, fall through to the union branch below,
    // which boxes it correctly (U02 / ternary with an any member).
    if (val.ty.k === 'any' && t.k === 'union' && !t.opts.some(o => o.k === 'any')) throw unsupported('ANY_ESCAPE', 'any value into union type without an any member (6-7)');
    if (val.ty.k === 'any' && t.k !== 'any' && t.k !== 'union') {
      // unbox: payload at +8 (only valid via explicit `as` gate or internal flow)
      if (t.k === 'obj' || t.k === 'arr') {
        // tag guard: a miscast value yields a zero/empty value instead of a wild pointer (016)
        const tag = this.fresh('r'); this.ins(tag + ' = load ' + val.reg + '+0 as i64');
        const want = t.k === 'obj' ? 6 : 5;
        const ok = this.fresh('r'); this.ins(ok + ' = eq ' + tag + ', ' + want); this.ins('!' + tag);
        const resSlot = this.fresh('s'); this.ins(resSlot + ' = stack_alloc 8');
        const Lok = this.newLabel('AOK'), Lbad = this.newLabel('ABAD'), Lend = this.newLabel('AEND');
        this.fn.br(ok, Lok, Lbad);
        this.fn.block(Lok);
        const pv = this.fresh('r'); this.ins(pv + ' = load ' + val.reg + '+8 as ptr');
        this.ins('store ' + resSlot + '+0, ' + pv + ' as ptr'); this.ins('!' + pv);
        this.fn.jmp(Lend);
        this.fn.block(Lbad);
        let zv;
        if (t.k === 'obj') { zv = this.fresh('r'); const sz = Math.max(8, fieldsSize(t.fields)); this.ins(zv + ' = alloc ' + sz); this.ins('call @__ts_memzero(' + zv + ', ' + sz + ')'); }
        else { zv = this.fresh('r'); this.ins(zv + ' = alloc 16'); this.ins('store ' + zv + '+0, 0 as u64'); this.ins('store ' + zv + '+8, 0 as u64'); }
        this.ins('store ' + resSlot + '+0, ' + zv + ' as ptr'); this.ins('!' + zv);
        this.fn.jmp(Lend);
        this.fn.block(Lend);
        this.ins('!' + val.reg);
        const out = this.fresh('r'); this.ins(out + ' = load ' + resSlot + '+0 as ptr');
        return { reg: out, ty: t };
      }
      const v = this.fresh('r');
      this.ins(v + ' = load ' + val.reg + '+8 as ' + saTy(t));
      this.ins('!' + val.reg);
      return { reg: v, ty: t };
    }
    if (t.k === 'opt') {
      if (val.ty.k === 'null' || val.ty.k === 'undef') {
        const z = this.fresh('r'); this.ins(z + ' = 0');
        return { reg: z, ty: t, present: this.constI64(0) };
      }
      const inner = this.coerce(val, t.inner);
      return { reg: inner.reg, ty: t, present: inner.present || this.constI64(1) };
    }
    if (val.ty.k === 'opt' && t.k !== 'opt') {
      // present assumed (narrowed by user logic); drop present flag
      if (val.present) this.ins('!' + val.present);
      return { reg: val.reg, ty: val.ty.inner };
    }
    if (t.k === 'union') {
      let idx = t.opts.findIndex(o => typeKey(o) === typeKey(val.ty) || (o.k === 'num' && val.ty.k === 'enum') || (o.k === 'enum' && val.ty.k === 'num') || (o.k === 'lit' && o.base.k === val.ty.k) || (o.k === val.ty.k && o.k !== 'obj' && o.k !== 'cls'));
      if (idx < 0 && val.ty.k === 'obj') idx = t.opts.findIndex(o => o.k === 'obj' && val.ty.fields.every(f => f.symId != null || o.fields.some(g => g.name === f.name && g.symId == null)));
      if (idx < 0 && val.ty.k === 'obj') idx = t.opts.findIndex(o => o.k === 'obj');
      if (idx < 0) throw unsupported('UNION_COERCE', 'no union opt for ' + val.ty.k);
      if (idx >= 0) {
        const b = this.fresh('r');
        this.ins(b + ' = alloc 16');
        this.ins('store ' + b + '+0, ' + idx + ' as i64');
        this.ins('store ' + b + '+8, ' + val.reg + ' as ' + saTy(val.ty));
        this.ins('!' + val.reg);
        return { reg: b, ty: t };
      }
    }
    if (val.ty.k === 'union' && t.k !== 'union' && t.k !== 'any' && t.k !== 'opt') {
      const pay = this.fresh('r'); this.ins(pay + ' = load ' + val.reg + '+8 as i64');
      this.ins('!' + val.reg);
      if (t.k === 'bool') return { reg: pay, ty: t };
      if (t.k === 'num' || t.k === 'enum' || (t.k === 'lit' && t.base.k === 'num')) { const f = this.fresh('r'); this.ins(f + ' = bitcast ' + pay + ' as f64'); this.ins('!' + pay); return { reg: f, ty: t }; }
      if (t.k === 'null' || t.k === 'undef') { this.ins('!' + pay); return { reg: this.constI64(0), ty: t }; }
      const p = this.fresh('r'); this.ins(p + ' = bitcast ' + pay + ' as ptr'); this.ins('!' + pay);
      return { reg: p, ty: t };
    }
    if (val.ty.k === 'enum' && t.k === 'num') return { reg: val.reg, ty: NUM };
    if (val.ty.k === 'num' && t.k === 'enum') return { reg: val.reg, ty: t };
    if (val.ty.k === 'cls' && t.k === 'cls') return { reg: val.reg, ty: t }; // subclass -> base
    if (val.ty.k === 'obj' && t.k === 'obj') {
      // rebuild in the target layout (field order/presence may differ)
      const out = this.fresh('r');
      this.ins(out + ' = alloc ' + Math.max(8, fieldsSize(t.fields)));
      t.fields.forEach((tf, ti) => {
        const off = fieldOffset(t.fields, ti);
        const si = tf.symId != null ? val.ty.fields.findIndex(f => f.symId === tf.symId) : findField(val.ty.fields, tf.name);
        if (si >= 0) {
          const sf = val.ty.fields[si];
          const soff = fieldOffset(val.ty.fields, si);
          const fv = this.fresh('r');
          this.ins(fv + ' = load ' + val.reg + '+' + soff + ' as ' + saTy(fieldInner(sf)));
          let fp = null;
          if (fieldIsOpt(sf)) { fp = this.fresh('r'); this.ins(fp + ' = load ' + val.reg + '+' + (soff + 8) + ' as i64'); }
          const cv = this.coerce({ reg: fv, ty: fieldIsOpt(sf) ? optT(fieldInner(sf)) : sf.ty, present: fp }, fieldIsOpt(tf) ? optT(fieldInner(tf)) : tf.ty);
          this.ins('store ' + out + '+' + off + ', ' + cv.reg + ' as ' + saTy(fieldInner(tf)));
          this.ins('!' + cv.reg);
          if (fieldIsOpt(tf)) { this.ins('store ' + out + '+' + (off + 8) + ', ' + (cv.present || '1') + ' as i64'); if (cv.present) this.ins('!' + cv.present); }
        } else if (fieldIsOpt(tf)) {
          const z = zeroValue(this, fieldInner(tf));
          if (z) { this.ins('store ' + out + '+' + off + ', ' + z.reg + ' as ' + saTy(fieldInner(tf))); this.ins('!' + z.reg); }
          this.ins('store ' + out + '+' + (off + 8) + ', 0 as i64');
        } else {
          const z = zeroValue(this, tf.ty);
          if (z) { this.ins('store ' + out + '+' + off + ', ' + z.reg + ' as ' + saTy(tf.ty)); this.ins('!' + z.reg); }
        }
      });
      this.ins('!' + val.reg);
      return { reg: out, ty: t };
    }
    if (val.ty.k === 'arr' && t.k === 'arr') {
      // (pidx-census) array slots are laid out per the element type: num[]
      // stores raw f64, any[] stores tagged-pair pointers. Relabelling one
      // as the other leaves slots misread - arr[i] loads f64 bits as a
      // pointer and anyToStr segfaults (p_idx), or loads a pointer as f64
      // and prints garbage (C05/F04). The translator cannot rebox elements,
      // so reject when any is involved in the element change. Use `as` to
      // convert element-by-element explicitly.
      if (typeKey(val.ty.elem) !== typeKey(t.elem) && (val.ty.elem.k === 'any' || t.elem.k === 'any')) throw unsupported('ANY_ESCAPE', 'array element type changes across any boundary (6-7)');
      return { reg: val.reg, ty: t };
    }
    if (val.ty.k === 'tup' && t.k === 'arr') {
      const elems = val.ty.elems.map((et, i) => {
        const ev = this.fresh('r');
        this.ins(ev + ' = load ' + val.reg + '+' + (i * 8) + ' as ' + saTy(et));
        return { reg: ev, ty: et };
      });
      this.ins('!' + val.reg);
      const arr = buildArray(this, elems, t.elem);
      return { reg: arr, ty: t };
    }
    if (val.ty.k === 'arr' && t.k === 'tup') {
      const out = this.fresh('r');
      this.ins(out + ' = alloc ' + Math.max(8, t.elems.length * 8));
      const len = this.fresh('r'); this.ins(len + ' = load ' + val.reg + '+0 as u64');
      t.elems.forEach((et, i) => {
        const has = this.fresh('r'); this.ins(has + ' = ult ' + i + ', ' + len);
        const Lh = this.newLabel('TCH'), Lz = this.newLabel('TCZ'), LzT = this.newLabel('TCZT'), Ln = this.newLabel('TCN');
        this.fn.br(has, Lh, LzT);
        this.fn.block(Lh);
        const ev = this.fresh('r'); this.ins(ev + ' = load ' + val.reg + '+' + (16 + i * 8) + ' as ' + saTy(val.ty.elem));
        const cv = this.coerce({ reg: ev, ty: val.ty.elem }, et);
        this.ins('store ' + out + '+' + (i * 8) + ', ' + cv.reg + ' as ' + saTy(et)); this.ins('!' + cv.reg);
        this.fn.jmp(Ln);
        this.fn.block(LzT);
        this.fn.jmp(Lz);
        this.fn.block(Lz);
        const z = zeroValue(this, et);
        if (z) { this.ins('store ' + out + '+' + (i * 8) + ', ' + z.reg + ' as ' + saTy(et)); this.ins('!' + z.reg); }
        this.fn.jmp(Ln);
        this.fn.block(Ln);
      });
      this.ins('!' + len);
      this.ins('!' + val.reg);
      return { reg: out, ty: t };
    }
    if (val.ty.k === 'fn' && t.k === 'fn') return { reg: val.reg, ty: t };
    if (t.k === 'str' && val.ty.k === 'str') return val;
    // fallthrough: accept representation-compatible coercion
    return { reg: val.reg, ty: t };
  }
  boxAny(val) {
    const tag = { num: 0, str: 1, bool: 2, null: 3, undef: 4, arr: 5, obj: 6, cls: 6, fn: 7, sym: 8, enum: 0, tup: 5 }[val.ty.k];
    if (tag === undefined) { return val.reg; }
    const b = this.fresh('r');
    this.ins(b + ' = alloc 16');
    this.ins('store ' + b + '+0, ' + tag + ' as i64');
    if (val.ty.k === 'null' || val.ty.k === 'undef') {
      this.ins('store ' + b + '+8, 0 as i64');
      if (val.reg) this.ins('!' + val.reg);
    } else {
      this.ins('store ' + b + '+8, ' + val.reg + ' as ' + saTy(val.ty));
      this.ins('!' + val.reg);
    }
    return b;
  }
  constI64(n) { const r = this.fresh('r'); this.ins(r + ' = ' + n); return r; }
  constF64(x) {
    const r = this.fresh('r');
    // fmtFloat cannot express NaN/Infinity (it silently emitted 0.0/1.0);
    // emit the exact bit patterns instead (line D fix, see RESULT).
    if (Number.isNaN(x)) this.ins(r + ' = bitcast 9221120237041090561 as f64');
    else if (x === Infinity) this.ins(r + ' = bitcast 9218868437227405312 as f64');
    else if (x === -Infinity) this.ins(r + ' = bitcast 18444492273895866368 as f64');
    else this.ins(r + ' = ' + fmtFloat(x));
    return r;
  }
  litStr(text) {
    const slot = strLitSlot(text);
    const off = slot * 8;
    const v = this.fresh('r');
    this.ins(v + ' = load rt+' + off + ' as ptr');
    return { reg: v, ty: STR };
  }
  // truthiness -> i1 register (caller drops)
  truthy(val) {
    const c = this.fresh('r');
    switch (val.ty.k) {
      case 'bool': this.ins(c + ' = ne ' + val.reg + ', 0'); this.ins('!' + val.reg); return c;
      case 'num': case 'enum': {
        const nz = this.fresh('r');
        this.ins(nz + ' = fcmp_ne ' + val.reg + ', 0.0');
        const self = this.fresh('r');
        this.ins(self + ' = fcmp_eq ' + val.reg + ', ' + val.reg);
        this.ins('!' + val.reg);
        this.ins(c + ' = and ' + nz + ', ' + self);
        this.ins('!' + nz); this.ins('!' + self);
        return c;
      }
      case 'str': {
        const n = this.fresh('r');
        this.ins(n + ' = load ' + val.reg + '+0 as u64');
        this.ins('!' + val.reg);
        this.ins(c + ' = ne ' + n + ', 0');
        this.ins('!' + n);
        return c;
      }
      case 'null': case 'undef': this.ins(c + ' = 0'); if (val.reg) this.ins('!' + val.reg); return c;
      case 'opt': {
        this.ins(c + ' = ne ' + val.present + ', 0');
        this.ins('!' + val.present);
        if (val.reg) this.ins('!' + val.reg);
        return c;
      }
      case 'any':
        // (pidx-census) an any value is a tagged-pair pointer, always
        // non-null - the default branch below judged every any truthy
        // (B03/I06b/I07b/I10b silent). Dispatch on the inner tag instead.
        return truthyTagged(this, val);
      default:
        this.ins(c + ' = ne ' + val.reg + ', 0'); this.ins('!' + val.reg); return c;
    }
  }
  isUndef(val) {
    // returns i1 reg; consumes val.reg
    const c = this.fresh('r');
    switch (val.ty.k) {
      case 'undef': this.ins(c + ' = 1'); if (val.reg) this.ins('!' + val.reg); return c;
      case 'null': this.ins(c + ' = 0'); if (val.reg) this.ins('!' + val.reg); return c;
      case 'num': case 'enum': {
        const bits = this.fresh('r');
        this.ins(bits + ' = bitcast ' + val.reg + ' as u64');
        this.ins('!' + val.reg);
        this.ins(c + ' = eq ' + bits + ', ' + UNDEF_NUM_BITS);
        this.ins('!' + bits);
        return c;
      }
      case 'opt': {
        this.ins(c + ' = eq ' + val.present + ', 0');
        this.ins('!' + val.present);
        if (val.reg) this.ins('!' + val.reg);
        return c;
      }
      default:
        this.ins(c + ' = eq ' + val.reg + ', 0'); this.ins('!' + val.reg); return c;
    }
  }
  undefSentinel(ty) {
    if (ty.k === 'num' || ty.k === 'enum') {
      const b = this.fresh('r');
      this.ins(b + ' = ' + UNDEF_NUM_BITS);
      const v = this.fresh('r');
      this.ins(v + ' = bitcast ' + b + ' as f64');
      this.ins('!' + b);
      return v;
    }
    if (ty.k === 'bool') return this.constI64(-1);
    const z = this.fresh('r'); this.ins(z + ' = 0'); return z;
  }
  toStr(val) {
    switch (val.ty.k) {
      case 'str': return val;
      case 'num': case 'enum': {
        const r = this.fresh('r');
        this.ins(r + ' = call @__ts_num_str(' + val.reg + ')');
        this.ins('!' + val.reg);
        return { reg: r, ty: STR };
      }
      case 'bool': {
        const r = this.fresh('r');
        this.ins(r + ' = call @__ts_bool_str(' + val.reg + ')');
        this.ins('!' + val.reg);
        return { reg: r, ty: STR };
      }
      case 'null': { if (val.reg) this.ins('!' + val.reg); const v = this.litStr('null'); return v; }
      case 'undef': { if (val.reg) this.ins('!' + val.reg); return this.litStr('undefined'); }
      case 'sym': {
        // "Symbol(" + desc + ")"
        const d = this.fresh('r');
        this.ins(d + ' = load ' + val.reg + '+0 as ptr');
        this.ins('!' + val.reg);
        const pre = this.litStr('Symbol(');
        const c1 = this.fresh('r');
        this.ins(c1 + ' = call @__ts_str_concat(' + pre.reg + ', ' + d + ')');
        this.ins('!' + pre.reg); this.ins('!' + d);
        const suf = this.litStr(')');
        const c2 = this.fresh('r');
        this.ins(c2 + ' = call @__ts_str_concat(' + c1 + ', ' + suf.reg + ')');
        this.ins('!' + c1); this.ins('!' + suf.reg);
        return { reg: c2, ty: STR };
      }
      case 'any': return this.anyToStr(val);
      case 'union': return unionToStr(this, val);
      case 'lit': return this.toStr({ reg: val.reg, ty: val.ty.base, present: val.present });
      case 'opt': {
        const inner = this.toStr({ reg: val.reg, ty: val.ty.inner });
        if (val.present) this.ins('!' + val.present);
        return inner;
      }
      default:
        throw unsupported('TOSTRING', 'String() of ' + val.ty.k);
    }
  }
  anyToStr(val) {
    const resSlot = this.fresh('s'); this.ins(resSlot + ' = stack_alloc 8');
    const tag = this.fresh('r');
    this.ins(tag + ' = load ' + val.reg + '+0 as i64');
    const pay = this.fresh('r');
    this.ins(pay + ' = load ' + val.reg + '+8 as i64');
    this.ins('!' + val.reg);
    const Lend = this.newLabel('TSEND');
    const Lfall = this.newLabel('TSFALL');
    const cases = [
      { tag: 0, ty: NUM }, { tag: 1, ty: STR }, { tag: 2, ty: BOOL },
      { tag: 3, ty: NULLT }, { tag: 4, ty: UNDEF },
    ];
    const chkLabels = cases.map(() => this.newLabel('TSC'));
    const doLabels = cases.map(() => this.newLabel('TSDO'));
    for (let i = 0; i < cases.length; i++) {
      if (i > 0) this.fn.block(chkLabels[i]);
      const cs = cases[i];
      const eq = this.fresh('r');
      this.ins(eq + ' = eq ' + tag + ', ' + cs.tag);
      this.fn.br(eq, doLabels[i], i + 1 < cases.length ? chkLabels[i + 1] : Lfall);
      this.fn.block(doLabels[i]);
      if (cs.ty.k === 'num') {
        const pv = this.fresh('r');
        this.ins(pv + ' = bitcast ' + pay + ' as f64');
        this.ins('!' + pay);
        const sv = this.toStr({ reg: pv, ty: NUM });
        this.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr');
        this.ins('!' + sv.reg);
      } else if (cs.ty.k === 'str') {
        const pv = this.fresh('r');
        this.ins(pv + ' = bitcast ' + pay + ' as ptr');
        this.ins('!' + pay);
        this.ins('store ' + resSlot + '+0, ' + pv + ' as ptr');
        this.ins('!' + pv);
      } else if (cs.ty.k === 'bool') {
        const sv = this.toStr({ reg: pay, ty: BOOL });
        this.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr');
        this.ins('!' + sv.reg);
      } else {
        this.ins('!' + pay);
        const sv = this.litStr(cs.ty.k === 'null' ? 'null' : 'undefined');
        this.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr');
        this.ins('!' + sv.reg);
      }
      this.fn.jmp(Lend);
    }
    this.fn.block(Lfall);
    this.ins('!' + pay);
    const fo = this.litStr('[object Object]');
    this.ins('store ' + resSlot + '+0, ' + fo.reg + ' as ptr');
    this.ins('!' + fo.reg);
    this.fn.jmp(Lend);
    this.fn.block(Lend);
    this.ins('!' + tag);
    const out = this.fresh('r');
    this.ins(out + ' = load ' + resSlot + '+0 as ptr');
    return { reg: out, ty: STR };
  }
}
export function fmtFloat(x) {
  if (Number.isNaN(x)) return '0.0';
  if (!Number.isFinite(x)) return x > 0 ? '1.0' : '-1.0';
  if (Number.isInteger(x) && Math.abs(x) < 1e15) return x.toFixed(1);
  let s = String(x);
  if (!/[.eE]/.test(s)) s += '.0';
  return s;
}

// ---------------- static expression typing (inference only) ----------------
export function mergeTypes(a, b) {
  if (!a) return b || ANY;
  if (!b) return a;
  if (typeKey(a) === typeKey(b)) return a;
  if (a.k === 'null' || a.k === 'undef') return b.k === 'opt' ? b : optT(b);
  if (b.k === 'null' || b.k === 'undef') return a.k === 'opt' ? a : optT(a);
  if (a.k === 'opt' && typeKey(a.inner) === typeKey(b)) return a;
  if (b.k === 'opt' && typeKey(b.inner) === typeKey(a)) return b;
  if ((a.k === 'num' && b.k === 'enum') || (a.k === 'enum' && b.k === 'num')) return NUM;
  if (a.k === 'lit' && b.k === 'lit') return unionT([a, b]);
  if (a.k === 'lit') return b.k === a.base.k ? b : unionT([a, b]);
  if (b.k === 'lit') return a.k === b.base.k ? a : unionT([a, b]);
  return unionT([a, b]);
}
export function typeOfExpr(c, e) {
  if (!e) return ANY;
  switch (e.type) {
    case 'Literal':
      if (typeof e.value === 'string') return STR;
      if (typeof e.value === 'number') return NUM;
      if (typeof e.value === 'boolean') return BOOL;
      if (e.value === null) return NULLT;
      return ANY;
    case 'TemplateLiteral': return STR;
    case 'Identifier': {
      if (e.name === 'undefined') return UNDEF;
      const v = c.lookup(e.name);
      if (v) return v.ty;
      const cap = c.captures.get(e.name);
      if (cap) return cap.ty;
      const rv = rtVarOf(c.fc, e.name);
      if (rv) return rv.ty;
      const fd = findFunction(c.fc, e.name);
      if (fd) return fnTypeOfFd(fd, null);
      return ANY;
    }
    case 'BinaryExpression': {
      switch (e.operator) {
        case '+': {
          const l = typeOfExpr(c, e.left), r = typeOfExpr(c, e.right);
          return (l.k === 'str' || r.k === 'str') ? STR : NUM;
        }
        case '==': case '!=': case '===': case '!==': case '<': case '>': case '<=': case '>=': case 'instanceof': return BOOL;
        default: return NUM;
      }
    }
    case 'LogicalExpression': return mergeTypes(typeOfExpr(c, e.left), typeOfExpr(c, e.right));
    case 'UnaryExpression':
      if (e.operator === 'typeof') return STR;
      if (e.operator === '!') return BOOL;
      if (e.operator === 'void') return UNDEF;
      return NUM;
    case 'UpdateExpression': return NUM;
    case 'AssignmentExpression': return typeOfExpr(c, e.right);
    case 'ConditionalExpression': return mergeTypes(typeOfExpr(c, e.consequent), typeOfExpr(c, e.alternate));
    case 'SequenceExpression': return typeOfExpr(c, e.expressions[e.expressions.length - 1]);
    case 'MemberExpression': return typeOfMember(c, e);
    case 'CallExpression': return typeOfCall(c, e);
    case 'NewExpression': {
      if (e.callee.type === 'Identifier') {
        if (e.callee.name === 'Date') return { k: 'date' };
        if (e.callee.name === 'Array') return typeOfArrayCtor(c, e);
        if (findClass(c.fc, e.callee.name)) {
          const targs = ((e.typeArguments && e.typeArguments.params) || []).map(a => resolveTypeNode(a, c.fc, new Set()));
          return clsT(e.callee.name, targs.length ? targs : null);
        }
      }
      return ANY;
    }
    case 'ObjectExpression': return literalShape(c, e);
    case 'ArrayExpression': {
      const ts = e.elements.filter(Boolean).map(el => el.type === 'SpreadElement' ? elemTyOf(typeOfExpr(c, el.argument), 0) : typeOfExpr(c, el));
      if (!ts.length) return arrT(ANY);
      let m = ts[0];
      for (let i = 1; i < ts.length; i++) m = mergeTypes(m, ts[i]);
      return arrT(m);
    }
    case 'ArrowFunctionExpression': case 'FunctionExpression': return fnTypeOfNode(e, c);
    case 'TSAsExpression': case 'TSSatisfiesExpression': return e.typeAnnotation ? resolveTypeNode(e.typeAnnotation, c.fc, new Set()) : typeOfExpr(c, e.expression);
    case 'TSNonNullExpression': { const t = typeOfExpr(c, e.expression); return t.k === 'opt' ? t.inner : t; }
    case 'AwaitExpression': return typeOfExpr(c, e.argument);
    case 'ThisExpression': return c.clsName ? clsT(c.clsName) : ANY;
    default: return ANY;
  }
}
export function fnTypeOfNode(node, c) {
  const tps = new Set([...((node.typeParameters && node.typeParameters.params) || []).map(p => p.name.name || p.name), ...((c && c.tps) || [])]);
  const params = (node.params || []).map(p => paramFromNode(p, c.fc, tps)).filter(Boolean);
  let ret = node.returnType ? resolveTypeNode(node.returnType.typeAnnotation, c.fc, tps) : ANY;
  if (ret.k === 'any' && node.body && !node.__inferring) {
    // infer the return type from the body so closure jobs use the natural
    // (unboxed) representation callers expect from contextual types
    try {
      node.__inferring = true;
      const probe = {
        fc: c.fc, tps, captures: (c && c.captures) || new Map(), typeEnv: (c && c.typeEnv) || {},
        lookup: (n) => {
          const p = params.find(p => p.name === n);
          if (p) return { ty: p.ty };
          return c && c.lookup ? c.lookup(n) : null;
        },
      };
      if (node.body.type !== 'BlockStatement') ret = typeOfExpr(probe, node.body);
      else {
        for (const n of walk(node.body)) {
          if (n.type === 'ReturnStatement' && n.argument) { ret = typeOfExpr(probe, n.argument); break; }
        }
      }
    } catch (e) { ret = ANY; } finally { node.__inferring = false; }
  }
  return fnT(params, ret);
}
export function fnTypeOfFd(fd, typeEnv) {
  const sig = fd.impl ? fd.impl.sig : fd.sigs[0];
  if (!sig) return fnT([], ANY);
  let params = sig.params, ret = sig.retTy;
  if (!ret && fd.impl && fd.impl.node.body && fd.impl.node.body.type === 'BlockStatement') {
    for (const n of walk(fd.impl.node.body)) {
      if (n.type === 'ReturnStatement' && n.argument) {
        const a = n.argument;
        if (a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression') ret = fnTypeOfNode(a, { fc: fd.fc });
        else if (a.type === 'Literal') ret = typeof a.value === 'string' ? STR : typeof a.value === 'number' ? NUM : BOOL;
        else if (a.type === 'NewExpression' && a.callee.type === 'Identifier') ret = clsT(a.callee.name);
        else if (a.type === 'ObjectExpression') ret = literalShape({ fc: fd.fc, lookup: () => null, captures: new Map() }, a);
        if (ret) break;
      }
    }
  }
  ret = ret || ANY;
  if (typeEnv) { params = params.map(p => ({ ...p, ty: substType(p.ty, typeEnv) })); ret = substType(ret, typeEnv); }
  return fnT(params, ret);
}
export function typeOfMember(c, e) {
  const mn = memberName(e);
  const ot = typeOfExpr(c, e.object);
  if (e.object.type === 'Identifier') {
    const en = findEnum(c.fc, e.object.name);
    if (en) return NUM;
    if (e.object.name === 'Math' && mn && ['PI', 'E', 'LN2', 'LN10', 'LOG2E', 'LOG10E', 'SQRT1_2', 'SQRT2'].includes(mn)) return NUM;
    if (e.object.name === 'Number' && mn && ['MAX_SAFE_INTEGER', 'MIN_SAFE_INTEGER', 'MAX_VALUE', 'MIN_VALUE', 'EPSILON', 'POSITIVE_INFINITY', 'NEGATIVE_INFINITY', 'NaN'].includes(mn)) return NUM;
    const ci = findClass(c.fc, e.object.name);
    if (ci && mn) {
      const sf = ci.statics.fields.find(f => f.name === mn);
      if (sf) return sf.ty;
      const sm = ci.statics.methods.get(mn + ':method') || ci.statics.methods.get(mn + ':get');
      if (sm) return fnTypeOfNode(sm.node.value, c);
    }
  }
  switch (ot.k) {
    case 'arr': return mn === 'length' ? NUM : ot.elem;
    case 'tup': {
      if (mn === 'length') return NUM;
      if (e.computed && e.property.type === 'Literal' && typeof e.property.value === 'number') return ot.elems[e.property.value] || ANY;
      if (mn !== null && /^\d+$/.test(mn)) return ot.elems[parseInt(mn, 10)] || ANY;
      return ANY;
    }
    case 'str': return mn === 'length' ? NUM : STR;
    case 'obj': { if (mn === 'hasOwnProperty') return BOOL; if (mn === 'toString') return STR; if (mn === 'valueOf') return ot; const i = mn ? findField(ot.fields, mn) : -1; return i >= 0 ? (fieldIsOpt(ot.fields[i]) ? optT(ot.fields[i].ty) : ot.fields[i].ty) : ANY; }
    case 'cls': {
      const ci = findClass(c.fc, ot.name);
      if (ci && mn) {
        const lay = classLayout(ci);
        const f = lay.fields.find(x => x.name === mn);
        if (f) return f.ty;
        const md = [...ci.methods.values()].find(m => m.name === mn);
        if (md) return fnTypeOfNode(md.node.value, c);
      }
      return ANY;
    }
    case 'opt': { const inner = typeOfMember(c, { ...e, object: { type: 'Identifier', name: '__x' } }); return inner; }
    default: return ANY;
  }
}

// ---------------- Array constructor typing (gap #2) ----------------
// Static type of an Array(...) / new Array(...) call. A bare length form
// types as arrT(ANY) — the element type is fixed by its immediate use
// (Array(n).fill(v) re-types via the fill case in typeOfCall's arr switch).
export function typeOfArrayCtor(c, e) {
  const args = e.arguments || [];
  if (!args.length) return arrT(ANY);
  if (args.length === 1) {
    const at = typeOfExpr(c, args[0]);
    if (at.k === 'num' || at.k === 'enum' || (at.k === 'lit' && at.base && at.base.k === 'num')) return arrT(ANY);
    return arrT(at.k === 'lit' ? at.base : at);
  }
  let m = typeOfExpr(c, args[0]);
  for (let i = 1; i < args.length; i++) m = mergeTypes(m, typeOfExpr(c, args[i]));
  return arrT(m.k === 'lit' ? m.base : m);
}
export function typeOfArrayFrom(c, e) {
  const args = e.arguments || [];
  const src = args[0];
  const mapfn = args[1];
  if (!src) return arrT(ANY);
  const srcTy = typeOfExpr(c, src);
  if (mapfn) {
    const srcElem = srcTy.k === 'arr' ? srcTy.elem : UNDEF;
    annotateCbParams(mapfn, [{ ty: srcElem }, { ty: NUM }, { ty: srcTy }]);
    const ct = typeOfExpr(c, mapfn);
    return arrT(ct.k === 'fn' ? ct.ret : ANY);
  }
  if (srcTy.k === 'arr') return srcTy;
  return arrT(UNDEF);
}

export function typeOfCall(c, e) {
  const callee = e.callee;
  if (callee.type === 'Identifier') {
    if (callee.name === 'String') return STR;
    if (callee.name === 'Number') return NUM;
    if (callee.name === 'Boolean') return BOOL;
    if (callee.name === 'Symbol') return SYM;
    if (callee.name === 'Array') return typeOfArrayCtor(c, e);
    if (callee.name === 'parseInt' || callee.name === 'parseFloat') return NUM;
    if (callee.name === 'isNaN' || callee.name === 'isFinite') return BOOL;
    if (callee.name === 'encodeURIComponent' || callee.name === 'decodeURIComponent') return STR;
    const fd = findFunction(c.fc, callee.name);
    if (fd) { const t = fnTypeOfFd(fd, inferTypeArgs(c, e, fd)); return t.ret; }
    const v = c.lookup(callee.name) || (c.captures.get(callee.name) ? { ty: c.captures.get(callee.name).ty } : null);
    if (v && v.ty.k === 'fn') return v.ty.ret;
    const rv = rtVarOf(c.fc, callee.name);
    if (rv && rv.ty.k === 'fn') return rv.ty.ret;
    return ANY;
  }
  if (callee.type === 'MemberExpression') {
    const mn = memberName(callee);
    const ot = typeOfExpr(c, callee.object);
    if (callee.object.type === 'Identifier') {
      if (callee.object.name === 'Math') return NUM;
      if (callee.object.name === 'JSON') {
        if (mn === 'stringify') return STR;
        if (mn === 'parse' && e.arguments && e.arguments.length) {
          const a = e.arguments[0];
          let text = null;
          if (a.type === 'Literal' && typeof a.value === 'string') text = a.value;
          else if (a.type === 'TemplateLiteral' && !a.expressions.length) text = a.quasis.map(q => q.value.cooked || '').join('');
          if (text !== null) { try { return jsTypeOf(JSON.parse(text)); } catch (err) { return ANY; } }
        }
        return ANY;
      }
      if (callee.object.name === 'Number') return (mn === 'isInteger' || mn === 'isFinite' || mn === 'isNaN') ? BOOL : NUM;
      if (callee.object.name === 'Object') {
        if (mn === 'keys' || mn === 'getOwnPropertyNames') return arrT(STR);
        if (mn === 'hasOwn') return BOOL;
        if (mn === 'freeze' && e.arguments && e.arguments.length) return typeOfExpr(c, e.arguments[0]);
        if (mn === 'create' && e.arguments && e.arguments.length && e.arguments[0].type === 'Literal' && e.arguments[0].value === null) return objT([]);
        if (mn === 'values' || mn === 'entries' || mn === 'fromEntries') {
          const at = e.arguments && e.arguments.length ? typeOfExpr(c, e.arguments[0]) : ANY;
          if (mn === 'fromEntries') {
            const a = e.arguments && e.arguments[0];
            if (a && a.type === 'ArrayExpression') {
              const byName = new Map();
              let okAll = true;
              for (const el of a.elements) {
                if (!el || el.type !== 'ArrayExpression' || el.elements.length !== 2) { okAll = false; break; }
                const k = el.elements[0];
                if (!k || k.type !== 'Literal' || typeof k.value !== 'string') { okAll = false; break; }
                byName.set(k.value, typeOfExpr(c, el.elements[1]));
              }
              if (okAll) return objT([...byName.entries()].map(([name, ty]) => ({ name, ty, opt: false })));
            }
            return ANY;
          }
          let fields = null;
          if (at.k === 'obj') fields = at.fields;
          else if (at.k === 'cls') { const ci = findClass(c.fc, at.name); if (ci) fields = classLayout(ci).fields; }
          if (!fields) return arrT(ANY);
          const named = fields.filter(f => f.symId == null);
          const tys = [];
          for (const f of named) { const ft = fieldInner(f); if (!tys.some(x => typeKey(x) === typeKey(ft))) tys.push(ft); }
          const valTy = !tys.length ? ANY : tys.length === 1 ? tys[0] : unionT(tys);
          return mn === 'values' ? arrT(valTy) : arrT(tupT([STR, valTy]));
        }
        return ANY;
      }
      if (callee.object.name === 'Date') return NUM;
      if (callee.object.name === 'Array') {
        if (mn === 'isArray') return BOOL;
        if (mn === 'from') return typeOfArrayFrom(c, e);
        if (mn === 'of') {
          const ts = (e.arguments || []).map(a => typeOfExpr(c, a));
          if (!ts.length) return arrT(ANY);
          let m = ts[0];
          for (let i = 1; i < ts.length; i++) m = mergeTypes(m, ts[i]);
          return arrT(m.k === 'lit' ? m.base : m);
        }
        return ANY;
      }
      if (callee.object.name === 'console') return VOID;
    }
    if (ot.k === 'date') return mn === 'toISOString' ? STR : NUM;
    if (ot.k === 'str') return mn === 'split' ? arrT(STR) : (mn === 'indexOf' || mn === 'lastIndexOf' || mn === 'charCodeAt' || mn === 'codePointAt' || mn === 'length' ? NUM : STR);
    if (ot.k === 'arr') {
      // line A: static return types of the array std methods (must agree with
      // the arrMethod emission in genMemberCall; genVarDecl types variables
      // from this, so a wrong entry silently mistypes the result)
      switch (mn) {
        case 'join': case 'toString': return STR;
        case 'indexOf': case 'lastIndexOf': case 'findIndex': case 'push': case 'unshift': return NUM;
        case 'includes': case 'some': case 'every': return BOOL;
        case 'pop': case 'shift': case 'find': case 'at': return ot.elem;
        case 'map': { const cb = e.arguments && e.arguments[0]; if (cb) annotateCbParams(cb, [{ ty: ot.elem }, { ty: NUM }, { ty: ot }]); const ct = cb ? typeOfExpr(c, cb) : ANY; return arrT(ct.k === 'fn' ? ct.ret : ANY); }
        case 'flat': { const d = e.arguments && e.arguments[0] && e.arguments[0].type === 'Literal' && typeof e.arguments[0].value === 'number' ? Math.max(0, Math.floor(e.arguments[0].value)) : 1; let rt = ot; for (let i = 0; i < d && rt.elem && rt.elem.k === 'arr'; i++) rt = arrT(rt.elem.elem); return rt; }
        case 'flatMap': { const cb = e.arguments && e.arguments[0]; if (cb) annotateCbParams(cb, [{ ty: ot.elem }, { ty: NUM }, { ty: ot }]); const ct = cb ? typeOfExpr(c, cb) : ANY; return arrT(ct.k === 'fn' && ct.ret.k === 'arr' ? ct.ret.elem : ANY); }
        case 'reduce': case 'reduceRight': return e.arguments && e.arguments.length > 1 ? typeOfExpr(c, e.arguments[1]) : ot.elem;
        case 'forEach': return VOID;
        case 'fill': {
          // Array(n).fill(v): the fill value's type is the element type
          // (gap #2); a bare Array(n) types as arrT(ANY) statically.
          if (isArrayLengthCallNode(c, callee.object)) {
            const fv = e.arguments && e.arguments.length ? typeOfExpr(c, e.arguments[0]) : ANY;
            return arrT(fv.k === 'lit' ? fv.base : fv);
          }
          return ot;
        }
        default: return ot; // slice/concat/filter/reverse/sort/splice/fill/copyWithin: same array type
      }
    }
    if (ot.k === 'cls') {
      const ci = findClass(c.fc, ot.name);
      if (ci) { const md = [...ci.methods.values()].find(m => m.name === mn && m.kind === 'method'); if (md) return fnTypeOfNode(md.node.value, c).ret; }
    }
    if (ot.k === 'obj') { const i = mn ? findField(ot.fields, mn) : -1; if (i >= 0 && ot.fields[i].ty.k === 'fn') return ot.fields[i].ty.ret; }
    if (ot.k === 'fn') return ot.ret;
    return ANY;
  }
  return ANY;
}
// property key of an object-literal property: {name} or {symId}
export function propKeyOf(c, p) {
  const k = p.key;
  if (!p.computed) {
    if (k.type === 'PrivateIdentifier') return { name: '#' + k.name };
    return { name: k.name !== undefined ? k.name : String(k.value) };
  }
  if (k.type === 'Literal') return { name: String(k.value) };
  if (k.type === 'Identifier' && c.fc.symbols.has(k.name)) return { symId: c.fc.symbols.get(k.name) };
  if (k.type === 'Identifier') { const v = c.lookup(k.name); if (v && v.symId != null) return { symId: v.symId }; const cap = c.captures.get(k.name); if (cap && cap.symId != null) return { symId: cap.symId }; }
  throw unsupported('COMPUTED_KEY', 'computed property key');
}

// ---------------- cross-file lookup helpers ----------------
export function findFunction(fc, name) {
  if (fc.functions.has(name)) return fc.functions.get(name);
  if (fc.imports && fc.imports.has(name)) {
    const im = fc.imports.get(name);
    if (im.kind === 'value') { const fd = im.fc.functions.get(im.imported); if (fd) return fd; }
  }
  return null;
}
export function findClass(fc, name) {
  if (fc.classes.has(name)) return fc.classes.get(name);
  if (fc.imports && fc.imports.has(name)) {
    const im = fc.imports.get(name);
    if (im.kind === 'value') { const ci = im.fc.classes.get(im.imported); if (ci) return ci; }
  }
  if (G.classes.has(name)) return G.classes.get(name);
  return null;
}
export function findEnum(fc, name) {
  if (fc.enums.has(name)) return fc.enums.get(name);
  if (fc.imports && fc.imports.has(name)) {
    const im = fc.imports.get(name);
    if (im.kind === 'value') { const en = im.fc.enums.get(im.imported); if (en) return en; }
  }
  return null;
}
export function rtVarOf(fc, name, followImports = true) {
  const key = 'mod:' + fc.prefix + ':' + name;
  const rv = G.rtVars.get(key);
  if (rv) return rv;
  // cross-module read of an imported module-level binding: the exporting
  // file's segment initializer (genMain, load order) already materialised
  // the slot, so resolve the name through fc.imports. Writes must NOT use
  // this path (imported bindings are read-only): the assignment resolver
  // passes followImports=false and keeps UNBOUND_ASSIGN.
  if (followImports && fc.imports && fc.imports.has(name)) {
    const im = fc.imports.get(name);
    if (im.kind === 'value') {
      const key2 = 'mod:' + im.fc.prefix + ':' + im.imported;
      return G.rtVars.get(key2) || null;
    }
  }
  return null;
}
export function inferTypeArgs(c, callNode, fd) {
  // explicit type arguments on the call, else infer from argument types
  const map = {};
  const tp = fd.typeParams || [];
  if (!tp.length) return map;
  const explicit = (callNode.typeArguments && callNode.typeArguments.params) || (callNode.typeParameters && callNode.typeParameters.params) || [];
  if (explicit.length) {
    tp.forEach((t, i) => { if (explicit[i]) map[t] = resolveTypeNode(explicit[i], c.fc, new Set()); });
    return map;
  }
  const sig = fd.impl ? fd.impl.sig : fd.sigs[0];
  if (sig) {
    const args = callNode.arguments || [];
    const lastP = sig.params[sig.params.length - 1];
    args.forEach((a, i) => {
      const p = sig.params[i] || (lastP && lastP.rest ? lastP : null);
      if (!p) return;
      const at = typeOfExpr(c, a);
      if (p.rest && p.restArr && p.ty.k === 'tp') {
        if (!map[p.ty.name]) map[p.ty.name] = arrT(at);
        return;
      }
      collectTp(p.ty, at, map);
    });
  }
  return map;
}
function collectTp(pty, aty, map) {
  if (!pty) return;
  if (pty.k === 'tp') { if (!map[pty.name]) map[pty.name] = aty; return; }
  if (pty.k === 'arr' && aty.k === 'arr') collectTp(pty.elem, aty.elem, map);
  if (pty.k === 'arr' && aty.k === 'tup' && aty.elems.length) collectTp(pty.elem, aty.elems[0], map);
  if (pty.k === 'arr') collectTp(pty.elem, aty, map); // rest element inference
}

// ---------------- SA naming / codegen jobs ----------------
export function sanitize(s) { return s.replace(/[^A-Za-z0-9_]/g, '_'); }
export function fnSaName(fd) { return 'f_' + sanitize(fd.fc.prefix) + '_' + sanitize(fd.name); }
export function methodSaName(className, key) { return 'm_' + sanitize(className) + '_' + sanitize(key); }
export function ctorSaName(className) { return 'ctor_' + sanitize(className); }
export function vtConstName(saName) { return 'VT_' + saName; }
export function ensureVtConst(saName) {
  const key = 'vt:' + saName;
  if (G.constByKey.has(key)) return G.constByKey.get(key);
  const name = vtConstName(saName);
  G.consts.push('@const ' + name + ' = vtable { call = @' + saName + ' }');
  G.constByKey.set(key, name);
  return name;
}
export function ensureJob(job) {
  if (G.functions.has(job.saName)) return G.functions.get(job.saName);
  const info = { ...job };
  G.functions.set(job.saName, info);
  G.fnQueue.push(info);
  return info;
}
export function ensureDeclFunction(fd, typeEnv) {
  let saName = fnSaName(fd);
  const hasTp = fd.typeParams && fd.typeParams.length;
  if (hasTp) {
    const key = fd.typeParams.map(t => typeKey((typeEnv || {})[t] || ANY)).join(',');
    saName += '__' + G.instKey(key);
  }
  const ft = fnTypeOfFd(fd, typeEnv);
  return ensureJob({ kind: 'fn', saName, fd, fc: fd.fc, fnTy: ft, typeEnv: typeEnv || {} });
}
export function ensureMethod(ci, md, typeEnv) {
  const key = md.name + ':' + md.kind;
  let saName = methodSaName(ci.name, key);
  if (typeEnv && Object.keys(typeEnv).length) saName += '__' + G.instKey(Object.values(typeEnv).map(x => typeKey(x)).join(','));
  const ft = fnTypeOfNode(md.node.value, { fc: ci.fc, lookup: () => null, captures: new Map(), tps: ci.typeParams || [] });
  const subst = typeEnv && Object.keys(typeEnv).length ? fnT(ft.params.map(p => ({ ...p, ty: substType(p.ty, typeEnv) })), substType(ft.ret, typeEnv)) : ft;
  return ensureJob({ kind: 'method', saName, ci, md, fc: ci.fc, fnTy: subst, clsName: ci.name, typeEnv: typeEnv || {} });
}
export function ensureCtor(ci, typeEnv) {
  let saName = ctorSaName(ci.name);
  if (typeEnv && Object.keys(typeEnv).length) saName += '__' + G.instKey(Object.values(typeEnv).map(x => typeKey(x)).join(','));
  return ensureJob({ kind: 'ctor', saName, ci, fc: ci.fc, fnTy: fnT([], VOID), clsName: ci.name, typeEnv: typeEnv || {} });
}
G.instKey = function (s) {
  let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return 'i' + (h >>> 0).toString(36);
};
G.rtVars = new Map(); // key -> {ty, initNode, fc, name, key}

// ---------------- capture analysis ----------------
export function analyzeCaptures(c, fnNode, bodyStmts) {
  // returns {captures: Map name->{ty, cell, symId}, usesThis: bool}
  const bound = new Set();
  for (const p of fnNode.params || []) collectParamNames(p, bound);
  const scanDecls = (n) => {
    for (const x of walk(n)) {
      if (x.type === 'VariableDeclaration') for (const d of x.declarations) collectPatternNames(d.id, bound);
      if (x.type === 'FunctionDeclaration' && x.id) bound.add(x.id.name);
      if (x.type === 'ClassDeclaration' && x.id) bound.add(x.id.name);
      if (x.type === 'CatchClause' && x.param) collectPatternNames(x.param, bound);
    }
  };
  for (const st of bodyStmts || []) scanDecls(st);
  if (fnNode.body && fnNode.body.type !== 'BlockStatement') scanDecls(fnNode.body);
  const refs = new Set();
  let usesThis = false;
  const scanRefs = (n, inNestedFn) => {
    for (const x of walk(n)) {
      if (x.type === 'ThisExpression' && !inNestedFn) usesThis = true;
    }
  };
  const visitRefs = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(visitRefs); return; }
    if (n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration') {
      // nested non-arrow function: its own refs don't capture our locals except via its own analysis; skip body
      return;
    }
    if (n.type === 'Identifier') { refs.add(n.name); return; }
    if (n.type === 'ThisExpression') { usesThis = true; return; }
    for (const k of Object.keys(n)) {
      if (k === 'typeAnnotation' || k === 'returnType' || k === 'typeParameters' || k === 'superTypeParameters') continue;
      visitRefs(n[k]);
    }
  };
  for (const st of bodyStmts || []) visitRefs(st);
  if (fnNode.body && fnNode.body.type !== 'BlockStatement') visitRefs(fnNode.body);
  scanRefs(fnNode.body, false);
  const captures = new Map();
  for (const name of refs) {
    if (bound.has(name)) continue;
    const v = c.lookup(name);
    if (v) { if (v.rtKey) continue; captures.set(name, { ty: v.ty, cell: v.cell, symId: v.symId }); continue; }
    const cap = c.captures.get(name);
    if (cap) { captures.set(name, { ty: cap.ty, cell: cap.cell, symId: cap.symId, viaParent: true }); continue; }
  }
  return { captures, usesThis };
}
function collectParamNames(p, set) {
  if (!p) return;
  if (p.type === 'AssignmentPattern') return collectParamNames(p.left, set);
  if (p.type === 'RestElement') return collectParamNames(p.argument, set);
  if (p.type === 'TSParameterProperty') return collectParamNames(p.parameter, set);
  collectPatternNames(p, set);
}
function collectPatternNames(p, set) {
  if (!p) return;
  switch (p.type) {
    case 'Identifier': set.add(p.name); break;
    case 'ObjectPattern': for (const pr of p.properties) { if (pr.type === 'RestElement') collectPatternNames(pr.argument, set); else collectPatternNames(pr.value, set); } break;
    case 'ArrayPattern': for (const el of p.elements) if (el) collectPatternNames(el, set); break;
    case 'RestElement': collectPatternNames(p.argument, set); break;
    case 'AssignmentPattern': collectPatternNames(p.left, set); break;
  }
}

// ---------------- expression codegen ----------------
// A value: {reg, ty, present?, borrow?}. Owned regs must be dropped once.
// borrow=true marks param registers (rt/env/self) that the caller must not drop.
export function genExpr(c, e) {
  switch (e.type) {
    case 'Literal': {
      if (typeof e.value === 'string') return c.litStr(e.value);
      if (typeof e.value === 'number') return { reg: c.constF64(e.value), ty: NUM };
      if (typeof e.value === 'boolean') return { reg: c.constI64(e.value ? 1 : 0), ty: BOOL };
      if (e.value === null) return { reg: null, ty: NULLT };
      if (typeof e.value === 'bigint') throw unsupported('BIGINT', 'bigint literal (6-1b)');
      throw unsupported('LITERAL', 'literal ' + typeof e.value);
    }
    case 'Identifier': return genIdent(c, e);
    case 'ThisExpression': {
      if (c.captures.has('\0this')) {
        const cap = c.captures.get('\0this');
        const v = c.fresh('r');
        c.ins(v + ' = load env+' + cap.off + ' as ptr');
        return { reg: v, ty: cap.ty };
      }
      return { reg: 'self', ty: c.clsName ? clsT(c.clsName) : ANY, borrow: true };
    }
    case 'TemplateLiteral': {
      let acc = null;
      const push = (v) => {
        const sv = c.toStr(v);
        if (!acc) { acc = sv; return; }
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_str_concat(' + acc.reg + ', ' + sv.reg + ')');
        c.ins('!' + acc.reg); c.ins('!' + sv.reg);
        acc = { reg: r, ty: STR };
      };
      e.quasis.forEach((q, i) => {
        const txt = q.value.cooked !== null && q.value.cooked !== undefined ? q.value.cooked : q.value.raw;
        if (txt) push(c.litStr(txt));
        if (i < e.expressions.length) push(genExpr(c, e.expressions[i]));
      });
      if (!acc) acc = c.litStr('');
      return acc;
    }
    case 'BinaryExpression': return genBinary(c, e);
    case 'LogicalExpression': return genLogical(c, e);
    case 'UnaryExpression': return genUnary(c, e);
    case 'UpdateExpression': return genUpdate(c, e, false);
    case 'AssignmentExpression': return genAssign(c, e);
    case 'ConditionalExpression': {
      const test = genExpr(c, e.test);
      const cond = c.truthy(test);
      const resTy = mergeTypes(typeOfExpr(c, e.consequent), typeOfExpr(c, e.alternate));
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      let pslot = null;
      if (resTy.k === 'opt') { pslot = c.fresh('s'); c.ins(pslot + ' = stack_alloc 8'); }
      const Lt = c.newLabel('CT'), Lf = c.newLabel('CF'), Le = c.newLabel('CE');
      c.fn.br(cond, Lt, Lf);
      c.fn.block(Lt);
      let v1;
      withNarrowed(c, narrowBindings(c, e.test, true), () => { v1 = genExpr(c, e.consequent); });
      v1 = c.coerce(v1, resTy);
      c.ins('store ' + slot + '+0, ' + v1.reg + ' as ' + saTy(resTy));
      c.ins('!' + v1.reg);
      if (resTy.k === 'opt') { c.ins('store ' + pslot + '+0, ' + (v1.present || '1') + ' as i64'); if (v1.present) c.ins('!' + v1.present); }
      c.fn.jmp(Le);
      c.fn.block(Lf);
      let v2;
      withNarrowed(c, narrowBindings(c, e.test, false), () => { v2 = genExpr(c, e.alternate); });
      v2 = c.coerce(v2, resTy);
      c.ins('store ' + slot + '+0, ' + v2.reg + ' as ' + saTy(resTy));
      c.ins('!' + v2.reg);
      if (resTy.k === 'opt') { c.ins('store ' + pslot + '+0, ' + (v2.present || '1') + ' as i64'); if (v2.present) c.ins('!' + v2.present); }
      c.fn.jmp(Le);
      c.fn.block(Le);
      const out = { reg: c.fresh('r'), ty: resTy };
      c.ins(out.reg + ' = load ' + slot + '+0 as ' + saTy(resTy));
      if (resTy.k === 'opt') { out.present = c.fresh('r'); c.ins(out.present + ' = load ' + pslot + '+0 as i64'); }
      return out;
    }
    case 'SequenceExpression': {
      let v = null;
      for (const x of e.expressions) { if (v) c.dropV(v); v = genExpr(c, x); }
      return v;
    }
    case 'MemberExpression': return genMemberRead(c, e);
    case 'CallExpression': return genCall(c, e);
    case 'NewExpression': return genNew(c, e);
    case 'ObjectExpression': return genObjectLiteral(c, e);
    case 'ArrayExpression': return genArrayLiteral(c, e, null);
    case 'ArrowFunctionExpression': case 'FunctionExpression': return genFnValue(c, e, null);
    case 'TSAsExpression': {
      const target = resolveTypeNode(e.typeAnnotation, c.fc, new Set());
      let v = genExpr(c, e.expression);
      if (target.k === 'any') return c.coerce(v, ANY);
      if (v.ty.k === 'any') return c.coerce(v, target); // the explicit unsafe gate (6-7)
      return { reg: v.reg, ty: target, present: v.present, borrow: v.borrow };
    }
    case 'TSSatisfiesExpression': {
      const v = genExpr(c, e.expression);
      const target = resolveTypeNode(e.typeAnnotation, c.fc, new Set());
      return { reg: v.reg, ty: target.k === 'any' ? v.ty : target, present: v.present, borrow: v.borrow };
    }
    case 'TSNonNullExpression': {
      const v = genExpr(c, e.expression);
      if (v.ty.k === 'opt') { if (v.present) c.ins('!' + v.present); return { reg: v.reg, ty: v.ty.inner, borrow: v.borrow }; }
      return v;
    }
    case 'AwaitExpression': throw unsupported('ASYNC', 'await outside async (scan should have caught)');
    case 'SpreadElement': throw unsupported('SPREAD', 'spread in expression position');
    case 'ParenthesizedExpression': return genExpr(c, e.expression);
    default: throw unsupported('EXPR_' + e.type, 'expression form ' + e.type);
  }
}
export function genIdent(c, e) {
  const name = e.name;
  if (name === 'undefined') return { reg: null, ty: UNDEF };
  const v = c.lookup(name);
  if (v) {
    if (v.rtKey) return rtVarLoad(c, v.rtKey);
    return c.loadVar(v);
  }
  const cap = c.captures.get(name);
  if (cap) return loadCapture(c, cap);
  const rv = rtVarOf(c.fc, name);
  if (rv) return rtVarLoad(c, rv.key);
  if (c.fc.nsVars) {
    // namespace member used unqualified inside its own namespace body
  }
  const fd = findFunction(c.fc, name);
  if (fd) return fnValueOfDecl(c, fd, null);
  const ci = findClass(c.fc, name);
  if (ci) throw unsupported('CLASS_VALUE', 'class ' + name + ' used as a value');
  const en = findEnum(c.fc, name);
  if (en) throw unsupported('ENUM_VALUE_USE', 'enum ' + name + ' used as a value outside member access');
  if (name === 'NaN') return { reg: nonFiniteLit(c, 'nan'), ty: NUM };
  if (name === 'Infinity') return { reg: nonFiniteLit(c, 'inf'), ty: NUM };
  throw unsupported('UNBOUND', 'unbound identifier ' + name);
}
export function nonFiniteLit(c, kind) {
  // constF64 maps NaN/±Inf to placeholder literals (0.0/1.0), so non-finite
  // constants are materialised by a runtime division instead
  const num = c.fresh('r'); c.ins(num + ' = ' + (kind === 'nan' ? '0.0' : '1.0'));
  const den = c.fresh('r'); c.ins(den + ' = 0.0');
  const r = c.fresh('r'); c.ins(r + ' = fdiv ' + num + ', ' + den);
  c.ins('!' + num); c.ins('!' + den);
  if (kind === 'ninf') { const n2 = c.fresh('r'); c.ins(n2 + ' = fmul ' + r + ', -1.0'); c.ins('!' + r); return n2; }
  return r;
}
export function rtVarLoad(c, key) {
  const info = G.rtVars.get(key);
  if (info && info.ambient) {
    // `declare const` ambient value: supplied by the host environment as an
    // SA function @__ts_ambient_<name> linked at build time (012). If the
    // host provides no definition, `sa build` fails loudly — never a silent
    // zero. Only scalar ambients (string/number/boolean) are supported.
    const t = info.ty && info.ty.k === 'lit' ? info.ty.base : info.ty;
    if (!t || (t.k !== 'str' && t.k !== 'num' && t.k !== 'bool'))
      throw unsupported('AMBIENT_TYPE', 'ambient declare const of type ' + (t && t.k));
    const v = c.fresh('r');
    c.ins(v + ' = call @__ts_ambient_' + info.name + '()');
    return { reg: v, ty: info.ty };
  }
  const off = rtSlot(key) * 8;
  const v = c.fresh('r');
  c.ins(v + ' = load rt+' + off + ' as ' + saTyVal(info.ty));
  if (info.ty.k === 'opt') {
    const poff = rtSlot(key + '#p') * 8;
    const p = c.fresh('r');
    c.ins(p + ' = load rt+' + poff + ' as i64');
    return { reg: v, ty: info.ty, present: p };
  }
  return { reg: v, ty: info.ty };
}
export function rtVarStore(c, key, val) {
  const info = G.rtVars.get(key);
  if (info && info.ambient) throw unsupported('AMBIENT_ASSIGN', 'assignment to ambient declare const ' + info.name);
  val = c.coerce(val, info.ty);
  const off = rtSlot(key) * 8;
  c.ins('store rt+' + off + ', ' + val.reg + ' as ' + saTyVal(info.ty));
  c.ins('!' + val.reg);
  if (info.ty.k === 'opt') {
    const poff = rtSlot(key + '#p') * 8;
    c.ins('store rt+' + poff + ', ' + (val.present || '1') + ' as i64');
    if (val.present) c.ins('!' + val.present);
  }
}
export function loadCapture(c, cap) {
  if (cap.cell) {
    const cp = c.fresh('r');
    c.ins(cp + ' = load env+' + cap.off + ' as ptr');
    const v = c.fresh('r');
    c.ins(v + ' = load ' + cp + '+0 as ' + saTyVal(cap.ty));
    c.ins('!' + cp);
    return { reg: v, ty: cap.ty };
  }
  const v = c.fresh('r');
  c.ins(v + ' = load env+' + cap.off + ' as ' + saTyVal(cap.ty));
  if (cap.ty.k === 'opt') {
    const p = c.fresh('r');
    c.ins(p + ' = load env+' + (cap.off + 8) + ' as i64');
    return { reg: v, ty: cap.ty, present: p };
  }
  return { reg: v, ty: cap.ty };
}
export function fnValueOfDecl(c, fd, typeEnv) {
  const info = ensureDeclFunction(fd, typeEnv);
  const vtName = ensureVtConst(info.saName);
  const fv = c.fresh('r');
  c.ins(fv + ' = alloc 24');
  c.ins('store ' + fv + '+0, 0 as ptr');
  const va = c.fresh('r');
  c.ins(va + ' = &' + vtName);
  c.ins('store ' + fv + '+8, ' + va + ' as ptr');
  c.ins('!' + va);
  c.ins('store ' + fv + '+16, ' + info.fnTy.params.length + ' as i64');
  return { reg: fv, ty: info.fnTy };
}
// create a closure value from a function job info + env register (env reg consumed? no: stored, caller drops)
export function closureValue(c, info, envReg) {
  const vtName = ensureVtConst(info.saName);
  const fv = c.fresh('r');
  c.ins(fv + ' = alloc 24');
  c.ins('store ' + fv + '+0, ' + (envReg || '0') + ' as ptr');
  const va = c.fresh('r');
  c.ins(va + ' = &' + vtName);
  c.ins('store ' + fv + '+8, ' + va + ' as ptr');
  c.ins('!' + va);
  c.ins('store ' + fv + '+16, ' + info.fnTy.params.length + ' as i64');
  return { reg: fv, ty: info.fnTy };
}
export function genFnValue(c, node, hintTy) { return genFnValueInternal(c, node, hintTy, null); }
export function genFnValueInternal(c, node, hintTy, thisOverride) {
  const { captures, usesThis } = analyzeCaptures(c, node, node.body && node.body.type === 'BlockStatement' ? node.body.body : null);
  const capList = [...captures.entries()];
  let off = 0; const capLayout = new Map();
  for (const [name, cap] of capList) { capLayout.set(name, { ...cap, off }); off += cap.ty.k === 'opt' && !cap.cell ? 16 : 8; }
  if ((usesThis && node.type === 'ArrowFunctionExpression') || thisOverride) {
    const thisTy = thisOverride ? thisOverride.ty : (c.clsName ? clsT(c.clsName) : ANY);
    capLayout.set('\0this', { ty: thisTy, off, isThis: true });
    off += 8;
  }
  const saName = 'anon_' + (G.anonN++);
  let fnTy = hintTy ? mergeHint(node, hintTy, c) : fnTypeOfNode(node, c);
  const info = ensureJob({ kind: 'closure', saName, node, fc: c.fc, fnTy, captures: capLayout, clsName: c.clsName });
  let envReg = null;
  if (off > 0) {
    envReg = c.fresh('r');
    c.ins(envReg + ' = alloc ' + off);
    for (const [name, cap] of capLayout) {
      if (cap.isThis) {
        if (thisOverride) {
          c.ins('store ' + envReg + '+' + cap.off + ', ' + thisOverride.reg + ' as ptr');
        } else {
          const tv = genExpr(c, { type: 'ThisExpression' });
          c.ins('store ' + envReg + '+' + cap.off + ', ' + tv.reg + ' as ptr');
          if (!tv.borrow) c.ins('!' + tv.reg);
        }
      } else if (cap.cell) {
        const src = c.lookup(name);
        const cp = c.fresh('r');
        c.ins(cp + ' = load ' + src.slot + '+0 as ptr');
        c.ins('store ' + envReg + '+' + cap.off + ', ' + cp + ' as ptr');
        c.ins('!' + cp);
      } else if (cap.viaParent) {
        const pv = loadCapture(c, c.captures.get(name));
        c.ins('store ' + envReg + '+' + cap.off + ', ' + pv.reg + ' as ' + saTyVal(cap.ty));
        c.ins('!' + pv.reg);
        if (cap.ty.k === 'opt') { c.ins('store ' + envReg + '+' + (cap.off + 8) + ', ' + (pv.present || '1') + ' as i64'); if (pv.present) c.ins('!' + pv.present); }
      } else {
        const src = c.lookup(name);
        const pv = c.loadVar(src);
        c.ins('store ' + envReg + '+' + cap.off + ', ' + pv.reg + ' as ' + saTyVal(cap.ty));
        c.ins('!' + pv.reg);
        if (cap.ty.k === 'opt') { c.ins('store ' + envReg + '+' + (cap.off + 8) + ', ' + (pv.present || '1') + ' as i64'); if (pv.present) c.ins('!' + pv.present); }
      }
    }
  }
  const fv = closureValue(c, info, envReg);
  if (envReg) c.ins('!' + envReg);
  return fv;
}
export function mergeFnTypes(own, hint) {
  if (!own || own.k !== 'fn') return hint || own;
  if (!hint || hint.k !== 'fn') return own;
  const n = Math.max(own.params.length, hint.params.length);
  const params = [];
  for (let i = 0; i < n; i++) {
    const a = own.params[i], b = hint.params[i];
    if (a && b) params.push({ ...a, ty: (a.ty.k === 'any' || a.ty.k === 'unknown') ? b.ty : a.ty });
    else params.push(a || b);
  }
  const ret = (own.ret.k === 'any' || own.ret.k === 'unknown') ? hint.ret : own.ret;
  return fnT(params, ret);
}
export function mergeHint(node, hintTy, c) {
  const tps = new Set(((node.typeParameters && node.typeParameters.params) || []).map(p => p.name.name || p.name));
  const own = fnTypeOfNode(node, c);
  const params = own.params.map((p, i) => {
    const hp = hintTy.params[i] || (hintTy.params.length && hintTy.params[hintTy.params.length - 1].rest ? hintTy.params[hintTy.params.length - 1] : null);
    if (!hp) return p;
    return { ...p, ty: p.ty.k === 'any' ? hp.ty : p.ty, rest: p.rest };
  });
  void tps;
  return fnT(params, own.ret && own.ret.k !== 'any' ? own.ret : hintTy.ret);
}
export function literalShape(c, e) {
  const fields = [];
  const lits = {};
  const indexOfKey = new Map();
  const keyOf = (name, symId) => symId != null ? 's:' + symId : 'n:' + name;
  const putField = (name, symId, ty, opt, kind) => {
    const k = keyOf(name, symId);
    if (indexOfKey.has(k)) {
      // later occurrence wins the value; the slot stays at first position
      const ix = indexOfKey.get(k);
      fields[ix] = { ...fields[ix], ty, opt, kind };
      return ix;
    }
    indexOfKey.set(k, fields.length);
    fields.push({ name, symId, ty, opt, kind });
    return fields.length - 1;
  };
  for (const p of e.properties) {
    if (p.type === 'SpreadElement') {
      const sty = typeOfExpr(c, p.argument);
      let sfields = null;
      if (sty.k === 'obj') sfields = sty.fields;
      else if (sty.k === 'cls') { const ci = findClass(c.fc, sty.name); if (ci) sfields = classLayout(ci).fields; }
      else throw unsupported('SPREAD_TYPE', 'object spread of ' + sty.k);
      for (const sf of sfields) {
        if (sf.symId != null) putField(null, sf.symId, fieldInner(sf), fieldIsOpt(sf), sf.kind || 'data');
        else {
          putField(sf.name, null, fieldInner(sf), fieldIsOpt(sf), sf.kind || 'data');
          if (sty.lits && Object.prototype.hasOwnProperty.call(sty.lits, sf.name)) lits[sf.name] = sty.lits[sf.name];
          else delete lits[sf.name];
        }
      }
      continue;
    }
    if (p.type === 'ObjectMethod') {
      putField(p.key.name || p.key.value, null, fnTypeOfNode(p, c), false, 'method');
      continue;
    }
    const key = propKeyOf(c, p);
    const isFn = p.value && (p.value.type === 'ArrowFunctionExpression' || p.value.type === 'FunctionExpression');
    const kind = p.kind === 'get' ? 'get' : p.kind === 'set' ? 'set' : (isFn ? 'method' : 'data');
    const fty = p.kind === 'get' || p.kind === 'set' ? fnTypeOfNode(p.value, c) : typeOfExpr(c, p.value);
    if (key.symId != null) putField(null, key.symId, fty, false, kind);
    else {
      putField(key.name, null, fty, false, kind);
      if (p.value && p.value.type === 'Literal' && (typeof p.value.value === 'string' || typeof p.value.value === 'number' || typeof p.value.value === 'boolean')) lits[key.name] = p.value.value;
      else delete lits[key.name];
    }
  }
  return objT(fields, Object.keys(lits).length ? lits : null);
}

// ---------------- operators ----------------
export function strictEq(c, l, r, negate) {
  const out = c.fresh('r');
  const finish = (reg) => { if (negate) { const n = c.fresh('r'); c.ins(n + ' = eq ' + reg + ', 0'); c.ins('!' + reg); return n; } return reg; };
  if (l.ty.k === 'any' || r.ty.k === 'any' || l.ty.k === 'union' || r.ty.k === 'union') {
    return finish(taggedEq(c, l, r));
  }
  if (l.ty.k === 'opt' || r.ty.k === 'opt') {
    const res = optEq(c, l, r, false);
    return finish(res.reg);
  }
  if ((l.ty.k === 'null' || l.ty.k === 'undef') || (r.ty.k === 'null' || r.ty.k === 'undef')) {
    const same = l.ty.k === r.ty.k;
    if (l.reg) c.ins('!' + l.reg);
    if (r.reg) c.ins('!' + r.reg);
    c.ins(out + ' = ' + (same ? 1 : 0));
    return finish(out);
  }
  if (l.ty.k === 'str' && r.ty.k === 'str') {
    c.ins(out + ' = call @__ts_str_eq(' + l.reg + ', ' + r.reg + ')');
    c.ins('!' + l.reg); c.ins('!' + r.reg);
    return finish(out);
  }
  if ((l.ty.k === 'num' || l.ty.k === 'enum') && (r.ty.k === 'num' || r.ty.k === 'enum')) {
    c.ins(out + ' = fcmp_eq ' + l.reg + ', ' + r.reg);
    c.ins('!' + l.reg); c.ins('!' + r.reg);
    return finish(out);
  }
  if (l.ty.k === 'date' || r.ty.k === 'date') {
    c.ins(out + ' = fcmp_eq ' + l.reg + ', ' + r.reg);
    c.ins('!' + l.reg); c.ins('!' + r.reg);
    return finish(out);
  }
  // pointer-like and bool identity
  c.ins(out + ' = eq ' + l.reg + ', ' + r.reg);
  c.ins('!' + l.reg); c.ins('!' + r.reg);
  return finish(out);
}
export function taggedEq(c, l, r) {
  // equality for union/any tagged values; concrete side gets boxed first
  if (l.ty.k !== 'union' && l.ty.k !== 'any') l = { reg: boxForEq(c, l, r.ty), ty: r.ty };
  if (r.ty.k !== 'union' && r.ty.k !== 'any') r = { reg: boxForEq(c, r, l.ty), ty: l.ty };
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  c.ins('store ' + resSlot + '+0, 0 as i64');
  const lt = c.fresh('r'); c.ins(lt + ' = load ' + l.reg + '+0 as i64');
  const rt = c.fresh('r'); c.ins(rt + ' = load ' + r.reg + '+0 as i64');
  const te = c.fresh('r'); c.ins(te + ' = eq ' + lt + ', ' + rt);
  c.ins('!' + lt); c.ins('!' + rt);
  const Ldo = c.newLabel('TEQ'), Le = c.newLabel('TEE'), LeT = c.newLabel('TEET');
  c.fn.br(te, Ldo, LeT);
  c.fn.block(Ldo);
  // tags equal: compare payloads typed by tag
  const tag = c.fresh('r'); c.ins(tag + ' = load ' + l.reg + '+0 as i64');
  const lp = c.fresh('r'); c.ins(lp + ' = load ' + l.reg + '+8 as i64');
  const rp = c.fresh('r'); c.ins(rp + ' = load ' + r.reg + '+8 as i64');
  c.ins('!' + l.reg); c.ins('!' + r.reg);
  const opts = l.ty.k === 'union' ? l.ty.opts : [NUM, STR, BOOL, NULLT, UNDEF, arrT(ANY), objT([]), fnT([], ANY), SYM];
  const Lend2 = c.newLabel('TE2');
  let curTag = tag;
  opts.forEach((o, i) => {
    const isLast = i === opts.length - 1;
    const eq = c.fresh('r'); c.ins(eq + ' = eq ' + curTag + ', ' + i);
    const Lcase = c.newLabel('TEC'), Lnext = c.newLabel('TEN');
    c.fn.br(eq, Lcase, isLast ? Lend2 : Lnext);
    c.fn.block(Lcase);
    let cmp = null;
    const ok = o.k === 'lit' ? o.base.k : o.k;
    if (ok === 'num' || ok === 'enum') {
      const a = c.fresh('r'); c.ins(a + ' = bitcast ' + lp + ' as f64');
      const b = c.fresh('r'); c.ins(b + ' = bitcast ' + rp + ' as f64');
      cmp = c.fresh('r'); c.ins(cmp + ' = fcmp_eq ' + a + ', ' + b);
      c.ins('!' + a); c.ins('!' + b);
    } else if (ok === 'str') {
      const a = c.fresh('r'); c.ins(a + ' = bitcast ' + lp + ' as ptr');
      const b = c.fresh('r'); c.ins(b + ' = bitcast ' + rp + ' as ptr');
      cmp = c.fresh('r'); c.ins(cmp + ' = call @__ts_str_eq(' + a + ', ' + b + ')');
      c.ins('!' + a); c.ins('!' + b);
    } else if (o.k === 'null' || o.k === 'undef') {
      cmp = c.constI64(1);
    } else {
      cmp = c.fresh('r'); c.ins(cmp + ' = eq ' + lp + ', ' + rp);
    }
    const cv = c.fresh('r'); c.ins(cv + ' = zext ' + cmp + ' as i64');
    c.ins('!' + cmp);
    c.ins('store ' + resSlot + '+0, ' + cv + ' as i64');
    c.ins('!' + cv);
    c.fn.jmp(Lend2);
    if (!isLast) { c.fn.block(Lnext); }
  });
  c.fn.block(Lend2);
  c.ins('!' + tag); c.ins('!' + lp); c.ins('!' + rp);
  c.fn.jmp(Le);
  c.fn.block(LeT);
  c.fn.jmp(Le);
  c.fn.block(Le);
  const out = c.fresh('r');
  c.ins(out + ' = load ' + resSlot + '+0 as i64');
  return out;
}
function boxForEq(c, v, targetTy) {
  if (targetTy.k === 'union') {
    const idx = targetTy.opts.findIndex(o => typeKey(o) === typeKey(v.ty) || (o.k === 'num' && v.ty.k === 'enum'));
    if (idx >= 0) {
      const b = c.fresh('r');
      c.ins(b + ' = alloc 16');
      c.ins('store ' + b + '+0, ' + idx + ' as i64');
      c.ins('store ' + b + '+8, ' + v.reg + ' as ' + saTy(v.ty));
      c.ins('!' + v.reg);
      return b;
    }
  }
  return c.boxAny(v);
}
export function genBinary(c, e) {
  const op = e.operator;
  if (op === 'instanceof') {
    const l = genExpr(c, e.left);
    // (any-tighten) instanceof on any also leaked: it loads l.reg+0 as a
    // ptr and compares vtables, yielding a silent wrong result (false)
    // instead of rejecting. Per 6-7, reject here.
    if (l.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'instanceof on any/unknown (6-7)');
    if (e.right.type !== 'Identifier') throw unsupported('INSTANCEOF', 'rhs not a class');
    const ci = findClass(c.fc, e.right.name);
    if (!ci) throw unsupported('INSTANCEOF', 'rhs not a class');
    if (!l.reg) { return { reg: c.constI64(0), ty: BOOL }; }
    const vt = c.fresh('r');
    c.ins(vt + ' = load ' + l.reg + '+0 as ptr');
    c.ins('!' + l.reg);
    let acc = null;
    let cur = ci;
    const seen = new Set();
    while (cur && !seen.has(cur.name)) {
      seen.add(cur.name);
      const cv = c.rtLoad('vt:' + cur.name);
      const eq = c.fresh('r');
      c.ins(eq + ' = eq ' + vt + ', ' + cv);
      c.ins('!' + cv);
      if (!acc) acc = eq; else { const n = c.fresh('r'); c.ins(n + ' = or ' + acc + ', ' + eq); c.ins('!' + acc); c.ins('!' + eq); acc = n; }
      cur = cur.superName ? findClass(cur.fc, cur.superName) : null;
    }
    c.ins('!' + vt);
    const out = c.fresh('r');
    c.ins(out + ' = zext ' + acc + ' as i64');
    c.ins('!' + acc);
    return { reg: out, ty: BOOL };
  }
  let l = genExpr(c, e.left);
  let r = genExpr(c, e.right);
  // (any-tighten) equality ops returned early via strictEq/optEq before the
  // ANY_ESCAPE check below, so a bare equality on any leaked through and
  // broke closure codegen (trap 1007, e.g. linear_search). Per 6-7, reject
  // here, before any early return.
  if (l.ty.k === 'any' || r.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'binary ' + op + ' on any/unknown (6-7)');
  if (op === '===' || op === '!==') {
    if (l.ty.k === 'opt' || r.ty.k === 'opt') return optEq(c, l, r, op === '!==');
    const res = strictEq(c, l, r, op === '!==');
    return { reg: res, ty: BOOL };
  }
  if (op === '==' || op === '!=') {
    const lNullish = l.ty.k === 'null' || l.ty.k === 'undef' || l.ty.k === 'opt';
    const rNullish = r.ty.k === 'null' || r.ty.k === 'undef' || r.ty.k === 'opt';
    if (lNullish || rNullish) {
      const ln = isNullishVal(c, l), rn = isNullishVal(c, r);
      const eq = c.fresh('r'); c.ins(eq + ' = eq ' + ln + ', ' + rn);
      c.ins('!' + ln); c.ins('!' + rn);
      let out = c.fresh('r'); c.ins(out + ' = zext ' + eq + ' as i64'); c.ins('!' + eq);
      if (op === '!=') { const n = c.fresh('r'); c.ins(n + ' = eq ' + out + ', 0'); c.ins('!' + out); const o2 = c.fresh('r'); c.ins(o2 + ' = zext ' + n + ' as i64'); c.ins('!' + n); out = o2; }
      return { reg: out, ty: BOOL };
    }
    const res = strictEq(c, l, r, op === '!=');
    return { reg: res, ty: BOOL };
  }
  if (l.ty.k === 'any' || r.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'binary ' + op + ' on any/unknown (6-7)');
  if (l.ty.k === 'union' || r.ty.k === 'union') throw unsupported('UNION_OP', 'binary ' + op + ' on union value');
  if (l.ty.k === 'opt') { if (l.present) c.ins('!' + l.present); l = { reg: l.reg, ty: l.ty.inner }; }
  if (r.ty.k === 'opt') { if (r.present) c.ins('!' + r.present); r = { reg: r.reg, ty: r.ty.inner }; }
  return binaryOp(c, op, l, r);
}
function isNullishVal(c, v) {
  const out = c.fresh('r');
  if (v.ty.k === 'null' || v.ty.k === 'undef') { if (v.reg) c.ins('!' + v.reg); c.ins(out + ' = 1'); return out; }
  if (v.ty.k === 'opt') { c.ins(out + ' = eq ' + v.present + ', 0'); c.ins('!' + v.present); if (v.reg) c.ins('!' + v.reg); return out; }
  if (v.reg) c.ins('!' + v.reg);
  c.ins(out + ' = 0');
  return out;
}
export function optEq(c, l, r, negate) {
  const oneOpt = (o, x) => {
    // o: opt value, x: non-opt value -> boolean register (consumes both)
    if (x.ty.k === 'undef') {
      const out = c.fresh('r'); c.ins(out + ' = eq ' + o.present + ', 0');
      c.ins('!' + o.present); if (o.reg) c.ins('!' + o.reg); if (x.reg) c.ins('!' + x.reg);
      return out;
    }
    if (x.ty.k === 'null') {
      if (o.present) c.ins('!' + o.present); if (o.reg) c.ins('!' + o.reg); if (x.reg) c.ins('!' + x.reg);
      return c.constI64(0);
    }
    const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
    const chk = c.fresh('r'); c.ins(chk + ' = eq ' + o.present + ', 1'); c.ins('!' + o.present);
    const Lv = c.newLabel('OEV'), La = c.newLabel('OEA'), LaT = c.newLabel('OEAT'), Le = c.newLabel('OEE');
    c.fn.br(chk, Lv, LaT);
    c.fn.block(Lv);
    const eq = strictEq(c, { reg: o.reg, ty: o.ty.inner }, x, false);
    c.ins('store ' + resSlot + '+0, ' + eq + ' as i64'); c.ins('!' + eq);
    c.fn.jmp(Le);
    c.fn.block(LaT);
    c.fn.jmp(La);
    c.fn.block(La);
    if (o.reg) c.ins('!' + o.reg); if (x.reg) c.ins('!' + x.reg);
    c.ins('store ' + resSlot + '+0, 0 as i64');
    c.fn.jmp(Le);
    c.fn.block(Le);
    const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as i64');
    return out;
  };
  if (l.ty.k === 'opt' && r.ty.k !== 'opt') { const out = oneOpt(l, r); if (negate) { const n = c.fresh('r'); c.ins(n + ' = eq ' + out + ', 0'); c.ins('!' + out); return { reg: n, ty: BOOL }; } return { reg: out, ty: BOOL }; }
  if (r.ty.k === 'opt' && l.ty.k !== 'opt') { const out = oneOpt(r, l); if (negate) { const n = c.fresh('r'); c.ins(n + ' = eq ' + out + ', 0'); c.ins('!' + out); return { reg: n, ty: BOOL }; } return { reg: out, ty: BOOL }; }
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  const lp = l.ty.k === 'opt' ? l.present : c.constI64(1);
  const rp = r.ty.k === 'opt' ? r.present : c.constI64(1);
  const pe = c.fresh('r'); c.ins(pe + ' = eq ' + lp + ', ' + rp);
  const Lb = c.newLabel('OEB'), Ln = c.newLabel('OEN'), Le = c.newLabel('OEE');
  c.fn.br(pe, Lb, Ln);
  c.fn.block(Ln);
  if (l.reg) c.ins('!' + l.reg);
  if (r.reg) c.ins('!' + r.reg);
  c.ins('!' + lp); c.ins('!' + rp);
  c.ins('store ' + resSlot + '+0, 0 as i64');
  c.fn.jmp(Le);
  c.fn.block(Lb);
  // presence equal; if l present flag is 1 compare values, else equal
  const chk = c.fresh('r'); c.ins(chk + ' = eq ' + lp + ', 1');
  const Lv = c.newLabel('OEV'), La = c.newLabel('OEA');
  c.fn.br(chk, Lv, La);
  c.fn.block(La);
  if (l.reg) c.ins('!' + l.reg);
  if (r.reg) c.ins('!' + r.reg);
  c.ins('!' + lp); c.ins('!' + rp);
  c.ins('store ' + resSlot + '+0, 1 as i64');
  c.fn.jmp(Le);
  c.fn.block(Lv);
  c.ins('!' + lp); c.ins('!' + rp);
  const li = l.ty.k === 'opt' ? { reg: l.reg, ty: l.ty.inner } : l;
  const ri = r.ty.k === 'opt' ? { reg: r.reg, ty: r.ty.inner } : r;
  const eq = strictEq(c, li, ri, false);
  c.ins('store ' + resSlot + '+0, ' + eq + ' as i64');
  c.ins('!' + eq);
  c.fn.jmp(Le);
  c.fn.block(Le);
  let out = c.fresh('r');
  c.ins(out + ' = load ' + resSlot + '+0 as i64');
  if (negate) { const n = c.fresh('r'); c.ins(n + ' = eq ' + out + ', 0'); c.ins('!' + out); out = n; const z = c.fresh('r'); c.ins(z + ' = zext ' + out + ' as i64'); c.ins('!' + out); out = z; }
  return { reg: out, ty: BOOL };
}
export function binaryOp(c, op, l, r) {
  const out = c.fresh('r');
  const lk = l.ty.k, rk = r.ty.k;
  if (op === '+' && (lk === 'str' || rk === 'str')) {
    const ls = c.toStr(l), rs = c.toStr(r);
    c.ins(out + ' = call @__ts_str_concat(' + ls.reg + ', ' + rs.reg + ')');
    c.ins('!' + ls.reg); c.ins('!' + rs.reg);
    return { reg: out, ty: STR };
  }
  if (lk === 'str' || rk === 'str') {
    if (op === '<' || op === '>' || op === '<=' || op === '>=') throw unsupported('STRING_COMPARE', 'string relational compare');
    throw unsupported('STRING_OP', 'string operator ' + op);
  }
  const isNum = (lk === 'num' || lk === 'enum') && (rk === 'num' || rk === 'enum');
  if (isNum) {
    switch (op) {
      case '+': c.ins(out + ' = fadd ' + l.reg + ', ' + r.reg); break;
      case '-': c.ins(out + ' = fsub ' + l.reg + ', ' + r.reg); break;
      case '*': c.ins(out + ' = fmul ' + l.reg + ', ' + r.reg); break;
      case '/': c.ins(out + ' = fdiv ' + l.reg + ', ' + r.reg); break;
      case '%': c.ins(out + ' = call @__ts_mod(' + l.reg + ', ' + r.reg + ')'); break;
      case '<': case '>': case '<=': case '>=': {
        const m = { '<': 'fcmp_lt', '>': 'fcmp_gt', '<=': 'fcmp_le', '>=': 'fcmp_ge' }[op];
        const t = c.fresh('r');
        c.ins(t + ' = ' + m + ' ' + l.reg + ', ' + r.reg);
        c.ins('!' + l.reg); c.ins('!' + r.reg);
        c.ins(out + ' = zext ' + t + ' as i64');
        c.ins('!' + t);
        return { reg: out, ty: BOOL };
      }
      case '&': case '|': case '^': case '<<': case '>>': case '>>>': {
        const a = c.fresh('r'); c.ins(a + ' = fptosi ' + l.reg + ' as i64');
        const b = c.fresh('r'); c.ins(b + ' = fptosi ' + r.reg + ' as i64');
        c.ins('!' + l.reg); c.ins('!' + r.reg);
        const m = { '&': 'and', '|': 'or', '^': 'xor', '<<': 'shl', '>>': 'ashr', '>>>': 'lshr' }[op];
        const t = c.fresh('r');
        c.ins(t + ' = ' + m + ' ' + a + ', ' + b);
        c.ins('!' + a); c.ins('!' + b);
        c.ins(out + ' = sitofp ' + t + ' as f64');
        c.ins('!' + t);
        return { reg: out, ty: NUM };
      }
      case '**': throw unsupported('POW', '** operator');
      default: throw unsupported('BINOP', op);
    }
    c.ins('!' + l.reg); c.ins('!' + r.reg);
    return { reg: out, ty: NUM };
  }
  if (lk === 'bool' && rk === 'bool') {
    if (op === '&' || op === '|') {
      const m = op === '&' ? 'and' : 'or';
      c.ins(out + ' = ' + m + ' ' + l.reg + ', ' + r.reg);
      c.ins('!' + l.reg); c.ins('!' + r.reg);
      return { reg: out, ty: BOOL };
    }
  }
  throw unsupported('BINOP_TYPES', op + ' on ' + lk + '/' + rk);
}
export function genLogical(c, e) {
  const l = genExpr(c, e.left);
  if (e.operator === '??') {
    if (l.ty.k !== 'opt' && l.ty.k !== 'null' && l.ty.k !== 'undef') return l;
    if (l.ty.k === 'null' || l.ty.k === 'undef') { if (l.reg) c.ins('!' + l.reg); return genExpr(c, e.right); }
    // opt: present ? inner value : right
    const resTy = mergeTypes(l.ty.inner, typeOfExpr(c, e.right));
    const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
    let pslot = null;
    if (resTy.k === 'opt') { pslot = c.fresh('s'); c.ins(pslot + ' = stack_alloc 8'); }
    const has = c.fresh('r'); c.ins(has + ' = ne ' + l.present + ', 0');
    c.ins('!' + l.present);
    const Lt = c.newLabel('NL'), Lf = c.newLabel('NR'), Le = c.newLabel('NE');
    c.fn.br(has, Lt, Lf);
    c.fn.block(Lt);
    let v1 = c.coerce({ reg: l.reg, ty: l.ty.inner }, resTy);
    c.ins('store ' + slot + '+0, ' + v1.reg + ' as ' + saTy(resTy));
    c.ins('!' + v1.reg);
    if (resTy.k === 'opt') { c.ins('store ' + pslot + '+0, ' + (v1.present || '1') + ' as i64'); if (v1.present) c.ins('!' + v1.present); }
    c.fn.jmp(Le);
    c.fn.block(Lf);
    if (l.reg) c.ins('!' + l.reg);
    let v2 = genExpr(c, e.right);
    v2 = c.coerce(v2, resTy);
    c.ins('store ' + slot + '+0, ' + v2.reg + ' as ' + saTy(resTy));
    c.ins('!' + v2.reg);
    if (resTy.k === 'opt') { c.ins('store ' + pslot + '+0, ' + (v2.present || '1') + ' as i64'); if (v2.present) c.ins('!' + v2.present); }
    c.fn.jmp(Le);
    c.fn.block(Le);
    const out = { reg: c.fresh('r'), ty: resTy };
    c.ins(out.reg + ' = load ' + slot + '+0 as ' + saTy(resTy));
    if (resTy.k === 'opt') { out.present = c.fresh('r'); c.ins(out.present + ' = load ' + pslot + '+0 as i64'); }
    return out;
  }
  // && / ||
  // (pidx-census) a bare any operand cannot be carried through the union
  // result slot - coerce(any->union) would load the payload as a pointer
  // (A16/A17/A26/A27/I04/I05 build trap). Reject; use `as` to narrow the
  // operand to a concrete type explicitly.
  if (l.ty.k === 'any' || typeOfExpr(c, e.right).k === 'any') throw unsupported('ANY_ESCAPE', 'logical operator on any (6-7)');
  const resTy = mergeTypes(typeOfExpr(c, e.left), typeOfExpr(c, e.right));
  if (resTy.k === 'any') throw unsupported('ANY_ESCAPE', 'logical operator on any (6-7)');
  const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
  let pslot = null;
  if (resTy.k === 'opt') { pslot = c.fresh('s'); c.ins(pslot + ' = stack_alloc 8'); }
  const lv = c.coerce(l, resTy);
  c.ins('store ' + slot + '+0, ' + lv.reg + ' as ' + saTy(resTy));
  c.ins('!' + lv.reg);
  if (resTy.k === 'opt') { c.ins('store ' + pslot + '+0, ' + (lv.present || '1') + ' as i64'); if (lv.present) c.ins('!' + lv.present); }
  const probe = { reg: c.fresh('r'), ty: resTy };
  c.ins(probe.reg + ' = load ' + slot + '+0 as ' + saTy(resTy));
  if (resTy.k === 'opt') { probe.present = c.fresh('r'); c.ins(probe.present + ' = load ' + pslot + '+0 as i64'); }
  const cond = resTy.k === 'union' ? truthyTagged(c, probe) : c.truthy(probe);
  const Lr = c.newLabel('LR'), Le = c.newLabel('LE'), LeT = c.newLabel('LET');
  if (e.operator === '&&') c.fn.br(cond, Lr, LeT); else c.fn.br(cond, LeT, Lr);
  c.fn.block(Lr);
  let rv = genExpr(c, e.right);
  rv = c.coerce(rv, resTy);
  c.ins('store ' + slot + '+0, ' + rv.reg + ' as ' + saTy(resTy));
  c.ins('!' + rv.reg);
  if (resTy.k === 'opt') { c.ins('store ' + pslot + '+0, ' + (rv.present || '1') + ' as i64'); if (rv.present) c.ins('!' + rv.present); }
  c.fn.jmp(Le);
  c.fn.block(LeT);
  c.fn.jmp(Le);
  c.fn.block(Le);
  const out = { reg: c.fresh('r'), ty: resTy };
  c.ins(out.reg + ' = load ' + slot + '+0 as ' + saTy(resTy));
  if (resTy.k === 'opt') { out.present = c.fresh('r'); c.ins(out.present + ' = load ' + pslot + '+0 as i64'); }
  return out;
}
export function truthyTagged(c, v) {
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  c.ins('store ' + resSlot + '+0, 0 as i64');
  const tag = c.fresh('r'); c.ins(tag + ' = load ' + v.reg + '+0 as i64');
  const pay = c.fresh('r'); c.ins(pay + ' = load ' + v.reg + '+8 as i64');
  c.ins('!' + v.reg);
  const opts = v.ty.k === 'union' ? v.ty.opts : [NUM, STR, BOOL, NULLT, UNDEF, arrT(ANY), objT([]), fnT([], ANY), SYM];
  const Lend = c.newLabel('TTE');
  opts.forEach((o, i) => {
    const eq = c.fresh('r'); c.ins(eq + ' = eq ' + tag + ', ' + i);
    const Lcase = c.newLabel('TTC'), Lnext = c.newLabel('TTN');
    const isLast = i === opts.length - 1;
    // (pidx-census) the last opt must not br directly to Lend: br drops
    // `eq` at BOTH targets, but Lend is also reached from every case block
    // (where eq is already dropped) - a double free the backend rejects
    // (UnknownRegister; truthyTagged was broken for every multi-opt value,
    // unions included). Route the miss through a fresh block that drops eq
    // once, then jumps to Lend.
    let Lmiss = null;
    if (isLast) { Lmiss = c.newLabel('TTM'); c.fn.br(eq, Lcase, Lmiss); } else c.fn.br(eq, Lcase, Lnext);
    c.fn.block(Lcase);
    let t = null;
    const ok = o.k === 'lit' ? o.base.k : o.k;
    if (ok === 'num' || ok === 'enum') {
      const f = c.fresh('r'); c.ins(f + ' = bitcast ' + pay + ' as f64');
      t = c.truthy({ reg: f, ty: NUM });
    } else if (ok === 'str') {
      const p = c.fresh('r'); c.ins(p + ' = bitcast ' + pay + ' as ptr');
      t = c.truthy({ reg: p, ty: STR });
    } else if (ok === 'bool') {
      t = c.fresh('r'); c.ins(t + ' = ne ' + pay + ', 0');
    } else if (o.k === 'null' || o.k === 'undef') {
      t = c.constI64(0);
    } else {
      t = c.constI64(1);
    }
    const tv = c.fresh('r'); c.ins(tv + ' = zext ' + t + ' as i64'); c.ins('!' + t);
    c.ins('store ' + resSlot + '+0, ' + tv + ' as i64');
    c.ins('!' + tv);
    c.fn.jmp(Lend);
    if (isLast) { c.fn.block(Lmiss); c.fn.jmp(Lend); } else c.fn.block(Lnext);
  });
  c.fn.block(Lend);
  c.ins('!' + tag);
  c.ins('!' + pay);
  const out = c.fresh('r');
  c.ins(out + ' = load ' + resSlot + '+0 as i64');
  const c1 = c.fresh('r'); c.ins(c1 + ' = ne ' + out + ', 0'); c.ins('!' + out);
  return c1;
}

export function unionToStr(c, v) {
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  const tag = c.fresh('r'); c.ins(tag + ' = load ' + v.reg + '+0 as i64');
  const pay = c.fresh('r'); c.ins(pay + ' = load ' + v.reg + '+8 as i64');
  c.ins('!' + v.reg);
  const Lend = c.newLabel('USE');
  v.ty.opts.forEach((o, i) => {
    const eq = c.fresh('r'); c.ins(eq + ' = eq ' + tag + ', ' + i);
    const Lcase = c.newLabel('USC'), Lnext = c.newLabel('USN');
    const isLast = i === v.ty.opts.length - 1;
    c.fn.br(eq, Lcase, Lnext);
    c.fn.block(Lcase);
    let pv = null;
    const ok = o.k === 'lit' ? o.base.k : o.k;
    if (ok === 'num' || ok === 'enum') { pv = c.fresh('r'); c.ins(pv + ' = bitcast ' + pay + ' as f64'); }
    else if (ok === 'bool') { pv = pay; }
    else if (ok === 'null' || ok === 'undef') { pv = null; }
    else { pv = c.fresh('r'); c.ins(pv + ' = bitcast ' + pay + ' as ptr'); }
    const sv = c.toStr({ reg: pv, ty: o });
    c.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr'); c.ins('!' + sv.reg);
    c.fn.jmp(Lend);
    c.fn.block(Lnext);
    if (isLast) {
      const ev = c.litStr('');
      c.ins('store ' + resSlot + '+0, ' + ev.reg + ' as ptr'); c.ins('!' + ev.reg);
      c.fn.jmp(Lend);
    }
  });
  c.fn.block(Lend);
  c.ins('!' + tag); c.ins('!' + pay);
  const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
  return { reg: out, ty: STR };
}
export function typeofValue(c, v) {
  if (v.ty.k === 'lit') { if (v.reg) c.ins('!' + v.reg); return c.litStr(typeof v.ty.value); }
  switch (v.ty.k) {
    case 'num': case 'enum': if (v.reg) c.ins('!' + v.reg); return c.litStr('number');
    case 'str': if (v.reg) c.ins('!' + v.reg); return c.litStr('string');
    case 'bool': if (v.reg) c.ins('!' + v.reg); return c.litStr('boolean');
    case 'undef': if (v.reg) c.ins('!' + v.reg); return c.litStr('undefined');
    case 'null': if (v.reg) c.ins('!' + v.reg); return c.litStr('object');
    case 'fn': if (v.reg) c.ins('!' + v.reg); return c.litStr('function');
    case 'sym': if (v.reg) c.ins('!' + v.reg); return c.litStr('symbol');
    case 'opt': {
      // present ? typeof inner : 'undefined'
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const has = c.fresh('r'); c.ins(has + ' = ne ' + v.present + ', 0');
      c.ins('!' + v.present);
      const Lt = c.newLabel('TOT'), Lf = c.newLabel('TOF'), Le = c.newLabel('TOE');
      c.fn.br(has, Lt, Lf);
      c.fn.block(Lt);
      const s1 = typeofValue(c, { reg: v.reg, ty: v.ty.inner });
      c.ins('store ' + resSlot + '+0, ' + s1.reg + ' as ptr'); c.ins('!' + s1.reg);
      c.fn.jmp(Le);
      c.fn.block(Lf);
      if (v.reg) c.ins('!' + v.reg);
      const s2 = c.litStr('undefined');
      c.ins('store ' + resSlot + '+0, ' + s2.reg + ' as ptr'); c.ins('!' + s2.reg);
      c.fn.jmp(Le);
      c.fn.block(Le);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    case 'union': case 'any': {
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const tag = c.fresh('r'); c.ins(tag + ' = load ' + v.reg + '+0 as i64');
      const pay = c.fresh('r'); c.ins(pay + ' = load ' + v.reg + '+8 as i64');
      c.ins('!' + v.reg);
      const opts = v.ty.k === 'union' ? v.ty.opts : [NUM, STR, BOOL, NULLT, UNDEF, arrT(ANY), objT([]), fnT([], ANY), SYM];
      const Lend = c.newLabel('TOE2');
      opts.forEach((o, i) => {
        const eq = c.fresh('r'); c.ins(eq + ' = eq ' + tag + ', ' + i);
        const Lcase = c.newLabel('TOC'), Lnext = c.newLabel('TON');
        const isLast = i === opts.length - 1;
        c.fn.br(eq, Lcase, Lnext);
        c.fn.block(Lcase);
        let pv = null;
        const ok2 = o.k === 'lit' ? o.base.k : o.k;
        if (ok2 === 'num' || ok2 === 'enum' || ok2 === 'str') { pv = c.fresh('r'); c.ins(pv + ' = bitcast ' + pay + ' as ' + (ok2 === 'str' ? 'ptr' : 'f64')); }
        else if (ok2 === 'bool') { pv = pay; }
        const sv = typeofValue(c, { reg: pv, ty: o });
        c.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr'); c.ins('!' + sv.reg);
        c.fn.jmp(Lend);
        c.fn.block(Lnext);
        if (isLast) {
          const sv = c.litStr('object');
          c.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr'); c.ins('!' + sv.reg);
          c.fn.jmp(Lend);
        }
      });
      c.fn.block(Lend);
      c.ins('!' + tag); c.ins('!' + pay);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    default: if (v.reg) c.ins('!' + v.reg); return c.litStr('object');
  }
}
export function genUnary(c, e) {
  if (e.operator === 'typeof') {
    if (e.argument.type === 'Identifier') {
      const nm = e.argument.name;
      if (!c.lookup(nm) && !c.captures.has(nm) && !rtVarOf(c.fc, nm) && !findFunction(c.fc, nm) && nm !== 'undefined') return c.litStr('undefined');
    }
    const v = genExpr(c, e.argument);
    return typeofValue(c, v);
  }
  if (e.operator === 'void') { const v = genExpr(c, e.argument); c.dropV(v); return { reg: null, ty: UNDEF }; }
  if (e.operator === 'delete') throw unsupported('DELETE', 'delete operator');
  const v = genExpr(c, e.argument);
  switch (e.operator) {
    case '-': {
      if (v.ty.k === 'any' || v.ty.k === 'union') throw unsupported('ANY_ESCAPE', 'unary - on tagged value');
      const inner = v.ty.k === 'opt' ? { reg: v.reg, ty: v.ty.inner } : v;
      if (v.ty.k === 'opt' && v.present) c.ins('!' + v.present);
      const z = c.constF64(0);
      const out = c.fresh('r');
      c.ins(out + ' = fsub ' + z + ', ' + inner.reg);
      c.ins('!' + z); c.ins('!' + inner.reg);
      return { reg: out, ty: NUM };
    }
    case '+': {
      if (v.ty.k === 'num' || v.ty.k === 'enum') return { reg: v.reg, ty: NUM };
      throw unsupported('UNARY_PLUS', 'unary + on ' + v.ty.k);
    }
    case '!': {
      const t = v.ty.k === 'union' ? truthyTagged(c, v) : c.truthy(v);
      const n = c.fresh('r'); c.ins(n + ' = eq ' + t + ', 0'); c.ins('!' + t);
      const out = c.fresh('r'); c.ins(out + ' = zext ' + n + ' as i64'); c.ins('!' + n);
      return { reg: out, ty: BOOL };
    }
    case '~': {
      // (pidx-census) fptosi on a tagged-pair pointer is meaningless (B04
      // build trap). Reject; use `as` to narrow to number explicitly.
      if (v.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'unary ~ on any (6-7)');
      const a = c.fresh('r'); c.ins(a + ' = fptosi ' + v.reg + ' as i64'); c.ins('!' + v.reg);
      const n = c.fresh('r'); c.ins(n + ' = not ' + a); c.ins('!' + a);
      const out = c.fresh('r'); c.ins(out + ' = sitofp ' + n + ' as f64'); c.ins('!' + n);
      return { reg: out, ty: NUM };
    }
    default: throw unsupported('UNARY', e.operator);
  }
}
// ---------------- assignment targets ----------------
// target: {ty, read(): value, write(value): void (consumes value)}
export function resolveTarget(c, node) {
  if (node.type === 'Identifier') {
    const name = node.name;
    const v = c.lookup(name);
    if (v) {
      if (v.rtKey) return { ty: v.ty, read: () => rtVarLoad(c, v.rtKey), write: (val) => rtVarStore(c, v.rtKey, val) };
      return { ty: v.ty, read: () => c.loadVar(v), write: (val) => c.storeVar(v, val) };
    }
    const cap = c.captures.get(name);
    if (cap) {
      return {
        ty: cap.ty,
        read: () => loadCapture(c, cap),
        write: (val) => {
          val = c.coerce(val, cap.ty);
          if (cap.cell) {
            const cp = c.fresh('r');
            c.ins(cp + ' = load env+' + cap.off + ' as ptr');
            c.ins('store ' + cp + '+0, ' + val.reg + ' as ' + saTyVal(cap.ty));
            c.ins('!' + cp);
          } else {
            c.ins('store env+' + cap.off + ', ' + val.reg + ' as ' + saTyVal(cap.ty));
          }
          c.ins('!' + val.reg);
          if (cap.ty.k === 'opt') {
            c.ins('store env+' + (cap.off + 8) + ', ' + (val.present || '1') + ' as i64');
            if (val.present) c.ins('!' + val.present);
          }
        },
      };
    }
    const rv = rtVarOf(c.fc, name, false);
    if (rv) return { ty: rv.ty, read: () => rtVarLoad(c, rv.key), write: (val) => rtVarStore(c, rv.key, val) };
    throw unsupported('UNBOUND_ASSIGN', 'assignment to unbound ' + name);
  }
  if (node.type === 'MemberExpression') {
    // qualified namespace var: Util.Inner.v = ...
    const q = resolveQualified(c, node);
    if (q && q.kind === 'var') return { ty: q.info.ty, read: () => rtVarLoad(c, q.info.key), write: (val) => rtVarStore(c, q.info.key, val) };
    const mn0 = memberName(node);
    if (node.object.type === 'Identifier' && mn0 && !c.lookup(node.object.name) && !c.captures.has(node.object.name)) {
      const cd = findClass(c.fc, node.object.name);
      if (cd) {
        const sf = cd.statics.fields.find(f => f.name === mn0);
        if (sf) {
          const key = 'static:' + cd.name + ':' + mn0;
          return { ty: sf.ty, read: () => rtVarLoad(c, key), write: (val) => rtVarStore(c, key, val) };
        }
      }
    }
    const base = genExpr(c, node.object);
    return memberTarget(c, node, base);
  }
  throw unsupported('ASSIGN_TARGET', node.type);
}
export function memberTarget(c, node, base) {
  // base: owned value of the object expression (kept alive by target closures)
  const mn = memberName(node);
  const bt = base.ty;
  if (bt.k === 'cls') {
    const ci = findClass(c.fc, bt.name);
    const lay = classLayout(ci);
    const fi = lay.fields.findIndex(f => f.name === mn);
    if (fi >= 0) {
      const f = lay.fields[fi];
      const fty = substFieldTy(c, ci, bt, f);
      const off = 8 + fieldOffset(lay.fields, fi);
      return {
        ty: fieldIsOpt(f) ? optT(fty) : fty, baseReg: base.borrow ? null : base.reg,
        read: () => {
          const v = c.fresh('r');
          c.ins(v + ' = load ' + base.reg + '+' + off + ' as ' + saTy(fty));
          if (fieldIsOpt(f)) { const p = c.fresh('r'); c.ins(p + ' = load ' + base.reg + '+' + (off + 8) + ' as i64'); return { reg: v, ty: optT(fty), present: p }; }
          return { reg: v, ty: fty };
        },
        write: (val) => {
          val = c.coerce(val, fieldIsOpt(f) ? optT(fty) : fty);
          c.ins('store ' + base.reg + '+' + off + ', ' + val.reg + ' as ' + saTy(fty));
          c.ins('!' + val.reg);
          if (fieldIsOpt(f)) { c.ins('store ' + base.reg + '+' + (off + 8) + ', ' + (val.present || '1') + ' as i64'); if (val.present) c.ins('!' + val.present); }
        },
      };
    }
    throw unsupported('CLASS_FIELD', 'no field ' + mn + ' on ' + bt.name);
  }
  if (bt.k === 'obj') {
    let fi = mn ? findField(bt.fields, mn) : -1;
    let symId = null;
    if (fi < 0 && node.computed && node.property.type === 'Identifier') {
      const kn = node.property.name;
      if (c.fc.symbols.has(kn)) symId = c.fc.symbols.get(kn);
      else { const vv = c.lookup(kn); if (vv && vv.symId != null) symId = vv.symId; const cp = c.captures.get(kn); if (cp && cp.symId != null) symId = cp.symId; }
      if (symId != null) fi = bt.fields.findIndex(f => f.symId === symId);
    }
    if (fi >= 0) {
      const f = bt.fields[fi];
      const off = fieldOffset(bt.fields, fi);
      return {
        ty: fieldIsOpt(f) ? optT(f.ty) : f.ty, baseReg: base.borrow ? null : base.reg,
        read: () => {
          const v = c.fresh('r');
          c.ins(v + ' = load ' + base.reg + '+' + off + ' as ' + saTy(f.ty));
          if (fieldIsOpt(f)) { const p = c.fresh('r'); c.ins(p + ' = load ' + base.reg + '+' + (off + 8) + ' as i64'); return { reg: v, ty: optT(f.ty), present: p }; }
          return { reg: v, ty: f.ty };
        },
        write: (val) => {
          val = c.coerce(val, fieldIsOpt(f) ? optT(f.ty) : f.ty);
          c.ins('store ' + base.reg + '+' + off + ', ' + val.reg + ' as ' + saTy(f.ty));
          c.ins('!' + val.reg);
          if (fieldIsOpt(f)) { c.ins('store ' + base.reg + '+' + (off + 8) + ', ' + (val.present || '1') + ' as i64'); if (val.present) c.ins('!' + val.present); }
        },
      };
    }
    throw unsupported('OBJ_FIELD', 'no field ' + mn + ' on object shape');
  }
  if (bt.k === 'arr' || bt.k === 'tup') {
    if (!node.computed) throw unsupported('ARR_MEMBER_WRITE', mn);
    return {
      ty: bt.k === 'arr' ? bt.elem : ANY, baseReg: base.borrow ? null : base.reg, idxNode: node.property, isIndex: true, arrTy: bt,
      read: () => { const idx = genExpr(c, node.property); return arrIndexRead(c, base, bt, idx); },
      write: (val) => { const idx = genExpr(c, node.property); arrIndexWrite(c, base, bt, idx, val); },
    };
  }
  if (bt.k === 'any') throw unsupported('ANY_ESCAPE', 'member write on any (6-7)');
  throw unsupported('MEMBER_WRITE', 'member write on ' + bt.k);
}
export function arrIndexRead(c, base, bt, idx) {
  // (pidx-census) an any index is a tagged-pair pointer; fptosi on it is
  // garbage and reads out of bounds (E06/E07 segfault). Reject; use `as`
  // to narrow the index to number explicitly.
  if (idx.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'array index of any type (6-7)');
  const ii = c.fresh('r');
  c.ins(ii + ' = fptosi ' + idx.reg + ' as i64');
  c.ins('!' + idx.reg);
  const eo = c.fresh('r');
  if (bt.k === 'tup') {
    c.ins(eo + ' = mul ' + ii + ', 8');
    c.ins('!' + ii);
    const p = c.fresh('r');
    c.ins(p + ' = ptr_add ' + base.reg + ', ' + eo);
    c.ins('!' + eo);
    const ety = ANY;
    const v = c.fresh('r');
    c.ins(v + ' = load ' + p + '+0 as ' + saTy(ety));
    c.ins('!' + p);
    return { reg: v, ty: ety };
  }
  c.ins(eo + ' = mul ' + ii + ', 8');
  c.ins('!' + ii);
  const o2 = c.fresh('r');
  c.ins(o2 + ' = add ' + eo + ', 16');
  c.ins('!' + eo);
  const p = c.fresh('r');
  c.ins(p + ' = ptr_add ' + base.reg + ', ' + o2);
  c.ins('!' + o2);
  const v = c.fresh('r');
  c.ins(v + ' = load ' + p + '+0 as ' + saTy(bt.elem));
  c.ins('!' + p);
  if (bt.elem.k === 'opt') {
    // opt elements are stored as value only in arrays (presence tracked by undefined sentinel)
    return { reg: v, ty: bt.elem };
  }
  return { reg: v, ty: bt.elem };
}
export function arrIndexWrite(c, base, bt, idx, val) {
  // (pidx-census) see arrIndexRead: an any index is a tagged-pair pointer.
  if (idx.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'array index of any type (6-7)');
  val = c.coerce(val, bt.k === 'arr' ? bt.elem : ANY);
  const ii = c.fresh('r');
  c.ins(ii + ' = fptosi ' + idx.reg + ' as i64');
  c.ins('!' + idx.reg);
  if (bt.k === 'tup') {
    const eo = c.fresh('r');
    c.ins(eo + ' = mul ' + ii + ', 8');
    c.ins('!' + ii);
    const p = c.fresh('r');
    c.ins(p + ' = ptr_add ' + base.reg + ', ' + eo);
    c.ins('!' + eo);
    c.ins('store ' + p + '+0, ' + val.reg + ' as ' + saTy(val.ty));
    c.ins('!' + p);
    c.ins('!' + val.reg);
    if (val.present) c.ins('!' + val.present);
    return;
  }
  // len = max(len, idx+1); capacity is guaranteed by literal sizing / push
  const len = c.fresh('r');
  c.ins(len + ' = load ' + base.reg + '+0 as u64');
  const need = c.fresh('r');
  c.ins(need + ' = uge ' + ii + ', ' + len);
  const Lg = c.newLabel('AWG'), Lm = c.newLabel('AWM'), Le = c.newLabel('AWE');
  c.fn.br(need, Lg, Le);
  c.fn.block(Le);
  c.ins('!' + len);
  c.fn.jmp(Lm);
  c.fn.block(Lg);
  const nlen = c.fresh('r');
  c.ins(nlen + ' = add ' + ii + ', 1');
  c.ins('store ' + base.reg + '+0, ' + nlen + ' as u64');
  c.ins('!' + nlen);
  c.ins('!' + len);
  c.fn.jmp(Lm);
  c.fn.block(Lm);
  const eo = c.fresh('r');
  c.ins(eo + ' = mul ' + ii + ', 8');
  c.ins('!' + ii);
  const o2 = c.fresh('r');
  c.ins(o2 + ' = add ' + eo + ', 16');
  c.ins('!' + eo);
  const p = c.fresh('r');
  c.ins(p + ' = ptr_add ' + base.reg + ', ' + o2);
  c.ins('!' + o2);
  c.ins('store ' + p + '+0, ' + val.reg + ' as ' + saTy(bt.elem));
  c.ins('!' + p);
  c.ins('!' + val.reg);
  if (val.present) c.ins('!' + val.present);
}
export function genAssign(c, e) {
  if ((e.left.type === 'ArrayPattern' || e.left.type === 'ObjectPattern') && e.operator === '=') {
    const srcTy = typeOfExpr(c, e.right);
    let v;
    if ((srcTy.k === 'tup' || srcTy.k === 'arr') && e.right.type === 'ArrayExpression') v = genArrayLiteral(c, e.right, srcTy);
    else if (e.right.type === 'ObjectExpression' && srcTy.k === 'obj') v = genObjectLiteral(c, e.right, srcTy);
    else v = genExpr(c, e.right);
    const leafTys = new Map();
    patternLeafTypes(c, e.left, srcTy, leafTys);
    bindPattern(c, e.left, v, { kind: 'assign', leafTys });
    return v; // assignment expression value = RHS value (not consumed by binding)
  }
  const t = resolveTarget(c, e.left);
  if (e.operator === '=') {
    let v;
    if ((e.right.type === 'ArrowFunctionExpression' || e.right.type === 'FunctionExpression') && t.ty && t.ty.k === 'fn') v = genFnValueInternal(c, e.right, t.ty, null);
    else if (e.right.type === 'ObjectExpression' && t.ty && t.ty.k === 'obj') v = genObjectLiteral(c, e.right, t.ty);
    else v = genExpr(c, e.right);
    excRouteIfThrown(c, v);
    t.write(v);
    const out = t.read();
    if (t.baseReg) c.ins('!' + t.baseReg);
    return out;
  }
  const op = e.operator.slice(0, -1);
  const cur = t.read();
  const r = genExpr(c, e.right);
  const nv = binaryOp(c, op, cur, r);
  excRouteIfThrown(c, nv);
  t.write(nv);
  const out = t.read();
  if (t.baseReg) c.ins('!' + t.baseReg);
  return out;
}
export function genUpdate(c, e) {
  const t = resolveTarget(c, e.argument);
  const cur = t.read();
  // (pidx-census) ++/-- does fadd/fsub on the register; on a tagged-pair
  // pointer (any) or a union box that is meaningless (F08 build trap).
  // Reject; use `as` to narrow to number explicitly.
  if (cur.ty.k === 'any' || cur.ty.k === 'union') throw unsupported('ANY_ESCAPE', 'update operator on any (6-7)');
  const inner = cur.ty.k === 'opt' ? { reg: cur.reg, ty: cur.ty.inner } : cur;
  if (cur.present) c.ins('!' + cur.present);
  const nv = c.fresh('r');
  const one = c.constF64(1);
  c.ins(nv + ' = ' + (e.operator === '++' ? 'fadd ' : 'fsub ') + inner.reg + ', ' + one);
  c.ins('!' + one);
  t.write({ reg: nv, ty: NUM });
  if (e.prefix) {
    c.ins('!' + inner.reg);
    const out = t.read();
    if (t.baseReg) c.ins('!' + t.baseReg);
    return out;
  }
  if (t.baseReg) c.ins('!' + t.baseReg);
  return { reg: inner.reg, ty: NUM };
}

// ---------------- qualified names (namespaces / imports) ----------------
export function chainNames(node) {
  const names = [];
  let n = node;
  while (n && n.type === 'MemberExpression' && !n.computed && n.property.type === 'Identifier') {
    names.unshift(n.property.name);
    n = n.object;
  }
  if (n && n.type === 'Identifier') { names.unshift(n.name); return names; }
  return null;
}
export function resolveQualified(c, node) {
  const chain = chainNames(node);
  if (!chain || chain.length < 2) return null;
  const fc = c.fc;
  // imported namespace: import * as ns from ...
  if (fc.imports && fc.imports.has(chain[0])) {
    const im = fc.imports.get(chain[0]);
    if (im.kind === 'ns') return resolveQualifiedIn(im.fc, chain.slice(1));
  }
  if (fc.nsRoots && fc.nsRoots.has(chain[0])) return resolveQualifiedIn(fc, chain);
  return null;
}
function resolveQualifiedIn(fc, chain) {
  // try longest namespace prefix, remainder = member name (or nested chain)
  for (let k = chain.length - 1; k >= 1; k--) {
    const qn = chain.slice(0, k).join('_');
    const rest = chain.slice(k);
    if (rest.length === 1) {
      const name = rest[0];
      const vk = 'ns:' + qn + ':' + name;
      if (G.rtVars.has(vk)) return { kind: 'var', info: G.rtVars.get(vk) };
      const fd = fc.functions.get(qn + '_' + name);
      if (fd) return { kind: 'fn', fd };
      const en = fc.enums.get(name);
      if (en && k === chain.length - 1) return { kind: 'enum', en, member: null };
    }
  }
  return null;
}
export function substFieldTy(c, ci, bt, f) {
  const env = { ...(c.typeEnv || {}), ...(ci && bt ? classTypeEnv(ci, bt) : {}) };
  return Object.keys(env).length ? substType(f.ty, env) : f.ty;
}
export function classTypeEnv(ci, clsTy) {
  const map = {};
  if (clsTy && clsTy.targs && ci.typeParams) ci.typeParams.forEach((t, i) => { if (clsTy.targs[i]) map[t] = clsTy.targs[i]; });
  return map;
}
// ---------------- member reads ----------------
export function genMemberRead(c, e) {
  const mn = memberName(e);
  // qualified namespace access
  const q = resolveQualified(c, e);
  if (q) {
    if (q.kind === 'var') return rtVarLoad(c, q.info.key);
    if (q.kind === 'fn') return fnValueOfDecl(c, q.fd, null);
  }
  if (e.object.type === 'Identifier' && !c.lookup(e.object.name) && !c.captures.has(e.object.name)) {
    const rootName = e.object.name;
    const en = findEnum(c.fc, rootName);
    if (en) {
      if (!e.computed && mn) {
        const m = en.members.find(x => x.name === mn);
        if (!m) throw unsupported('ENUM_MEMBER', rootName + '.' + mn);
        return { reg: c.constF64(m.value), ty: enumT(rootName) };
      }
      if (e.computed) {
        const idx = genExpr(c, e.property);
        const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
        const dflt = c.litStr('');
        c.ins('store ' + resSlot + '+0, ' + dflt.reg + ' as ptr'); c.ins('!' + dflt.reg);
        const Lend = c.newLabel('ERE');
        for (const m of en.members) {
          const eq = c.fresh('r');
          c.ins(eq + ' = fcmp_eq ' + idx.reg + ', ' + fmtFloat(m.value));
          const Lhit = c.newLabel('ERH'), Lnext = c.newLabel('ERN');
          c.fn.br(eq, Lhit, Lnext);
          c.fn.block(Lhit);
          const sv = c.litStr(m.name);
          c.ins('store ' + resSlot + '+0, ' + sv.reg + ' as ptr'); c.ins('!' + sv.reg);
          c.fn.jmp(Lend);
          c.fn.block(Lnext);
        }
        c.fn.jmp(Lend);
        c.fn.block(Lend);
        c.ins('!' + idx.reg);
        const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
        return { reg: out, ty: STR };
      }
    }
    const ci = findClass(c.fc, rootName);
    if (ci && mn) {
      const sf = ci.statics.fields.find(f => f.name === mn);
      if (sf) return rtVarLoad(c, 'static:' + ci.name + ':' + mn);
      const sm = ci.statics.methods.get(mn + ':method');
      if (sm) { const info = ensureMethod(ci, sm, {}); return closureValue(c, info, null); }
      const sg = ci.statics.methods.get(mn + ':get');
      if (sg) {
        const info = ensureMethod(ci, sg, {});
        return emitCall(c, '@' + info.saName, null, '0', '0', [], info.fnTy.ret);
      }
      throw unsupported('STATIC_MEMBER', rootName + '.' + mn);
    }
    if (rootName === 'Math' && mn) {
      const MC = { PI: Math.PI, E: Math.E, LN2: Math.LN2, LN10: Math.LN10, LOG2E: Math.LOG2E, LOG10E: Math.LOG10E, SQRT1_2: Math.SQRT1_2, SQRT2: Math.SQRT2 };
      if (Object.prototype.hasOwnProperty.call(MC, mn)) return { reg: c.constF64(MC[mn]), ty: NUM };
      throw unsupported('MATH_MEMBER', mn);
    }
    if (rootName === 'Number' && mn) {
      // constF64 maps NaN/±Inf to placeholder literals, so those three are
      // materialised by a runtime division instead.
      if (mn === 'POSITIVE_INFINITY' || mn === 'NEGATIVE_INFINITY' || mn === 'NaN') {
        const num = c.fresh('r'); c.ins(num + ' = ' + (mn === 'NaN' ? '0.0' : '1.0'));
        const den = c.fresh('r'); c.ins(den + ' = 0.0');
        let r = c.fresh('r'); c.ins(r + ' = fdiv ' + num + ', ' + den);
        c.ins('!' + num); c.ins('!' + den);
        if (mn === 'NEGATIVE_INFINITY') { const n2 = c.fresh('r'); c.ins(n2 + ' = fmul ' + r + ', -1.0'); c.ins('!' + r); r = n2; }
        return { reg: r, ty: NUM };
      }
      const NC = { MAX_SAFE_INTEGER: 9007199254740991, MIN_SAFE_INTEGER: -9007199254740991, MAX_VALUE: 1.7976931348623157e308, MIN_VALUE: 5e-324, EPSILON: 2.220446049250313e-16 };
      if (Object.prototype.hasOwnProperty.call(NC, mn)) return { reg: c.constF64(NC[mn]), ty: NUM };
      throw unsupported('NUMBER_MEMBER', mn);
    }
  }
  // Array(n).length: the length lives at +0 regardless of element type.
  if (mn === 'length' && isArrayLengthCallNode(c, e.object)) {
    const base = genArrayLength(c, e.object, ANY, false);
    return memberReadOf(c, e, base);
  }
  let base = genExpr(c, e.object);
  if (e.optional) return optChainRead(c, e, base);
  if (base.ty.k === 'opt') {
    if (base.present) c.ins('!' + base.present);
    base = { reg: base.reg, ty: base.ty.inner };
  }
  return memberReadOf(c, e, base);
}
export function memberReadOf(c, e, base) {
  const mn = memberName(e);
  const bt = base.ty;
  switch (bt.k) {
    case 'arr': {
      if (mn === 'length') {
        const n = c.fresh('r');
        c.ins(n + ' = load ' + base.reg + '+0 as u64');
        c.dropV(base);
        const f = c.fresh('r');
        c.ins(f + ' = sitofp ' + n + ' as f64');
        c.ins('!' + n);
        return { reg: f, ty: NUM };
      }
      if (e.computed) { const idx = genExpr(c, e.property); return arrIndexRead(c, base, bt, idx); }
      throw unsupported('ARR_MEMBER', mn);
    }
    case 'tup': {
      if (mn === 'length') { c.dropV(base); return { reg: c.constF64(bt.elems.length), ty: NUM }; }
      if (e.computed && e.property.type === 'Literal' && typeof e.property.value === 'number') {
        const i = e.property.value;
        const v = c.fresh('r');
        c.ins(v + ' = load ' + base.reg + '+' + (i * 8) + ' as ' + saTy(bt.elems[i] || ANY));
        c.dropV(base);
        return { reg: v, ty: bt.elems[i] || ANY };
      }
      if (e.computed) { const idx = genExpr(c, e.property); return arrIndexRead(c, base, bt, idx); }
      if (mn !== null && /^\d+$/.test(mn)) {
        const i = parseInt(mn, 10);
        const v = c.fresh('r');
        c.ins(v + ' = load ' + base.reg + '+' + (i * 8) + ' as ' + saTy(bt.elems[i] || ANY));
        c.dropV(base);
        return { reg: v, ty: bt.elems[i] || ANY };
      }
      throw unsupported('TUP_MEMBER', mn);
    }
    case 'str': {
      if (mn === 'length') {
        const n = c.fresh('r');
        c.ins(n + ' = call @__ts_str_cplen(' + base.reg + ')');
        c.dropV(base);
        const f = c.fresh('r');
        c.ins(f + ' = sitofp ' + n + ' as f64');
        c.ins('!' + n);
        return { reg: f, ty: NUM };
      }
      if (e.computed) throw unsupported('STRING_INDEX', 'string index access (use charAt/slice)');
      throw unsupported('STR_MEMBER', mn);
    }
    case 'obj': {
      let fi = mn ? findField(bt.fields, mn) : -1;
      if (fi < 0 && e.computed && e.property.type === 'Identifier') {
        const kn = e.property.name;
        let symId = null;
        if (c.fc.symbols.has(kn)) symId = c.fc.symbols.get(kn);
        else { const vv = c.lookup(kn); if (vv && vv.symId != null) symId = vv.symId; const cp = c.captures.get(kn); if (cp && cp.symId != null) symId = cp.symId; }
        if (symId != null) fi = bt.fields.findIndex(f => f.symId === symId);
      }
      if (fi < 0) throw unsupported('OBJ_FIELD', 'no field ' + mn + ' on object shape');
      const f = bt.fields[fi];
      const off = fieldOffset(bt.fields, fi);
      if (f.kind === 'get') {
        const fv = c.fresh('r');
        c.ins(fv + ' = load ' + base.reg + '+' + off + ' as ptr');
        const res = callClosureValue(c, { reg: fv, ty: f.ty }, base.reg, []);
        c.ins('!' + fv);
        c.dropV(base);
        return res;
      }
      const v = c.fresh('r');
      c.ins(v + ' = load ' + base.reg + '+' + off + ' as ' + saTy(f.ty));
      if (fieldIsOpt(f)) {
        const p = c.fresh('r');
        c.ins(p + ' = load ' + base.reg + '+' + (off + 8) + ' as i64');
        c.dropV(base);
        return { reg: v, ty: optT(f.ty), present: p };
      }
      c.dropV(base);
      return { reg: v, ty: f.ty };
    }
    case 'cls': {
      const ci = findClass(c.fc, bt.name);
      if (!ci) throw unsupported('CLASS_OF', bt.name);
      const lay = classLayout(ci);
      const fi = mn ? lay.fields.findIndex(f => f.name === mn) : -1;
      if (fi >= 0) {
        const f = lay.fields[fi];
        const fty = substFieldTy(c, ci, bt, f);
        const off = 8 + fieldOffset(lay.fields, fi);
        const v = c.fresh('r');
        c.ins(v + ' = load ' + base.reg + '+' + off + ' as ' + saTy(fty));
        if (fieldIsOpt(f)) {
          const p = c.fresh('r');
          c.ins(p + ' = load ' + base.reg + '+' + (off + 8) + ' as i64');
          c.dropV(base);
          return { reg: v, ty: optT(fty), present: p };
        }
        c.dropV(base);
        return { reg: v, ty: fty };
      }
      const gk = mn + ':get';
      if (lay.vtIndex.has(gk)) {
        return callVt(c, base, ci, lay, gk, [], classTypeEnv(ci, bt));
      }
      const mk = mn + ':method';
      if (lay.vtIndex.has(mk)) {
        const slot = lay.vtIndex.get(mk);
        const vtp = c.fresh('r');
        c.ins(vtp + ' = load ' + base.reg + '+0 as ptr');
        const fv = c.fresh('r');
        c.ins(fv + ' = load ' + vtp + '+' + (slot * 8) + ' as ptr');
        c.ins('!' + vtp);
        c.dropV(base);
        const entry = lay.vt[slot];
        const ft = fnTypeOfNode(entry.md.node.value, ci.fc);
        const tenv = classTypeEnv(ci, bt);
        const subst = Object.keys(tenv).length ? fnT(ft.params.map(p => ({ ...p, ty: substType(p.ty, tenv) })), substType(ft.ret, tenv)) : ft;
        return { reg: fv, ty: subst };
      }
      throw unsupported('CLS_MEMBER', bt.name + '.' + mn);
    }
    case 'fn': {
      if (mn === 'length') {
        const n = c.fresh('r');
        c.ins(n + ' = load ' + base.reg + '+16 as i64');
        c.dropV(base);
        const f = c.fresh('r');
        c.ins(f + ' = sitofp ' + n + ' as f64');
        c.ins('!' + n);
        return { reg: f, ty: NUM };
      }
      throw unsupported('FN_MEMBER', mn);
    }
    case 'any': throw unsupported('ANY_ESCAPE', 'member access on any/unknown (6-7)');
    case 'union': throw unsupported('UNION_MEMBER', 'member access on union value');
    default: throw unsupported('MEMBER_OF', 'member access on ' + bt.k);
  }
}
export function optChainRead(c, e, base) {
  if (base.ty.k !== 'opt') {
    const v = memberReadOf(c, e, base);
    const mt = v.ty;
    if (mt.k === 'opt') return v;
    return { reg: v.reg, ty: optT(mt), present: c.constI64(1) };
  }
  const innerTy = base.ty.inner;
  const fakeBase = { reg: base.reg, ty: innerTy };
  const mt = typeOfMember(c, e);
  const outTy = mt.k === 'opt' ? mt : optT(mt);
  const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
  const pslot = c.fresh('s'); c.ins(pslot + ' = stack_alloc 8');
  const has = c.fresh('r'); c.ins(has + ' = ne ' + base.present + ', 0');
  c.ins('!' + base.present);
  const Lt = c.newLabel('OCT'), Lf = c.newLabel('OCF'), Le = c.newLabel('OCE');
  c.fn.br(has, Lt, Lf);
  c.fn.block(Lt);
  // base.reg still owned here; memberReadOf consumes it
  let v = memberReadOf(c, { ...e, optional: false }, fakeBase);
  v = c.coerce(v, outTy);
  c.ins('store ' + slot + '+0, ' + v.reg + ' as ' + saTy(outTy));
  c.ins('!' + v.reg);
  c.ins('store ' + pslot + '+0, ' + (v.present || '1') + ' as i64');
  if (v.present) c.ins('!' + v.present);
  c.fn.jmp(Le);
  c.fn.block(Lf);
  c.dropV(base);
  c.ins('store ' + pslot + '+0, 0 as i64');
  c.fn.jmp(Le);
  c.fn.block(Le);
  const out = { reg: c.fresh('r'), ty: outTy };
  c.ins(out.reg + ' = load ' + slot + '+0 as ' + saTy(outTy));
  out.present = c.fresh('r');
  c.ins(out.present + ' = load ' + pslot + '+0 as i64');
  return out;
}

// ---------------- calls ----------------
export function evalArgsSpread(c, fnTy, argNodes) {
  // Call arguments containing spreads (batch 2). Argument sources are
  // pulled left-to-right in parameter order; a spread operand is evaluated
  // once when first pulled and its elements are extracted by static index
  // (out-of-range reads yield the undefined sentinel, matching the missing
  // argument sentinel). Known divergence: positional args written AFTER a
  // runtime-length array spread are not resumed (their values would need a
  // runtime-indexed merge); rest parameters drain spreads with a runtime
  // loop and are exact.
  const out = [];
  const extra = [];
  const params = fnTy.params;
  const queue = argNodes.map(a => a.type === 'SpreadElement'
    ? { spread: true, node: a.argument, slot: null, ty: null, idx: 0, touched: false }
    : { spread: false, node: a });
  let qi = 0;
  let lastSpread = null;
  const pull = () => {
    while (qi < queue.length) {
      const q = queue[qi];
      if (!q.spread) { qi++; return { node: q.node }; }
      q.touched = true;
      if (!q.slot) {
        const v = genExpr(c, q.node);
        if (v.ty.k !== 'arr' && v.ty.k !== 'tup' && v.ty.k !== 'str') throw unsupported('SPREAD_TYPE', 'call spread of ' + v.ty.k);
        q.slot = c.fresh('s'); c.ins(q.slot + ' = stack_alloc 8');
        c.ins('store ' + q.slot + '+0, ' + v.reg + ' as ptr'); c.ins('!' + v.reg);
        if (v.present) c.ins('!' + v.present);
        q.ty = v.ty;
      }
      if (q.ty.k === 'tup' && q.idx >= q.ty.elems.length) { qi++; continue; }
      if (q.idx === Number.MAX_SAFE_INTEGER) { qi++; continue; }
      const srcReg = c.fresh('r'); c.ins(srcReg + ' = load ' + q.slot + '+0 as ptr');
      const elem = extractElem(c, { reg: srcReg, ty: q.ty }, q.idx, elemTyOf(q.ty, q.idx));
      c.ins('!' + srcReg);
      q.idx++;
      lastSpread = q;
      return { value: elem };
    }
    return null;
  };
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    if (p.rest) {
      const elemTy = p.ty.elem || ANY;
      const arr = buildArray(c, [], elemTy);
      const arrSlot = c.fresh('s'); c.ins(arrSlot + ' = stack_alloc 8');
      c.ins('store ' + arrSlot + '+0, ' + arr + ' as ptr'); c.ins('!' + arr);
      let r;
      while ((r = pull()) !== null) {
        if (r.node) {
          if (r.node.type === 'ArrowFunctionExpression' || r.node.type === 'FunctionExpression') throw unsupported('SPREAD_FN', 'function value through spread/rest drain');
          arrPushVal(c, arrSlot, genExpr(c, r.node), p.ty);
        } else {
          // pull() consumed exactly one element of lastSpread; drain the
          // remainder of that same spread, then continue with the queue
          const q = lastSpread;
          arrPushVal(c, arrSlot, r.value, p.ty);
          if (q && q.slot) {
            if (q.ty.k === 'tup') {
              while (q.idx < q.ty.elems.length) {
                const sr2 = c.fresh('r'); c.ins(sr2 + ' = load ' + q.slot + '+0 as ptr');
                const el = extractElem(c, { reg: sr2, ty: q.ty }, q.idx, elemTyOf(q.ty, q.idx));
                c.ins('!' + sr2);
                q.idx++;
                arrPushVal(c, arrSlot, el, p.ty);
              }
            } else {
              const srcReg = c.fresh('r'); c.ins(srcReg + ' = load ' + q.slot + '+0 as ptr');
              spreadIntoFrom(c, arrSlot, { reg: srcReg, ty: q.ty }, elemTy, q.idx);
              c.ins('!' + srcReg);
              q.idx = Number.MAX_SAFE_INTEGER;
            }
          }
        }
      }
      const arrOut = c.fresh('r'); c.ins(arrOut + ' = load ' + arrSlot + '+0 as ptr');
      out.push([arrOut]);
      break;
    }
    const r = pull();
    if (r === null) { out.push(sentinelArg(c, p)); continue; }
    if (r.node) {
      if ((r.node.type === 'ArrowFunctionExpression' || r.node.type === 'FunctionExpression') && p.ty.k === 'fn') {
        const v = genFnValueInternal(c, r.node, p.ty, null);
        out.push([v.reg]);
        continue;
      }
      out.push(coerceArg(c, genExpr(c, r.node), p));
    } else {
      out.push(coerceArg(c, r.value, p));
    }
  }
  if (!params.some(p => p.rest)) {
    // extra arguments are evaluated and dropped. Plain nodes evaluate
    // directly; spread operands evaluate once (element reads are pure, so
    // not extracting them is observationally identical).
    for (let j = qi; j < queue.length; j++) {
      const q = queue[j];
      if (!q.spread) extra.push(genExpr(c, q.node));
      else if (!q.touched) { const v = genExpr(c, q.node); extra.push(v); }
    }
  }
  return { out, extra };
}
export function spreadIntoFrom(c, arrSlot, srcVal, elemTy, fromIdx) {
  const arrTy = arrT(elemTy);
  const srcTy = srcVal.ty;
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, ' + fromIdx + ' as u64');
  const Lc = c.newLabel('SPFC'), Lb = c.newLabel('SPFB'), Le = c.newLabel('SPFE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const len = c.fresh('r');
  if (srcTy.k === 'tup') c.ins(len + ' = ' + srcTy.elems.length);
  else c.ins(len + ' = load ' + srcVal.reg + '+0 as u64');
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
  c.ins('!' + len);
  c.fn.br(more, Lb, Le);
  c.fn.block(Lb);
  let elem;
  if (srcTy.k === 'str') {
    const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
    const ii = c.fresh('r'); c.ins(ii + ' = sext ' + i2 + ' as i64'); c.ins('!' + i2);
    const a1 = c.fresh('r'); c.ins(a1 + ' = add ' + ii + ', 1');
    const r = c.fresh('r');
    c.ins(r + ' = call @__ts_str_slice(' + srcVal.reg + ', ' + ii + ', ' + a1 + ')');
    c.ins('!' + ii); c.ins('!' + a1); c.ins('!' + i);
    elem = { reg: r, ty: STR };
  } else if (srcTy.k === 'tup') {
    c.ins('!' + i);
    elem = tupElemLoad(c, srcVal, i, elemTy);
  } else {
    const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i + ' as f64');
    c.ins('!' + i);
    elem = arrIndexRead(c, srcVal, srcTy, { reg: iF, ty: NUM });
    if (elemTy.k !== 'any' && elem.ty !== elemTy) elem = { reg: elem.reg, ty: elemTy, present: elem.present };
  }
  arrPushVal(c, arrSlot, elem, arrTy);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
  const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
  c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
}
export function evalArgs(c, fnTy, argNodes) {
  if (argNodes.some(a => a && a.type === 'SpreadElement')) return evalArgsSpread(c, fnTy, argNodes);
  const out = []; // per param: [regs]
  const extra = [];
  const params = fnTy.params;
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    if (p.rest) {
      const elems = [];
      for (let j = i; j < argNodes.length; j++) {
        if (argNodes[j].type === 'SpreadElement') throw unsupported('SPREAD', 'spread in call args');
        elems.push(genExpr(c, argNodes[j]));
      }
      const arr = buildArray(c, elems, p.ty.elem || ANY);
      out.push([arr]);
      break;
    }
    if (i < argNodes.length) {
      if (argNodes[i].type === 'SpreadElement') throw unsupported('SPREAD', 'spread in call args');
      let v;
      if ((argNodes[i].type === 'ArrowFunctionExpression' || argNodes[i].type === 'FunctionExpression') && p.ty.k === 'fn') {
        v = genFnValueInternal(c, argNodes[i], p.ty, null);
        out.push([v.reg]);
        continue;
      }
      // (pidx-census) an array literal that would infer as any[] (empty, or
      // all-any elements) must take its element type from the param: an empty
      // literal has no slots to misread, so relabelling it any[]->T[] is a
      // false positive of the any-boundary check (gate-0 F1 isSortedArray([])).
      // Only when the literal infers as any[] - a concrete literal such as
      // [1,2] keeps its own type and still goes through the check (C04/E02).
      if (argNodes[i].type === 'ArrayExpression' && p.ty.k === 'arr') {
        const st = typeOfExpr(c, argNodes[i]);
        if (st.k === 'arr' && st.elem.k === 'any') v = genArrayLiteral(c, argNodes[i], p.ty);
        else v = genExpr(c, argNodes[i]);
      } else v = genExpr(c, argNodes[i]);
      out.push(coerceArg(c, v, p));
    } else {
      out.push(sentinelArg(c, p));
    }
  }
  if (!params.some(p => p.rest)) {
    for (let j = params.length; j < argNodes.length; j++) {
      const v = genExpr(c, argNodes[j]);
      extra.push(v);
    }
  }
  return { out, extra };
}
export function coerceArg(c, v, p) {
  if (p.ty.k === 'opt') {
    const cv = c.coerce(v, p.ty);
    return [cv.reg, cv.present || c.constI64(1)];
  }
  const cv = c.coerce(v, p.ty);
  return [cv.reg];
}
export function sentinelArg(c, p) {
  if (p.ty.k === 'opt') return [c.undefSentinel(p.ty.inner), c.constI64(0)];
  return [c.undefSentinel(p.ty)];
}
export function dropArgs(c, ea) {
  for (const regs of ea.out) for (const r of regs) c.ins('!' + r);
  for (const v of ea.extra) c.dropV(v);
}
export function carriedSig(fnTy, retTy) {
  const ps = ['ptr', 'ptr', 'ptr'];
  for (const p of (fnTy ? fnTy.params : [])) {
    if (p.ty.k === 'opt') { ps.push(saTy(p.ty.inner)); ps.push('i64'); }
    else ps.push(saTy(p.ty));
  }
  const rt = !retTy || retTy.k === 'void' ? 'void' : (retTy.k === 'opt' ? 'ptr' : saTy(retTy));
  return ' : (' + ps.join(', ') + ') -> ' + rt;
}
export function emitCall(c, callee, fnpReg, envReg, selfReg, ea, retTy, fnTy) {
  const argStrs = ['rt', envReg, selfReg];
  for (const regs of ea.out) for (const r of regs) argStrs.push(r);
  const callStr = (callee || fnpReg) + '(' + argStrs.join(', ') + ')';
  const sigSuffix = (!callee && fnTy) ? carriedSig(fnTy, retTy) : '';
  const doCall = () => {
    if (!retTy || retTy.k === 'void') {
      c.ins((callee ? 'call ' : 'call_indirect ') + callStr + sigSuffix);
      dropArgs(c, ea);
      return null;
    }
    const res = c.fresh('r');
    if (callee) c.ins(res + ' = call ' + callStr);
    else c.ins(res + ' = call_indirect ' + callStr + sigSuffix);
    dropArgs(c, ea);
    if (retTy.k === 'opt') {
      const v = c.fresh('r');
      c.ins(v + ' = load ' + res + '+0 as ' + saTy(retTy.inner));
      const p = c.fresh('r');
      c.ins(p + ' = load ' + res + '+8 as i64');
      c.ins('!' + res);
      return { reg: v, ty: retTy, present: p };
    }
    return { reg: res, ty: retTy };
  };
  if (!G.excEnabled) return doCall();
  // Exception guard (batch 2): while a throw is pending, user calls are
  // skipped entirely (their side effects must not run) and the caller sees
  // the zero value; the pending flag is routed at the next check point.
  const f = rtVarLoad(c, 'exc:active');
  const Ldo = c.newLabel('XDO'), Lmerge = c.newLabel('XMG');
  if (!retTy || retTy.k === 'void') {
    const Lskip = c.newLabel('XSK');
    c.fn.br(f.reg, Lskip, Ldo);
    c.fn.block(Ldo);
    doCall();
    if (!c.fn.terminated) c.fn.jmp(Lmerge);
    c.fn.block(Lskip);
    dropArgs(c, ea);
    c.fn.jmp(Lmerge);
    c.fn.block(Lmerge);
    return null;
  }
  const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
  const pslot = retTy.k === 'opt' ? (() => { const s = c.fresh('s'); c.ins(s + ' = stack_alloc 8'); return s; })() : null;
  const Lskip = c.newLabel('XSK');
  c.fn.br(f.reg, Lskip, Ldo);
  c.fn.block(Ldo);
  const r0 = doCall();
  c.ins('store ' + slot + '+0, ' + r0.reg + ' as ' + saTy(retTy.k === 'opt' ? retTy.inner : retTy));
  c.ins('!' + r0.reg);
  if (pslot) { c.ins('store ' + pslot + '+0, ' + (r0.present || '1') + ' as i64'); if (r0.present) c.ins('!' + r0.present); }
  c.fn.jmp(Lmerge);
  c.fn.block(Lskip);
  dropArgs(c, ea);
  const z = zeroValue(c, retTy);
  c.ins('store ' + slot + '+0, ' + z.reg + ' as ' + saTy(retTy.k === 'opt' ? retTy.inner : retTy));
  c.ins('!' + z.reg);
  if (pslot) { c.ins('store ' + pslot + '+0, ' + (z.present || '0') + ' as i64'); if (z.present) c.ins('!' + z.present); }
  c.fn.jmp(Lmerge);
  c.fn.block(Lmerge);
  const out = c.fresh('r');
  c.ins(out + ' = load ' + slot + '+0 as ' + saTy(retTy.k === 'opt' ? retTy.inner : retTy));
  if (pslot) { const p = c.fresh('r'); c.ins(p + ' = load ' + pslot + '+0 as i64'); return { reg: out, ty: retTy, present: p }; }
  return { reg: out, ty: retTy };
}
export function callClosureValue(c, fv, selfReg, argNodes) {
  const ft = fv.ty;
  const ea = evalArgs(c, ft, argNodes);
  const env = c.fresh('r');
  c.ins(env + ' = load ' + fv.reg + '+0 as ptr');
  const vtp = c.fresh('r');
  c.ins(vtp + ' = load ' + fv.reg + '+8 as ptr');
  const fnp = c.fresh('r');
  c.ins(fnp + ' = load ' + vtp + '+0 as ptr');
  c.ins('!' + vtp);
  const res = emitCall(c, null, fnp, env, selfReg || '0', ea, ft.ret, ft);
  c.ins('!' + fnp);
  c.ins('!' + env);
  return res || { reg: null, ty: VOID };
}
export function callVt(c, base, ci, lay, key, argNodes, tenv) {
  const slot = lay.vtIndex.get(key);
  const entry = lay.vt[slot];
  const info = ensureMethod(entry.md.owner ? findClass(c.fc, entry.md.owner) || ci : ci, entry.md, tenv);
  const vtp = c.fresh('r');
  c.ins(vtp + ' = load ' + base.reg + '+0 as ptr');
  const fv = c.fresh('r');
  c.ins(fv + ' = load ' + vtp + '+' + (slot * 8) + ' as ptr');
  c.ins('!' + vtp);
  const ea = evalArgs(c, info.fnTy, argNodes);
  const env = c.fresh('r');
  c.ins(env + ' = load ' + fv + '+0 as ptr');
  const fvt = c.fresh('r');
  c.ins(fvt + ' = load ' + fv + '+8 as ptr');
  const fnp = c.fresh('r');
  c.ins(fnp + ' = load ' + fvt + '+0 as ptr');
  c.ins('!' + fvt);
  c.ins('!' + fv);
  const res = emitCall(c, null, fnp, env, base.reg, ea, info.fnTy.ret, info.fnTy);
  c.ins('!' + fnp);
  c.ins('!' + env);
  c.dropV(base);
  return res || { reg: null, ty: VOID };
}
export function buildArray(c, elems, elemTy) {
  const n = elems.length;
  const arr = c.fresh('r');
  c.ins(arr + ' = alloc ' + (16 + n * 8));
  c.ins('store ' + arr + '+0, ' + n + ' as u64');
  c.ins('store ' + arr + '+8, ' + n + ' as u64');
  elems.forEach((v, i) => {
    const cv = c.coerce(v, elemTy);
    c.ins('store ' + arr + '+' + (16 + i * 8) + ', ' + cv.reg + ' as ' + saTy(elemTy));
    c.ins('!' + cv.reg);
    if (cv.present) c.ins('!' + cv.present);
  });
  return arr;
}
export function printValue(c, v, err) {
  const P = err ? '@__ts_eprint_' : '@__ts_print_';
  switch (v.ty.k) {
    case 'str': c.ins('call ' + P + 'str(' + v.reg + ')'); c.ins('!' + v.reg); return;
    case 'num': case 'enum': c.ins('call ' + P + 'num(' + v.reg + ')'); c.ins('!' + v.reg); return;
    case 'bool': c.ins('call ' + P + 'bool(' + v.reg + ')'); c.ins('!' + v.reg); return;
    case 'null': if (v.reg) c.ins('!' + v.reg); c.ins('call ' + P + 'const(&TSC_NULL_S, 4)'); return;
    case 'undef': if (v.reg) c.ins('!' + v.reg); c.ins('call ' + P + 'const(&TSC_UNDEF_S, 9)'); return;
    case 'date': {
      const isn = c.fresh('r'); c.ins(isn + ' = call @__ts_is_nan(' + v.reg + ')');
      const isnz = c.fresh('r'); c.ins(isnz + ' = ne ' + isn + ', 0'); c.ins('!' + isn);
      const Lok = c.newLabel('PVDOK'), Lbad = c.newLabel('PVDBAD'), Lend = c.newLabel('PVDEND');
      c.fn.br(isnz, Lbad, Lok);
      c.fn.block(Lbad);
      const inv = strConst(Buffer.from('Invalid Date'));
      c.ins('call ' + P + 'const(&' + inv + ', 12)');
      c.fn.jmp(Lend);
      c.fn.block(Lok);
      const s = c.fresh('r');
      c.ins(s + ' = call @__ts_date_iso(' + v.reg + ')');
      c.ins('call ' + P + 'str(' + s + ')');
      c.ins('!' + s);
      c.fn.jmp(Lend);
      c.fn.block(Lend);
      c.ins('!' + v.reg);
      return;
    }
    case 'opt': {
      const has = c.fresh('r'); c.ins(has + ' = ne ' + v.present + ', 0');
      c.ins('!' + v.present);
      const Lt = c.newLabel('PVT'), Lf = c.newLabel('PVF'), Le = c.newLabel('PVE');
      c.fn.br(has, Lt, Lf);
      c.fn.block(Lt);
      printValue(c, { reg: v.reg, ty: v.ty.inner }, err);
      c.fn.jmp(Le);
      c.fn.block(Lf);
      if (v.reg) c.ins('!' + v.reg);
      c.ins('call ' + P + 'const(&TSC_UNDEF_S, 9)');
      c.fn.jmp(Le);
      c.fn.block(Le);
      return;
    }
    case 'any': case 'union': {
      const s = c.toStr(v);
      c.ins('call ' + P + 'str(' + s.reg + ')');
      c.ins('!' + s.reg);
      return;
    }
    default: throw unsupported('PRINT_OBJECT', 'console.log of ' + v.ty.k + ' (JS inspect format not in batch 1)');
  }
}
export function genCall(c, e) {
  // spread arguments are handled inside evalArgs (batch 2)
  const callee = e.callee;
  if (callee.type === 'Super') {
    // super(...) inside a constructor: call base ctor with current this
    if (!c.clsName || !c.superName) throw unsupported('SUPER_CALL', 'super() outside derived constructor');
    const baseCi = findClass(c.fc, c.superName);
    const info = ensureCtor(baseCi, {});
    const ea = evalArgs(c, ctorFnTy(baseCi, c), e.arguments);
    emitCall(c, '@' + info.saName, null, '0', 'self', ea, VOID);
    return { reg: null, ty: VOID };
  }
  if (callee.type === 'MemberExpression') return genMemberCall(c, e);
  if (callee.type === 'Identifier') {
    const name = callee.name;
    if (!c.lookup(name) && !c.captures.has(name) && !rtVarOf(c.fc, name)) {
      if (name === 'Date') throw unsupported('DATE_CALL', 'Date() without new returns a locale-format string of the current time');
      if (name === 'parseInt' || name === 'parseFloat') {
        const sv = parseArgStr(c, e.arguments[0]);
        if (name === 'parseFloat') {
          const r = c.fresh('r');
          c.ins(r + ' = call @__ts_parse_float(' + sv.reg + ')');
          c.ins('!' + sv.reg);
          return { reg: r, ty: NUM };
        }
        let rr = '0';
        if (e.arguments.length > 1) rr = toI64(c, genExpr(c, e.arguments[1]));
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_parse_int(' + sv.reg + ', ' + rr + ')');
        c.ins('!' + sv.reg);
        if (rr !== '0') c.ins('!' + rr);
        return { reg: r, ty: NUM };
      }
      if (name === 'isNaN') return globalIsNaNFinite(c, true, e.arguments[0]);
      if (name === 'isFinite') return globalIsNaNFinite(c, false, e.arguments[0]);
      if (name === 'encodeURIComponent' || name === 'decodeURIComponent') {
        if (!e.arguments.length) throw unsupported('URI_ARG', name + '() with no argument');
        const sv = c.toStr(genExpr(c, e.arguments[0]));
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_uri_' + (name === 'encodeURIComponent' ? 'encode' : 'decode') + '(' + sv.reg + ')');
        c.ins('!' + sv.reg);
        return { reg: r, ty: STR };
      }
      if (name === 'String') {
        if (!e.arguments.length) return c.litStr('');
        const v = genExpr(c, e.arguments[0]);
        return c.toStr(v);
      }
      if (name === 'Number') {
        if (!e.arguments.length) return { reg: c.constF64(0), ty: NUM };
        const v = genExpr(c, e.arguments[0]);
        return numConvert(c, v);
      }
      if (name === 'Boolean') {
        if (!e.arguments.length) return { reg: c.constI64(0), ty: BOOL };
        const v = genExpr(c, e.arguments[0]);
        const t = v.ty.k === 'union' ? truthyTagged(c, v) : c.truthy(v);
        const out = c.fresh('r'); c.ins(out + ' = zext ' + t + ' as i64'); c.ins('!' + t);
        return { reg: out, ty: BOOL };
      }
      if (name === 'Symbol') {
        const desc = e.arguments.length ? genExpr(c, e.arguments[0]) : c.litStr('');
        const sv = c.toStr(desc);
        const b = c.fresh('r');
        c.ins(b + ' = alloc 8');
        c.ins('store ' + b + '+0, ' + sv.reg + ' as ptr');
        c.ins('!' + sv.reg);
        return { reg: b, ty: SYM };
      }
      if (name === 'Array') return genArrayCtorCall(c, e);
      const fd = findFunction(c.fc, name);
      if (fd) {
        const tenv = inferTypeArgs(c, e, fd);
        const info = ensureDeclFunction(fd, tenv);
        const ea = evalArgs(c, info.fnTy, e.arguments);
        const res = emitCall(c, '@' + info.saName, null, '0', '0', ea, info.fnTy.ret);
        return res || { reg: null, ty: VOID };
      }
      if (findClass(c.fc, name)) throw unsupported('CLASS_CALL', 'class ' + name + ' called without new');
    }
    const v = genExpr(c, callee);
    if (v.ty.k === 'fn') { const r = callClosureValue(c, v, '0', e.arguments); c.ins('!' + v.reg); return r; }
    if (v.ty.k === 'obj') {
      const ci2 = findField(v.ty.fields, '__call');
      if (ci2 >= 0) {
        const fty = v.ty.fields[ci2].ty;
        const fv = c.fresh('r');
        c.ins(fv + ' = load ' + v.reg + '+' + fieldOffset(v.ty.fields, ci2) + ' as ptr');
        const r = callClosureValue(c, { reg: fv, ty: fty }, v.reg, e.arguments);
        c.ins('!' + fv);
        c.ins('!' + v.reg);
        return r;
      }
    }
    if (v.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'calling an any value (6-7)');
    throw unsupported('CALL_TARGET', 'calling a ' + v.ty.k + ' value');
  }
  const v = genExpr(c, callee);
  if (v.ty.k === 'fn') { const r = callClosureValue(c, v, '0', e.arguments); c.ins('!' + v.reg); return r; }
  if (v.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'calling an any value (6-7)');
  throw unsupported('CALL_TARGET', 'calling a ' + v.ty.k + ' value');
}
export function ctorFnTy(ci, c) {
  if (!ci.ctor || !ci.ctor.node.value) return fnT([], VOID);
  return fnTypeOfNode(ci.ctor.node.value, { fc: (c && c.fc) || ci.fc, tps: ci.typeParams || [] });
}
export function numConvert(c, v) {
  switch (v.ty.k) {
    case 'num': case 'enum': return { reg: v.reg, ty: NUM };
    case 'bool': { const f = c.fresh('r'); c.ins(f + ' = sitofp ' + v.reg + ' as f64'); c.ins('!' + v.reg); return { reg: f, ty: NUM }; }
    case 'str': {
      const len = c.fresh('r'); c.ins(len + ' = load ' + v.reg + '+0 as u64');
      const body = c.fresh('r'); c.ins(body + ' = ptr_add ' + v.reg + ', 8');
      const f = c.fresh('r'); c.ins(f + ' = call @__ts_parse_fixed(' + body + ', ' + len + ')');
      c.ins('!' + body); c.ins('!' + len); c.ins('!' + v.reg);
      return { reg: f, ty: NUM };
    }
    case 'null': if (v.reg) c.ins('!' + v.reg); return { reg: c.constF64(0), ty: NUM };
    default: throw unsupported('NUMBER_CONVERT', 'Number(' + v.ty.k + ')');
  }
}

export function callClosureValues(c, fv, selfReg, values) {
  const ft = fv.ty;
  const ea = { out: [], extra: [] };
  ft.params.forEach((p, i) => {
    if (p.rest) {
      const rest = values.slice(i).map(v => v);
      ea.out.push([buildArray(c, rest, p.ty.elem || ANY)]);
    } else if (i < values.length) {
      ea.out.push(coerceArg(c, values[i], p));
    } else {
      ea.out.push(sentinelArg(c, p));
    }
  });
  const env = c.fresh('r');
  c.ins(env + ' = load ' + fv.reg + '+0 as ptr');
  const vtp = c.fresh('r');
  c.ins(vtp + ' = load ' + fv.reg + '+8 as ptr');
  const fnp = c.fresh('r');
  c.ins(fnp + ' = load ' + vtp + '+0 as ptr');
  c.ins('!' + vtp);
  const res = emitCall(c, null, fnp, env, selfReg || '0', ea, ft.ret, ft);
  c.ins('!' + fnp);
  c.ins('!' + env);
  return res || { reg: null, ty: VOID };
}
export function toI64(c, v) {
  const t = c.fresh('r');
  c.ins(t + ' = fptosi ' + v.reg + ' as i64');
  c.ins('!' + v.reg);
  return t;
}
export function objHasOwn(c, base, fields, baseOff, keyNode) {
  const named = fields.filter(f => f.symId == null);
  const offOf = (f) => baseOff + fieldOffset(fields, fields.indexOf(f));
  if (keyNode && keyNode.type === 'Literal' && typeof keyNode.value === 'string') {
    const f = named.find(x => x.name === keyNode.value);
    if (!f) { c.dropV(base); return { reg: c.constI64(0), ty: BOOL }; }
    if (!fieldIsOpt(f)) { c.dropV(base); return { reg: c.constI64(1), ty: BOOL }; }
    const has = c.fresh('r'); c.ins(has + ' = load ' + base.reg + '+' + (offOf(f) + 8) + ' as i64');
    const ne = c.fresh('r'); c.ins(ne + ' = ne ' + has + ', 0'); c.ins('!' + has);
    const r = c.fresh('r'); c.ins(r + ' = zext ' + ne + ' as i64'); c.ins('!' + ne);
    c.dropV(base);
    return { reg: r, ty: BOOL };
  }
  if (!keyNode) { c.dropV(base); return { reg: c.constI64(0), ty: BOOL }; }
  const kv0 = genExpr(c, keyNode);
  const kv = kv0.ty.k === 'str' ? kv0 : c.toStr(kv0);
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  c.ins('store ' + resSlot + '+0, 0 as i64');
  for (const f of named) {
    const nm = c.litStr(f.name);
    const eq = c.fresh('r'); c.ins(eq + ' = call @__ts_str_eq(' + kv.reg + ', ' + nm.reg + ')');
    c.ins('!' + nm.reg);
    let cond = eq;
    if (fieldIsOpt(f)) {
      const has = c.fresh('r'); c.ins(has + ' = load ' + base.reg + '+' + (offOf(f) + 8) + ' as i64');
      const a2 = c.fresh('r'); c.ins(a2 + ' = and ' + eq + ', ' + has); c.ins('!' + eq); c.ins('!' + has);
      cond = a2;
    }
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + resSlot + '+0 as i64');
    const nx = c.fresh('r'); c.ins(nx + ' = or ' + cur + ', ' + cond); c.ins('!' + cur); c.ins('!' + cond);
    c.ins('store ' + resSlot + '+0, ' + nx + ' as i64'); c.ins('!' + nx);
  }
  c.ins('!' + kv.reg);
  c.dropV(base);
  const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as i64');
  return { reg: out, ty: BOOL };
}

// ---------------- Array constructor + statics (gap #2) ----------------
// Bridges the Array forms the F2 files need (muse DM 24290 ruling 3):
//   Array.from({length: n}, mapfn) / Array.from(arr[, mapfn])
//   Array(n).fill(v) / new Array(n).fill(v)
//   Array.of(...) / Array(a, b, ...) / new Array(a, b, ...)
//   Array() / new Array()
// A bare Array(n) (length form) is a sparse array — the translator has no
// hole representation (array literals reject holes with SPARSE_ARRAY, and the
// census F1 check rejects re-labelling any[] as a concrete array) — so a
// bare length form is rejected SPARSE_ARRAY; only the immediate dense uses
// (fill, length) are bridged, with the element type taken from the use.
export function isArrayLengthCallNode(c, node) {
  if (!node) return false;
  if (node.type !== 'CallExpression' && node.type !== 'NewExpression') return false;
  if (!isId(node.callee, 'Array')) return false;
  const args = node.arguments || [];
  if (args.length !== 1) return false;
  const at = typeOfExpr(c, args[0]);
  return at.k === 'num' || at.k === 'enum' || (at.k === 'lit' && at.base && at.base.k === 'num');
}
// Allocate a length-n array of elemTy (n = clamped i64 length reg, consumed);
// every slot is set to the element type's zero value (for numbers the
// undefined sentinel, so a hole reads as undefined, not 0 or garbage).
// Pass zeroFill=false when only the length is read (Array(n).length).
export function allocLenArr(c, lenI, elemTy, zeroFill) {
  const neg = c.fresh('r'); c.ins(neg + ' = slt ' + lenI + ', 0');
  const Ln = c.newLabel('ALN'), Lp = c.newLabel('ALP'), Lm = c.newLabel('ALM');
  const lenSlot = c.fresh('s'); c.ins(lenSlot + ' = stack_alloc 8');
  c.fn.br(neg, Ln, Lp);
  c.fn.block(Ln);
  c.ins('store ' + lenSlot + '+0, 0 as i64'); c.ins('!' + lenI);
  c.fn.jmp(Lm);
  c.fn.block(Lp);
  c.ins('store ' + lenSlot + '+0, ' + lenI + ' as i64'); c.ins('!' + lenI);
  c.fn.jmp(Lm);
  c.fn.block(Lm);
  const lenA = c.fresh('r'); c.ins(lenA + ' = load ' + lenSlot + '+0 as u64');
  const lenB = c.fresh('r'); c.ins(lenB + ' = load ' + lenSlot + '+0 as u64');
  const arr = allocArrDyn(c, lenA, lenB);
  const bt = arrT(elemTy);
  if (zeroFill === false) return { reg: arr, ty: bt };
  const zv = elemTy.k === 'any'
    ? { reg: c.boxAny({ reg: c.undefSentinel(UNDEF), ty: UNDEF }), ty: ANY }
    : zeroValue(c, elemTy);
  const valSlot = c.fresh('s'); c.ins(valSlot + ' = stack_alloc 8');
  c.ins('store ' + valSlot + '+0, ' + zv.reg + ' as ' + saTy(elemTy));
  c.ins('!' + zv.reg);
  if (zv.present) c.ins('!' + zv.present);
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 0 as u64');
  const Lc = c.newLabel('ALC'), Lb = c.newLabel('ALB'), Le = c.newLabel('ALE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const len = c.fresh('r'); c.ins(len + ' = load ' + lenSlot + '+0 as u64');
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
  c.fn.br(more, Lb, Le);
  c.fn.block(Lb);
  const v = c.fresh('r'); c.ins(v + ' = load ' + valSlot + '+0 as ' + saTy(elemTy));
  const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
  writeElemAt(c, arr, bt, i1, { reg: v, ty: elemTy });
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
  const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
  c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
  c.ins('!' + i);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
  return { reg: arr, ty: bt };
}
// Array(n) / new Array(n): allocate a length-n array of elemTy.
// JS throws RangeError for n < 0 or non-integer; the translator has no
// RangeError surface, so n is truncated (fptosi) and clamped to >= 0.
export function genArrayLength(c, node, elemTy, zeroFill) {
  const lv = genExpr(c, node.arguments[0]);
  if (lv.ty.k !== 'num' && lv.ty.k !== 'enum' && !(lv.ty.k === 'lit' && lv.ty.base && lv.ty.base.k === 'num')) {
    throw unsupported('ARRAY_STATIC', 'Array length is not a number');
  }
  const lenI = numToI64(c, lv);
  return allocLenArr(c, lenI, elemTy, zeroFill);
}
// Array(...) / new Array(...) constructor call (gap #2).
export function genArrayCtorCall(c, e) {
  const args = e.arguments || [];
  const targs = (e.typeArguments && e.typeArguments.params) || [];
  let elemTy = null;
  if (targs.length === 1) elemTy = resolveTypeNode(targs[0], c.fc, new Set());
  if (!args.length) return { reg: buildArray(c, [], elemTy || ANY), ty: arrT(elemTy || ANY) };
  if (args.length === 1) {
    const at = typeOfExpr(c, args[0]);
    const atNum = at.k === 'num' || at.k === 'enum' || (at.k === 'lit' && at.base && at.base.k === 'num');
    if (atNum) {
      // length form: with an explicit element type the holes are typed;
      // without one the element type is unknowable — reject, do not guess.
      if (elemTy) return genArrayLength(c, e, elemTy, true);
      throw unsupported('SPARSE_ARRAY', 'Array(n) holes (length form without fill)');
    }
    if (at.k === 'any') throw unsupported('ARRAY_STATIC', 'Array(any) — length vs element undecidable');
    const et = elemTy || (at.k === 'lit' ? at.base : at);
    const v = genExpr(c, args[0]);
    return { reg: buildArray(c, [v], et), ty: arrT(et) };
  }
  let m = elemTy;
  if (!m) {
    m = typeOfExpr(c, args[0]);
    for (let i = 1; i < args.length; i++) m = mergeTypes(m, typeOfExpr(c, args[i]));
    if (m.k === 'lit') m = m.base;
  }
  const elems = args.map(a => genExpr(c, a));
  return { reg: buildArray(c, elems, m), ty: arrT(m) };
}
// Shared Array.from mapfn loop: out[i] = cb(readElem(i), i, src).
// out is the (already allocated) output array; its +0 is the length.
// baseSlot holds the source (array or array-like object); readElem(iReg)
// reads the i-th source value and consumes iReg.
function arrayFromMapLoop(c, cb, out, resTy, baseSlot, srcTy, readElem) {
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 0 as u64');
  const Lc = c.newLabel('AFC'), Lb = c.newLabel('AFB'), Le = c.newLabel('AFE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const len = arrLenReg(c, out);
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
  c.fn.br(more, Lb, Le);
  c.fn.block(Lb);
  const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
  const elem = readElem(i1);
  const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
  const rr = callArrCallback(c, cb, baseSlot, srcTy, elem, i2);
  if (!rr || !rr.reg) throw unsupported('ARRAY_FROM', 'Array.from mapfn returned no value');
  const i3 = c.fresh('r'); c.ins(i3 + ' = load ' + iSlot + '+0 as u64');
  writeElemAt(c, out, resTy, i3, rr);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
  const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
  c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
  c.ins('!' + i);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
  c.ins('!' + cb.reg);
}
// Array.from(source[, mapfn]) (gap #2).
export function arrayFrom(c, e) {
  const args = e.arguments || [];
  if (!args.length) throw unsupported('ARRAY_FROM', 'Array.from() without source');
  const srcNode = args[0];
  const mapNode = args[1];
  const srcTy = typeOfExpr(c, srcNode);
  if (srcTy.k === 'arr') {
    const src = genExpr(c, srcNode);
    const bt = src.ty;
    if (!mapNode) {
      const out = arrShallowCopy(c, src);
      c.ins('!' + src.reg);
      return out;
    }
    const cb = getArrCallback(c, e, 1, [{ name: 'v', ty: bt.elem, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], ANY, 'ARRAY_CALLBACK');
    const retTy = cb.ty.ret;
    if (retTy.k === 'void') throw unsupported('ARRAY_FROM', 'Array.from mapfn returns void');
    const resTy = arrT(retTy);
    const out = allocArrDyn(c, arrLenReg(c, src.reg), arrLenReg(c, src.reg));
    const baseSlot = arrBaseSlot(c, src);
    arrayFromMapLoop(c, cb, out, resTy, baseSlot, bt, (iReg) => {
      const b = c.fresh('r'); c.ins(b + ' = load ' + baseSlot + '+0 as ptr');
      const elem = readElemAt(c, b, bt, iReg); c.ins('!' + b);
      return elem;
    });
    return { reg: out, ty: resTy };
  }
  if (srcTy.k === 'obj') {
    const fields = srcTy.fields;
    const li = findField(fields, 'length');
    if (li < 0) throw unsupported('ARRAY_STATIC', 'Array.from of object without length');
    if (fieldIsOpt(fields[li])) throw unsupported('ARRAY_STATIC', 'Array.from length is optional');
    const lenTy = fieldInner(fields[li]);
    if (lenTy.k !== 'num' && lenTy.k !== 'enum' && !(lenTy.k === 'lit' && lenTy.base && lenTy.base.k === 'num')) {
      throw unsupported('ARRAY_STATIC', 'Array.from length is not a number');
    }
    const src = genExpr(c, srcNode);
    const off = fieldOffset(fields, li);
    const lenF = c.fresh('r'); c.ins(lenF + ' = load ' + src.reg + '+' + off + ' as f64');
    const lenI = numToI64(c, { reg: lenF, ty: NUM });
    if (!mapNode) {
      // no mapfn: the elements stay holes (undefined)
      c.ins('!' + src.reg);
      return allocLenArr(c, lenI, UNDEF, true);
    }
    const cb = getArrCallback(c, e, 1, [{ name: 'v', ty: UNDEF, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: src.ty, opt: false }], ANY, 'ARRAY_CALLBACK');
    const retTy = cb.ty.ret;
    if (retTy.k === 'void') throw unsupported('ARRAY_FROM', 'Array.from mapfn returns void');
    const resTy = arrT(retTy);
    const out = allocLenArr(c, lenI, retTy, false);
    const baseSlot = arrBaseSlot(c, src);
    arrayFromMapLoop(c, cb, out.reg, resTy, baseSlot, src.ty, (iReg) => {
      c.ins('!' + iReg);
      return { reg: c.undefSentinel(UNDEF), ty: UNDEF };
    });
    return { reg: out.reg, ty: resTy };
  }
  throw unsupported('ARRAY_STATIC', 'Array.from of ' + srcTy.k);
}
// Array.from / Array.of (gap #2). Array.isArray stays rejected by the
// rejectScan pre-scan (UNSUPPORTED_ARRAY_ISARRAY, dynamic tag surface);
// other statics keep the ARRAY_STATIC rejection.
export function arrayStaticCall(c, mn, e) {
  if (mn === 'of') {
    const args = e.arguments || [];
    let m = ANY;
    if (args.length) {
      m = typeOfExpr(c, args[0]);
      for (let i = 1; i < args.length; i++) m = mergeTypes(m, typeOfExpr(c, args[i]));
      if (m.k === 'lit') m = m.base;
    }
    const elems = args.map(a => genExpr(c, a));
    return { reg: buildArray(c, elems, m), ty: arrT(m) };
  }
  if (mn === 'from') return arrayFrom(c, e);
  throw unsupported('ARRAY_STATIC', 'Array.' + mn);
}

export function genMemberCall(c, e) {
  const callee = e.callee;
  const mn = memberName(callee);
  const obj = callee.object;
  if (obj.type === 'Super') {
    if (!c.clsName || !c.superName) throw unsupported('SUPER', 'super method call outside derived class');
    const baseCi = findClass(c.fc, c.superName);
    const lay = classLayout(baseCi);
    const key = mn + ':method';
    if (!lay.vtIndex.has(key)) throw unsupported('SUPER_METHOD', mn);
    const entry = lay.vt[lay.vtIndex.get(key)];
    const ownerCi = findClass(c.fc, entry.md.owner) || baseCi;
    const info = ensureMethod(ownerCi, entry.md, {});
    const ea = evalArgs(c, info.fnTy, e.arguments);
    const res = emitCall(c, '@' + info.saName, null, '0', 'self', ea, info.fnTy.ret);
    return res || { reg: null, ty: VOID };
  }
  if (obj.type === 'Identifier' && !c.lookup(obj.name) && !c.captures.has(obj.name) && !rtVarOf(c.fc, obj.name)) {
    const root = obj.name;
    if (root === 'console' && (mn === 'log' || mn === 'info' || mn === 'warn' || mn === 'error')) {
      return consoleCall(c, mn, e);
    }
    if (root === 'Date') return dateStaticCall(c, mn, e);
    if (root === 'Number' && (mn === 'parseInt' || mn === 'parseFloat')) return globalParseCall(c, mn, e.arguments);
    if (root === 'Math') return mathCall(c, mn, e.arguments);
    if (root === 'Object') return objectCall(c, mn, e);
    if (root === 'JSON') return jsonCall(c, mn, e);
    if (root === 'Number') return numberCall(c, mn, e);
    if (root === 'Array') return arrayStaticCall(c, mn, e);
    const ci = findClass(c.fc, root);
    if (ci && mn) {
      const sm = ci.statics.methods.get(mn + ':method');
      if (sm) {
        const info = ensureMethod(ci, sm, {});
        const ea = evalArgs(c, info.fnTy, e.arguments);
        const res = emitCall(c, '@' + info.saName, null, '0', '0', ea, info.fnTy.ret);
        return res || { reg: null, ty: VOID };
      }
      throw unsupported('STATIC_CALL', root + '.' + mn);
    }
    const q = resolveQualified(c, callee);
    if (q && q.kind === 'fn') {
      const tenv = inferTypeArgs(c, e, q.fd);
      const info = ensureDeclFunction(q.fd, tenv);
      const ea = evalArgs(c, info.fnTy, e.arguments);
      const res = emitCall(c, '@' + info.saName, null, '0', '0', ea, info.fnTy.ret);
      return res || { reg: null, ty: VOID };
    }
  }
  // push/unshift/splice need a write-back target (array may reallocate)
  if ((mn === 'push' || mn === 'unshift' || mn === 'splice') && (obj.type === 'Identifier' || obj.type === 'MemberExpression')) {
    const ot = typeOfExpr(c, obj);
    if (ot.k === 'arr') {
      if (mn === 'push') return arrPush(c, e, ot);
      if (mn === 'unshift') return arrUnshift(c, e, ot);
      return arrSplice(c, e, ot);
    }
  }
  // date setters need a write-back target too
  if (mn && Object.prototype.hasOwnProperty.call(DATE_SETTER_FIELDS, mn)) {
    const ot = typeOfExpr(c, obj);
    if (ot.k === 'date') return dateSetter(c, e);
  }
  // Array(n).fill(v): the fill value's type is the element type (gap #2).
  // A bare Array(n) is rejected as SPARSE_ARRAY by genCall/genNew, so this
  // must run before the base is generated.
  if (mn === 'fill' && isArrayLengthCallNode(c, obj)) {
    const elemTy = e.arguments.length ? typeOfExpr(c, e.arguments[0]) : ANY;
    const base = genArrayLength(c, obj, elemTy.k === 'lit' ? elemTy.base : elemTy, true);
    return arrMethod(c, base, mn, e);
  }
  const base = genExpr(c, obj);
  switch (base.ty.k) {
    case 'str': return strMethod(c, base, mn, e);
    case 'num': case 'enum': return numMethod(c, base, mn, e);
    case 'bool': {
      if (mn === 'toString') { const r = c.fresh('r'); c.ins(r + ' = call @__ts_bool_str(' + base.reg + ')'); c.dropV(base); return { reg: r, ty: STR }; }
      throw unsupported('BOOL_METHOD', mn);
    }
    case 'arr': case 'tup': return arrMethod(c, base, mn, e);
    case 'cls': {
      const ci = findClass(c.fc, base.ty.name);
      const lay = classLayout(ci);
      const key = mn + ':method';
      if (lay.vtIndex.has(key)) return callVt(c, base, ci, lay, key, e.arguments, classTypeEnv(ci, base.ty));
      const fi = mn ? lay.fields.findIndex(f => f.name === mn) : -1;
      if (fi >= 0 && lay.fields[fi].ty.k === 'fn') {
        const f = lay.fields[fi];
        const fv = c.fresh('r');
        c.ins(fv + ' = load ' + base.reg + '+' + (8 + fieldOffset(lay.fields, fi)) + ' as ptr');
        const r = callClosureValue(c, { reg: fv, ty: f.ty }, base.reg, e.arguments);
        c.ins('!' + fv);
        c.dropV(base);
        return r;
      }
      if (mn === 'hasOwnProperty') return objHasOwn(c, base, lay.fields, 8, e.arguments[0]);
      if (mn === 'toString') { c.dropV(base); return c.litStr('[object Object]'); }
      if (mn === 'valueOf') return base;
      throw unsupported('CLS_METHOD', base.ty.name + '.' + mn);
    }
    case 'obj': {
      const fi = mn ? findField(base.ty.fields, mn) : -1;
      if (fi >= 0 && base.ty.fields[fi].ty.k === 'fn') {
        const f = base.ty.fields[fi];
        const fv = c.fresh('r');
        c.ins(fv + ' = load ' + base.reg + '+' + fieldOffset(base.ty.fields, fi) + ' as ptr');
        const r = callClosureValue(c, { reg: fv, ty: f.ty }, base.reg, e.arguments);
        c.ins('!' + fv);
        c.dropV(base);
        return r;
      }
      if (mn === 'hasOwnProperty') return objHasOwn(c, base, base.ty.fields, 0, e.arguments[0]);
      if (mn === 'toString') { c.dropV(base); return c.litStr('[object Object]'); }
      if (mn === 'valueOf') return base;
      throw unsupported('OBJ_METHOD', mn);
    }
    case 'date': {
      if (mn === 'toISOString') {
        const isn = c.fresh('r'); c.ins(isn + ' = call @__ts_is_nan(' + base.reg + ')');
        const isnz = c.fresh('r'); c.ins(isnz + ' = ne ' + isn + ', 0'); c.ins('!' + isn);
        const Lbad = c.newLabel('DIB'), Lok = c.newLabel('DIO');
        c.fn.br(isnz, Lbad, Lok);
        c.fn.block(Lbad);
        c.dropV(base);
        c.ins('panic(77052)');
        c.fn.block(Lok);
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_date_iso(' + base.reg + ')');
        c.dropV(base);
        return { reg: r, ty: STR };
      }
      if (mn === 'getTime' || mn === 'valueOf') return { reg: base.reg, ty: NUM };
      const GETTER_OFF = {
        getFullYear: 8, getUTCFullYear: 8, getMonth: 16, getUTCMonth: 16,
        getDate: 24, getUTCDate: 24, getDay: 32, getUTCDay: 32,
        getHours: 40, getUTCHours: 40, getMinutes: 48, getUTCMinutes: 48,
        getSeconds: 56, getUTCSeconds: 56, getMilliseconds: 64, getUTCMilliseconds: 64,
      };
      if (mn && Object.prototype.hasOwnProperty.call(GETTER_OFF, mn)) {
        const r = dateField(c, base.reg, GETTER_OFF[mn]);
        c.dropV(base);
        return { reg: r, ty: NUM };
      }
      throw unsupported('DATE_METHOD', mn);
    }
    case 'fn': {
      if (mn === 'call') {
        const thisV = e.arguments.length ? genExpr(c, e.arguments[0]) : { reg: null, ty: UNDEF };
        const selfReg = thisV && thisV.reg && !['num', 'bool', 'enum', 'null', 'undef', 'void'].includes(thisV.ty.k) ? thisV.reg : '0';
        const r = callClosureValue(c, base, selfReg, e.arguments.slice(1));
        if (thisV && thisV.reg) c.dropV(thisV);
        c.dropV(base);
        return r;
      }
      if (mn === 'apply') {
        const thisV = e.arguments.length ? genExpr(c, e.arguments[0]) : { reg: null, ty: UNDEF };
        const arrV = e.arguments.length > 1 ? genExpr(c, e.arguments[1]) : null;
        const selfReg = thisV && thisV.reg && !['num', 'bool', 'enum', 'null', 'undef', 'void'].includes(thisV.ty.k) ? thisV.reg : '0';
        const r = applyCall(c, base, selfReg, arrV);
        if (thisV && thisV.reg) c.dropV(thisV);
        if (arrV && arrV.reg) c.dropV(arrV);
        c.dropV(base);
        return r;
      }
      throw unsupported('FN_METHOD', mn);
    }
    case 'sym': {
      if (mn === 'toString') return c.toStr(base);
      if (mn === 'valueOf') return base;
      throw unsupported('SYM_METHOD', mn);
    }
    case 'any': throw unsupported('ANY_ESCAPE', 'method call on any (6-7)');
    case 'union': throw unsupported('UNION_METHOD', 'method call on union value');
    default: throw unsupported('METHOD_OF', 'method call on ' + base.ty.k);
  }
}
export function applyCall(c, fv, selfReg, arrV) {
  const ft = fv.ty;
  const retTy = ft.ret;
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  let resP = null;
  if (retTy.k === 'opt') { resP = c.fresh('s'); c.ins(resP + ' = stack_alloc 8'); }
  const Lend = c.newLabel('APE'), LendT = c.newLabel('APET');
  const arrReg = arrV && arrV.reg ? arrV.reg : null;
  let lenReg = null;
  if (arrReg) { lenReg = c.fresh('r'); c.ins(lenReg + ' = load ' + arrReg + '+0 as u64'); }
  else { lenReg = c.constI64(0); }
  const maxN = Math.min(ft.params.length + 2, 7);
  for (let n = 0; n <= maxN; n++) {
    const eq = c.fresh('r');
    c.ins(eq + ' = eq ' + lenReg + ', ' + n);
    const Lcase = c.newLabel('APC'), Lnext = c.newLabel('APN');
    const isLast = n === maxN;
    c.fn.br(eq, Lcase, isLast ? LendT : Lnext);
    c.fn.block(Lcase);
    const values = [];
    for (let i = 0; i < n; i++) {
      const ev = c.fresh('r');
      c.ins(ev + ' = load ' + arrReg + '+' + (16 + i * 8) + ' as ptr');
      values.push({ reg: ev, ty: ANY });
    }
    const r = callClosureValues(c, fv, selfReg, values);
    if (retTy.k !== 'void' && r && r.reg) {
      c.ins('store ' + resSlot + '+0, ' + r.reg + ' as ' + saTy(retTy));
      c.ins('!' + r.reg);
      if (retTy.k === 'opt') { c.ins('store ' + resP + '+0, ' + (r.present || '1') + ' as i64'); if (r.present) c.ins('!' + r.present); }
    }
    c.fn.jmp(Lend);
    if (!isLast) c.fn.block(Lnext);
  }
  c.fn.block(LendT);
  c.fn.jmp(Lend);
  c.fn.block(Lend);
  c.ins('!' + lenReg);
  if (retTy.k === 'void') return { reg: null, ty: VOID };
  const out = { reg: c.fresh('r'), ty: retTy };
  c.ins(out.reg + ' = load ' + resSlot + '+0 as ' + saTy(retTy));
  if (retTy.k === 'opt') { out.present = c.fresh('r'); c.ins(out.present + ' = load ' + resP + '+0 as i64'); }
  return out;
}
export function parseArgStr(c, node) {
  if (!node) return c.litStr('');
  const v = genExpr(c, node);
  if (v.ty.k === 'str') return v;
  return c.toStr(v);
}
export function numberCall(c, mn, e) {
  switch (mn) {
    case 'isInteger': case 'isFinite': case 'isNaN': {
      if (!e.arguments.length) return { reg: c.constI64(0), ty: BOOL };
      const v = genExpr(c, e.arguments[0]);
      const k = v.ty.k === 'lit' ? v.ty.base.k : v.ty.k;
      if (k !== 'num' && k !== 'enum') {
        // Number.* predicates never coerce: a non-number argument is false
        c.dropV(v);
        return { reg: c.constI64(0), ty: BOOL };
      }
      const helper = mn === 'isInteger' ? '@__ts_is_int' : mn === 'isFinite' ? '@__ts_is_finite' : '@__ts_is_nan';
      const r = c.fresh('r');
      c.ins(r + ' = call ' + helper + '(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: BOOL };
    }
    case 'parseInt': {
      const sv = parseArgStr(c, e.arguments[0]);
      let rr = '0';
      if (e.arguments.length > 1) rr = toI64(c, genExpr(c, e.arguments[1]));
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_parse_int(' + sv.reg + ', ' + rr + ')');
      c.ins('!' + sv.reg);
      if (rr !== '0') c.ins('!' + rr);
      return { reg: r, ty: NUM };
    }
    case 'parseFloat': {
      const sv = parseArgStr(c, e.arguments[0]);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_parse_float(' + sv.reg + ')');
      c.ins('!' + sv.reg);
      return { reg: r, ty: NUM };
    }
  }
  throw unsupported('NUMBER_' + mn, 'Number.' + mn);
}
export function globalIsNaNFinite(c, wantNaN, node) {
  const done = (b) => ({ reg: c.constI64(b ? 1 : 0), ty: BOOL });
  if (!node) return done(wantNaN); // Number(undefined) is NaN
  const v = genExpr(c, node);
  const k = v.ty.k === 'lit' ? v.ty.base.k : v.ty.k;
  switch (k) {
    case 'num': case 'enum': {
      const r = c.fresh('r');
      c.ins(r + ' = call ' + (wantNaN ? '@__ts_is_nan' : '@__ts_is_finite') + '(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: BOOL };
    }
    case 'bool': case 'null': case 'date':
      if (v.reg) c.ins('!' + v.reg);
      return done(!wantNaN);
    case 'undef':
      if (v.reg) c.ins('!' + v.reg);
      return done(wantNaN);
    case 'str': {
      const cls = c.fresh('r');
      c.ins(cls + ' = call @__ts_str_num_class(' + v.reg + ')');
      c.ins('!' + v.reg);
      const eqv = c.fresh('r');
      c.ins(eqv + ' = eq ' + cls + ', ' + (wantNaN ? '1' : '0'));
      c.ins('!' + cls);
      const r = c.fresh('r');
      c.ins(r + ' = zext ' + eqv + ' as i64');
      c.ins('!' + eqv);
      return { reg: r, ty: BOOL };
    }
    case 'opt': {
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const has = c.fresh('r'); c.ins(has + ' = ne ' + v.present + ', 0');
      c.ins('!' + v.present);
      const Lt = c.newLabel('GNT'), Lf = c.newLabel('GNF'), Le = c.newLabel('GNE');
      c.fn.br(has, Lt, Lf);
      c.fn.block(Lt);
      const inner = globalIsNaNFiniteVal(c, wantNaN, { reg: v.reg, ty: v.ty.inner });
      c.ins('store ' + resSlot + '+0, ' + inner.reg + ' as i64');
      c.ins('!' + inner.reg);
      c.fn.jmp(Le);
      c.fn.block(Lf);
      if (v.reg) c.ins('!' + v.reg);
      c.ins('store ' + resSlot + '+0, ' + (wantNaN ? '1' : '0') + ' as i64');
      c.fn.jmp(Le);
      c.fn.block(Le);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as i64');
      return { reg: out, ty: BOOL };
    }
    default:
      // obj/arr/fn/sym: Number() of these is NaN in the static model
      // (empty/single-element array coercions are a registered divergence)
      c.dropV(v);
      return done(wantNaN);
  }
}
export function globalIsNaNFiniteVal(c, wantNaN, v) {
  // value-level twin of globalIsNaNFinite for already-materialised values
  const k = v.ty.k === 'lit' ? v.ty.base.k : v.ty.k;
  if (k === 'num' || k === 'enum') {
    const r = c.fresh('r');
    c.ins(r + ' = call ' + (wantNaN ? '@__ts_is_nan' : '@__ts_is_finite') + '(' + v.reg + ')');
    c.ins('!' + v.reg);
    return { reg: r, ty: BOOL };
  }
  if (k === 'str') {
    const cls = c.fresh('r');
    c.ins(cls + ' = call @__ts_str_num_class(' + v.reg + ')');
    c.ins('!' + v.reg);
    const eqv = c.fresh('r');
    c.ins(eqv + ' = eq ' + cls + ', ' + (wantNaN ? '1' : '0'));
    c.ins('!' + cls);
    const r = c.fresh('r');
    c.ins(r + ' = zext ' + eqv + ' as i64');
    c.ins('!' + eqv);
    return { reg: r, ty: BOOL };
  }
  if (v.reg) c.ins('!' + v.reg);
  return { reg: c.constI64((k === 'bool' || k === 'null' || k === 'date') !== wantNaN ? 1 : 0), ty: BOOL };
}
export function mathCall(c, mn, argNodes) {
  const arg = (i) => genExpr(c, argNodes[i]);
  switch (mn) {
    case 'floor': case 'trunc': {
      const v = arg(0);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_' + mn + '(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: NUM };
    }
    case 'ceil': {
      const v = arg(0);
      const nv = c.fresh('r'); const z = c.constF64(0);
      c.ins(nv + ' = fsub ' + z + ', ' + v.reg);
      c.ins('!' + z); c.ins('!' + v.reg);
      const f = c.fresh('r');
      c.ins(f + ' = call @__ts_floor(' + nv + ')');
      c.ins('!' + nv);
      const z2 = c.constF64(0);
      const r = c.fresh('r');
      c.ins(r + ' = fsub ' + z2 + ', ' + f);
      c.ins('!' + z2); c.ins('!' + f);
      return { reg: r, ty: NUM };
    }
    case 'round': {
      const v = arg(0);
      const h = c.constF64(0.5);
      const s = c.fresh('r');
      c.ins(s + ' = fadd ' + v.reg + ', ' + h);
      c.ins('!' + v.reg); c.ins('!' + h);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_floor(' + s + ')');
      c.ins('!' + s);
      return { reg: r, ty: NUM };
    }
    case 'pow': {
      const a = arg(0);
      const b = arg(1);
      const r = c.fresh('r');
      c.ins(r + ' = call @sa_math_pow(' + a.reg + ', ' + b.reg + ')');
      c.ins('!' + a.reg); c.ins('!' + b.reg);
      return { reg: r, ty: NUM };
    }
    case 'sqrt': {
      const v = arg(0);
      const r = c.fresh('r');
      c.ins(r + ' = call @sa_math_sqrt(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: NUM };
    }
    case 'sign': {
      const v = arg(0);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_sign(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: NUM };
    }
    case 'random': {
      const r = c.fresh('r');
      c.ins(r + ' = call @sa_math_random()');
      return { reg: r, ty: NUM };
    }
    case 'abs': {
      const v = arg(0);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_fabs(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: NUM };
    }
    case 'max': case 'min': {
      if (!argNodes.length) return { reg: c.constF64(mn === 'max' ? -Infinity : Infinity), ty: NUM };
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      const v0 = arg(0);
      c.ins('store ' + slot + '+0, ' + v0.reg + ' as f64');
      c.ins('!' + v0.reg);
      for (let i = 1; i < argNodes.length; i++) {
        const vi = arg(i);
        const acc = c.fresh('r'); c.ins(acc + ' = load ' + slot + '+0 as f64');
        const cmp = c.fresh('r');
        c.ins(cmp + ' = ' + (mn === 'max' ? 'fcmp_gt ' : 'fcmp_lt ') + vi.reg + ', ' + acc);
        c.ins('!' + acc);
        const Lt = c.newLabel('MMT'), Lf = c.newLabel('MMF'), Le = c.newLabel('MME');
        c.fn.br(cmp, Lt, Lf);
        c.fn.block(Lt);
        c.ins('store ' + slot + '+0, ' + vi.reg + ' as f64');
        c.ins('!' + vi.reg);
        c.fn.jmp(Le);
        c.fn.block(Lf);
        c.ins('!' + vi.reg);
        c.fn.jmp(Le);
        c.fn.block(Le);
      }
      const out = c.fresh('r');
      c.ins(out + ' = load ' + slot + '+0 as f64');
      return { reg: out, ty: NUM };
    }
    default: throw unsupported('MATH_' + mn, 'Math.' + mn);
  }
}
export function nanReg(c) {
  const r = c.fresh('r');
  c.ins(r + ' = bitcast 9221120237041090561 as f64');
  return r;
}
// Strict ToNumber subset for isNaN/isFinite/%d/setTime: num direct, string
// via @__ts_to_number (full-string parse), bool -> 0/1, null -> 0,
// undefined -> NaN, date -> its ms value. Anything else is a loud reject.
export function toNumberVal(c, v) {
  switch (v.ty.k) {
    case 'num': case 'enum': return { reg: v.reg, ty: NUM };
    case 'str': {
      const r = c.fresh('r'); c.ins(r + ' = call @__ts_to_number(' + v.reg + ')'); c.ins('!' + v.reg);
      return { reg: r, ty: NUM };
    }
    case 'bool': {
      const f = c.fresh('r'); c.ins(f + ' = sitofp ' + v.reg + ' as f64'); c.ins('!' + v.reg);
      return { reg: f, ty: NUM };
    }
    case 'null': if (v.reg) c.ins('!' + v.reg); return { reg: c.constF64(0), ty: NUM };
    case 'undef': if (v.reg) c.ins('!' + v.reg); return { reg: nanReg(c), ty: NUM };
    case 'date': return { reg: v.reg, ty: NUM };
    case 'lit': return toNumberVal(c, { reg: v.reg, ty: v.ty.base, present: v.present });
    default: throw unsupported('TONUMBER', 'ToNumber(' + v.ty.k + ')');
  }
}
export function globalParseCall(c, name, argNodes) {
  if (!argNodes.length) return { reg: nanReg(c), ty: NUM };
  const sv = c.toStr(genExpr(c, argNodes[0]));
  const r = c.fresh('r');
  if (name === 'parseFloat') {
    c.ins(r + ' = call @__ts_parse_float(' + sv.reg + ')');
    c.ins('!' + sv.reg);
    return { reg: r, ty: NUM };
  }
  let radixReg;
  if (argNodes.length > 1) {
    const rv = toNumberVal(c, genExpr(c, argNodes[1]));
    radixReg = toI64(c, rv);
  } else radixReg = c.constI64(0);
  c.ins(r + ' = call @__ts_parse_int(' + sv.reg + ', ' + radixReg + ')');
  c.ins('!' + sv.reg);
  c.ins('!' + radixReg);
  return { reg: r, ty: NUM };
}
// @__ts_date_compose over numeric args; missing trailing components take
// JS defaults (month 0, day 1, time 0). adj: 1 for ctor/UTC (0-99 -> 19xx),
// 0 for setters. Returns the f64 ms register.
export function dateCompose(c, argNodes, adj) {
  if (!argNodes.length) return nanReg(c);
  const defs = [null, 0, 1, 0, 0, 0, 0];
  const regs = [];
  for (let i = 0; i < 7; i++) {
    if (i < argNodes.length) {
      const nv = toNumberVal(c, genExpr(c, argNodes[i]));
      regs.push(toI64(c, nv));
    } else regs.push(c.constI64(defs[i]));
  }
  const r = c.fresh('r');
  c.ins(r + ' = call @__ts_date_compose(' + regs.join(', ') + ', ' + adj + ')');
  regs.forEach(x => c.ins('!' + x));
  return r;
}
// One broken-down field of a date (f64), NaN when the date is invalid.
// Borrows msReg (caller drops it).
export function dateField(c, msReg, off) {
  const buf = c.fresh('r'); c.ins(buf + ' = alloc 72');
  c.ins('call @__ts_date_break(' + msReg + ', ' + buf + ')');
  const valid = c.fresh('r'); c.ins(valid + ' = load ' + buf + '+0 as i64');
  const iv = c.fresh('r'); c.ins(iv + ' = load ' + buf + '+' + off + ' as i64');
  c.ins('!' + buf);
  const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + iv + ' as f64'); c.ins('!' + iv);
  const isn = c.fresh('r'); c.ins(isn + ' = eq ' + valid + ', 0'); c.ins('!' + valid);
  const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
  const Lok = c.newLabel('DFO'), Lnan = c.newLabel('DFN'), Lend = c.newLabel('DFE');
  c.fn.br(isn, Lnan, Lok);
  c.fn.block(Lok);
  c.ins('store ' + slot + '+0, ' + fv + ' as f64'); c.ins('!' + fv);
  c.fn.jmp(Lend);
  c.fn.block(Lnan);
  c.ins('!' + fv);
  const nv = nanReg(c); c.ins('store ' + slot + '+0, ' + nv + ' as f64'); c.ins('!' + nv);
  c.fn.jmp(Lend);
  c.fn.block(Lend);
  const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as f64');
  return out;
}
export function dateStaticCall(c, mn, e) {
  if (mn === 'now') {
    // host-supplied clock (012 ambient pattern): the host links
    // @__ts_date_now in ambient.sa; absent host definition = loud link error
    const r = c.fresh('r'); c.ins(r + ' = call @__ts_date_now()');
    return { reg: r, ty: NUM };
  }
  if (mn === 'parse') {
    if (!e.arguments.length) return { reg: nanReg(c), ty: NUM };
    const sv = c.toStr(genExpr(c, e.arguments[0]));
    const r = c.fresh('r'); c.ins(r + ' = call @__ts_date_parse(' + sv.reg + ')'); c.ins('!' + sv.reg);
    return { reg: r, ty: NUM };
  }
  if (mn === 'UTC') return { reg: dateCompose(c, e.arguments, 1), ty: NUM };
  throw unsupported('DATE_STATIC', 'Date.' + mn);
}
export const DATE_SETTER_FIELDS = {
  setFullYear: ['year', 'month0', 'mday'], setUTCFullYear: ['year', 'month0', 'mday'],
  setMonth: ['month0', 'mday'], setUTCMonth: ['month0', 'mday'],
  setDate: ['mday'], setUTCDate: ['mday'],
  setHours: ['hh', 'mm', 'ss', 'ms'], setUTCHours: ['hh', 'mm', 'ss', 'ms'],
  setMinutes: ['mm', 'ss', 'ms'], setUTCMinutes: ['mm', 'ss', 'ms'],
  setSeconds: ['ss', 'ms'], setUTCSeconds: ['ss', 'ms'],
  setMilliseconds: ['ms'], setUTCMilliseconds: ['ms'],
  setTime: null,
};
export function dateSetter(c, e) {
  const mn = memberName(e.callee);
  const obj = e.callee.object;
  let target = null;
  if (obj.type === 'Identifier' || obj.type === 'MemberExpression') {
    try { const t = resolveTarget(c, obj); if (t.ty.k === 'date') target = t; } catch (err) { target = null; }
  }
  let cur;
  if (target) cur = target.read();
  else {
    cur = genExpr(c, obj);
    if (cur.ty.k !== 'date') throw unsupported('DATE_METHOD', mn + ' on ' + cur.ty.k);
  }
  const finish = (retReg) => {
    if (target && target.baseReg) c.ins('!' + target.baseReg);
    return { reg: retReg, ty: NUM };
  };
  if (mn === 'setTime') {
    c.dropV(cur);
    const nv = e.arguments.length ? toNumberVal(c, genExpr(c, e.arguments[0])) : { reg: nanReg(c), ty: NUM };
    const ret = c.fresh('r'); c.ins(ret + ' = fmul ' + nv.reg + ', 1.0');
    if (target) target.write({ reg: nv.reg, ty: { k: 'date' } });
    else c.ins('!' + nv.reg);
    return finish(ret);
  }
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  const isn = c.fresh('r'); c.ins(isn + ' = call @__ts_is_nan(' + cur.reg + ')');
  const isnz = c.fresh('r'); c.ins(isnz + ' = ne ' + isn + ', 0'); c.ins('!' + isn);
  const Lnan = c.newLabel('DSN'), Lok = c.newLabel('DSO'), Lend = c.newLabel('DSE');
  c.fn.br(isnz, Lnan, Lok);
  c.fn.block(Lnan);
  c.ins('!' + cur.reg);
  if ((mn === 'setFullYear' || mn === 'setUTCFullYear') && e.arguments.length >= 1) {
    // V8/spec quirk: setFullYear on an invalid date revives it, taking the
    // unset fields from the epoch (month 0, day 1, time 00:00:00.000)
    const yv = toI64(c, toNumberVal(c, genExpr(c, e.arguments[0])));
    const mov = e.arguments.length > 1 ? toI64(c, toNumberVal(c, genExpr(c, e.arguments[1]))) : c.constI64(0);
    const dv = e.arguments.length > 2 ? toI64(c, toNumberVal(c, genExpr(c, e.arguments[2]))) : c.constI64(1);
    const z1 = c.constI64(0), z2 = c.constI64(0), z3 = c.constI64(0), z4 = c.constI64(0);
    const rms = c.fresh('r');
    c.ins(rms + ' = call @__ts_date_compose(' + yv + ', ' + mov + ', ' + dv + ', ' + z1 + ', ' + z2 + ', ' + z3 + ', ' + z4 + ', 0)');
    [yv, mov, dv, z1, z2, z3, z4].forEach(r => c.ins('!' + r));
    c.ins('store ' + resSlot + '+0, ' + rms + ' as f64'); c.ins('!' + rms);
    if (target) {
      const wb = c.fresh('r'); c.ins(wb + ' = load ' + resSlot + '+0 as f64');
      target.write({ reg: wb, ty: { k: 'date' } });
    }
  } else {
    const nv0 = nanReg(c); c.ins('store ' + resSlot + '+0, ' + nv0 + ' as f64'); c.ins('!' + nv0);
  }
  c.fn.jmp(Lend);
  c.fn.block(Lok);
  const buf = c.fresh('r'); c.ins(buf + ' = alloc 72');
  c.ins('call @__ts_date_break(' + cur.reg + ', ' + buf + ')');
  c.ins('!' + cur.reg);
  const F = {};
  [['year', 8], ['month0', 16], ['mday', 24], ['hh', 40], ['mm', 48], ['ss', 56], ['ms', 64]].forEach(([nm, off]) => {
    const r = c.fresh('r'); c.ins(r + ' = load ' + buf + '+' + off + ' as i64'); F[nm] = r;
  });
  c.ins('!' + buf);
  DATE_SETTER_FIELDS[mn].forEach((fname, i) => {
    if (i < e.arguments.length) {
      const av = toNumberVal(c, genExpr(c, e.arguments[i]));
      const iv = toI64(c, av);
      c.ins('!' + F[fname]);
      F[fname] = iv;
    }
  });
  const nms = c.fresh('r');
  c.ins(nms + ' = call @__ts_date_compose(' + F.year + ', ' + F.month0 + ', ' + F.mday + ', ' + F.hh + ', ' + F.mm + ', ' + F.ss + ', ' + F.ms + ', 0)');
  Object.values(F).forEach(r => c.ins('!' + r));
  c.ins('store ' + resSlot + '+0, ' + nms + ' as f64'); c.ins('!' + nms);
  if (target) {
    const wb = c.fresh('r'); c.ins(wb + ' = load ' + resSlot + '+0 as f64');
    target.write({ reg: wb, ty: { k: 'date' } });
  }
  c.fn.jmp(Lend);
  c.fn.block(Lend);
  const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as f64');
  return finish(out);
}
export function printConstE(c, err, text) {
  const slot = strConst(Buffer.from(text));
  c.ins('call @__ts_' + (err ? 'eprint' : 'print') + '_const(&' + slot + ', ' + Buffer.byteLength(text) + ')');
}
export function consoleCall(c, mn, e) {
  const err = mn === 'warn' || mn === 'error';
  const args = e.arguments;
  if (args.length && args[0].type === 'Literal' && typeof args[0].value === 'string') {
    consoleFormat(c, args[0].value, args.slice(1), err);
  } else {
    args.forEach((a, i) => {
      if (i > 0) printConstE(c, err, ' ');
      printValue(c, genExpr(c, a), err);
    });
  }
  printConstE(c, err, '\n');
  return { reg: null, ty: VOID };
}
// util.format subset: %s %d %i %f %% expanded when the format is a string
// literal; unsupported specifiers (%j %o %O %c) are a loud translate-time
// reject; leftover placeholders print literally; extra args are appended
// space-separated (Node behaviour).
export function consoleFormat(c, fmt, restArgs, err) {
  let ai = 0;
  let lit = '';
  const flushLit = () => { if (lit) { printConstE(c, err, lit); lit = ''; } };
  const printNumE = (reg) => c.ins('call @__ts_' + (err ? 'eprint' : 'print') + '_num(' + reg + ')');
  for (let i = 0; i < fmt.length; i++) {
    if (fmt[i] !== '%') { lit += fmt[i]; continue; }
    const spec = fmt[i + 1];
    if (spec === '%') { lit += '%'; i++; continue; }
    if (spec === 'j' || spec === 'o' || spec === 'O' || spec === 'c') throw unsupported('CONSOLE_FORMAT', '%' + spec + ' in console format');
    if (spec !== 's' && spec !== 'd' && spec !== 'i' && spec !== 'f') { lit += '%'; continue; }
    if (ai >= restArgs.length) { lit += '%' + spec; i++; continue; }
    flushLit();
    const argNode = restArgs[ai++];
    if (spec === 's') {
      const sv = c.toStr(genExpr(c, argNode));
      c.ins('call @__ts_' + (err ? 'eprint' : 'print') + '_str(' + sv.reg + ')');
      c.ins('!' + sv.reg);
    } else if (spec === 'd') {
      const nv = toNumberVal(c, genExpr(c, argNode));
      printNumE(nv.reg); c.ins('!' + nv.reg);
    } else if (spec === 'f') {
      const v = genExpr(c, argNode);
      if (v.ty.k === 'str') {
        const r = c.fresh('r'); c.ins(r + ' = call @__ts_parse_float(' + v.reg + ')'); c.ins('!' + v.reg);
        printNumE(r); c.ins('!' + r);
      } else {
        const nv = toNumberVal(c, v);
        printNumE(nv.reg); c.ins('!' + nv.reg);
      }
    } else { // %i: truncate toward zero; NaN prints as NaN
      const nv = toNumberVal(c, genExpr(c, argNode));
      const isn = c.fresh('r'); c.ins(isn + ' = call @__ts_is_nan(' + nv.reg + ')');
      const isnz = c.fresh('r'); c.ins(isnz + ' = ne ' + isn + ', 0'); c.ins('!' + isn);
      const Lok = c.newLabel('CIO'), Lnan = c.newLabel('CIN'), Lend = c.newLabel('CIE');
      c.fn.br(isnz, Lnan, Lok);
      c.fn.block(Lnan);
      c.ins('!' + nv.reg);
      printConstE(c, err, 'NaN');
      c.fn.jmp(Lend);
      c.fn.block(Lok);
      const iv = toI64(c, nv);
      const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + iv + ' as f64'); c.ins('!' + iv);
      printNumE(fv); c.ins('!' + fv);
      c.fn.jmp(Lend);
      c.fn.block(Lend);
    }
    i++;
  }
  flushLit();
  while (ai < restArgs.length) {
    printConstE(c, err, ' ');
    printValue(c, genExpr(c, restArgs[ai++]), err);
  }
}


export function strMethod(c, base, mn, e) {
  const args = e.arguments;
  const argStr = (i) => { const v = genExpr(c, args[i]); return c.toStr(v); };
  const argN = (i, dflt) => args.length > i ? genExpr(c, args[i]) : dflt;
  switch (mn) {
    case 'slice': {
      const a = args.length ? toI64(c, genExpr(c, args[0])) : c.constI64(0);
      const b = args.length > 1 ? toI64(c, genExpr(c, args[1])) : c.constI64(2147483647);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_slice_cp(' + base.reg + ', ' + a + ', ' + b + ')');
      c.ins('!' + a); c.ins('!' + b); c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'indexOf': {
      const sub = argStr(0);
      const from = args.length > 1 ? toI64(c, genExpr(c, args[1])) : c.constI64(0);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_indexof_cp(' + base.reg + ', ' + sub.reg + ', ' + from + ')');
      c.ins('!' + from); c.ins('!' + sub.reg); c.ins('!' + base.reg);
      const f = c.fresh('r');
      c.ins(f + ' = sitofp ' + r + ' as f64');
      c.ins('!' + r);
      return { reg: f, ty: NUM };
    }
    case 'includes': case 'startsWith': {
      const sub = argStr(0);
      const from = args.length > 1 ? toI64(c, genExpr(c, args[1])) : c.constI64(0);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_indexof_cp(' + base.reg + ', ' + sub.reg + ', ' + from + ')');
      c.ins('!' + sub.reg); c.ins('!' + base.reg);
      const cmp = c.fresh('r');
      if (mn === 'includes') { c.ins(cmp + ' = ne ' + r + ', -1'); c.ins('!' + r); c.ins('!' + from); }
      else { c.ins(cmp + ' = eq ' + r + ', ' + from); c.ins('!' + r); c.ins('!' + from); }
      const out = c.fresh('r');
      c.ins(out + ' = zext ' + cmp + ' as i64');
      c.ins('!' + cmp);
      return { reg: out, ty: BOOL };
    }
    case 'endsWith': {
      const sub = argStr(0);
      let breg = base.reg;
      if (args.length > 1) {
        const li = toI64(c, genExpr(c, args[1]));
        const z = c.constI64(0);
        const bsl = c.fresh('r');
        c.ins(bsl + ' = call @__ts_str_slice_cp(' + base.reg + ', ' + z + ', ' + li + ')');
        c.ins('!' + z); c.ins('!' + li); c.ins('!' + base.reg);
        breg = bsl;
      }
      const l1 = c.fresh('r'); c.ins(l1 + ' = load ' + breg + '+0 as u64');
      const l2 = c.fresh('r'); c.ins(l2 + ' = load ' + sub.reg + '+0 as u64');
      const pos = c.fresh('r'); c.ins(pos + ' = sub ' + l1 + ', ' + l2);
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const neg = c.fresh('r'); c.ins(neg + ' = slt ' + pos + ', 0');
      const Lf = c.newLabel('EWF'), Lt = c.newLabel('EWT'), Le = c.newLabel('EWE');
      c.fn.br(neg, Lf, Lt);
      c.fn.block(Lf);
      c.ins('!' + pos); c.ins('!' + l1); c.ins('!' + l2);
      c.ins('store ' + resSlot + '+0, 0 as i64');
      c.fn.jmp(Le);
      c.fn.block(Lt);
      const sl = c.fresh('r');
      c.ins(sl + ' = call @__ts_str_slice(' + breg + ', ' + pos + ', ' + l1 + ')');
      c.ins('!' + pos); c.ins('!' + l1); c.ins('!' + l2);
      const eq = c.fresh('r');
      c.ins(eq + ' = call @__ts_str_eq(' + sl + ', ' + sub.reg + ')');
      c.ins('!' + sl);
      c.ins('store ' + resSlot + '+0, ' + eq + ' as i64');
      c.ins('!' + eq);
      c.fn.jmp(Le);
      c.fn.block(Le);
      c.ins('!' + breg); c.ins('!' + sub.reg);
      const out = c.fresh('r');
      c.ins(out + ' = load ' + resSlot + '+0 as i64');
      return { reg: out, ty: BOOL };
    }
    case 'toUpperCase': {
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_upper_u(' + base.reg + ')');
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'toLowerCase': {
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_lower_u(' + base.reg + ')');
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'trim': case 'trimStart': case 'trimEnd': {
      // Unicode White_Space set, code-point aware; mode 0 both / 1 start / 2 end
      const mode = c.constI64(mn === 'trim' ? 0 : mn === 'trimStart' ? 1 : 2);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_trim_u(' + base.reg + ', ' + mode + ')');
      c.ins('!' + mode);
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'substring': {
      const a = argN(0, { reg: c.constF64(0), ty: NUM });
      const b = e.arguments[1] ? argN(1) : { reg: c.constF64(2147483647), ty: NUM };
      const ai = c.fresh('r'); c.ins(ai + ' = fptosi ' + a.reg + ' as i64'); c.ins('!' + a.reg); if (a.present) c.ins('!' + a.present);
      const bi = c.fresh('r'); c.ins(bi + ' = fptosi ' + b.reg + ' as i64'); c.ins('!' + b.reg); if (b.present) c.ins('!' + b.present);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_substring_cp(' + base.reg + ', ' + ai + ', ' + bi + ')');
      c.ins('!' + ai); c.ins('!' + bi);
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'charCodeAt': {
      const idx = argN(0, { reg: c.constF64(0), ty: NUM });
      const ii = c.fresh('r'); c.ins(ii + ' = fptosi ' + idx.reg + ' as i64'); c.ins('!' + idx.reg); if (idx.present) c.ins('!' + idx.present);
      const cr = c.fresh('r');
      c.ins(cr + ' = call @__ts_str_cp_code(' + base.reg + ', ' + ii + ')');
      c.ins('!' + ii);
      c.ins('!' + base.reg);
      // code-point value at code-point index (== JS for BMP; astral chars
      // return the full code point where JS returns a surrogate half, 6-5 family);
      // out of range: JS gives NaN, cp_code gives -1 -> mapped to NaN here
      const neg = c.fresh('r'); c.ins(neg + ' = slt ' + cr + ', 0');
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      const Lok = c.newLabel('CCOK'), Lnan = c.newLabel('CCNAN'), Lm = c.newLabel('CCM');
      c.fn.br(neg, Lnan, Lok);
      c.fn.block(Lok);
      const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + cr + ' as f64');
      c.ins('store ' + slot + '+0, ' + fv + ' as f64');
      c.ins('!' + fv); c.ins('!' + cr);
      c.fn.jmp(Lm);
      c.fn.block(Lnan);
      const nan = c.fresh('r'); c.ins(nan + ' = bitcast ' + UNDEF_NUM_BITS + ' as f64');
      c.ins('store ' + slot + '+0, ' + nan + ' as f64');
      c.ins('!' + nan); c.ins('!' + cr);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as f64');
      return { reg: out, ty: NUM };
    }
    case 'codePointAt': {
      const idx = argN(0, { reg: c.constF64(0), ty: NUM });
      const ii = c.fresh('r'); c.ins(ii + ' = fptosi ' + idx.reg + ' as i64'); c.ins('!' + idx.reg); if (idx.present) c.ins('!' + idx.present);
      const cr = c.fresh('r');
      c.ins(cr + ' = call @__ts_str_cp_code(' + base.reg + ', ' + ii + ')');
      c.ins('!' + ii);
      c.ins('!' + base.reg);
      // out of range: JS gives undefined; cp_code gives -1 -> mapped to NaN
      // (the undefined number bit pattern) and registered as a divergence
      const neg = c.fresh('r'); c.ins(neg + ' = slt ' + cr + ', 0');
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      const Lok = c.newLabel('CPOK'), Lnan = c.newLabel('CPNAN'), Lm = c.newLabel('CPM');
      c.fn.br(neg, Lnan, Lok);
      c.fn.block(Lok);
      const fv = c.fresh('r'); c.ins(fv + ' = sitofp ' + cr + ' as f64');
      c.ins('store ' + slot + '+0, ' + fv + ' as f64');
      c.ins('!' + fv); c.ins('!' + cr);
      c.fn.jmp(Lm);
      c.fn.block(Lnan);
      const nan = c.fresh('r'); c.ins(nan + ' = bitcast ' + UNDEF_NUM_BITS + ' as f64');
      c.ins('store ' + slot + '+0, ' + nan + ' as f64');
      c.ins('!' + nan); c.ins('!' + cr);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as f64');
      return { reg: out, ty: NUM };
    }
    case 'lastIndexOf': {
      const sub = argN(0);
      const from = args.length > 1 ? toI64(c, genExpr(c, args[1])) : c.constI64(2147483647);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_lastindexof_cp(' + base.reg + ', ' + sub.reg + ', ' + from + ')');
      c.dropV(sub);
      c.ins('!' + from);
      const out = c.fresh('r');
      c.ins(out + ' = sitofp ' + r + ' as f64');
      c.ins('!' + r);
      c.ins('!' + base.reg);
      return { reg: out, ty: NUM };
    }
    case 'at': {
      const idx = argN(0, { reg: c.constF64(0), ty: NUM });
      const ii = c.fresh('r'); c.ins(ii + ' = fptosi ' + idx.reg + ' as i64'); c.ins('!' + idx.reg); if (idx.present) c.ins('!' + idx.present);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_at_cp(' + base.reg + ', ' + ii + ')');
      c.ins('!' + ii);
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'repeat': {
      const n = argN(0, { reg: c.constF64(0), ty: NUM });
      const ni = c.fresh('r'); c.ins(ni + ' = fptosi ' + n.reg + ' as i64'); c.ins('!' + n.reg); if (n.present) c.ins('!' + n.present);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_repeat(' + base.reg + ', ' + ni + ')');
      c.ins('!' + ni);
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'padStart': case 'padEnd': {
      const target = argN(0, { reg: c.constF64(0), ty: NUM });
      const pad = e.arguments[1] ? argN(1) : c.litStr(' ');
      const tlen = c.fresh('r'); c.ins(tlen + ' = fptosi ' + target.reg + ' as i64'); c.ins('!' + target.reg); if (target.present) c.ins('!' + target.present);
      const slen = c.fresh('r'); c.ins(slen + ' = call @__ts_str_cplen(' + base.reg + ')');
      const slenI = c.fresh('r'); c.ins(slenI + ' = sext ' + slen + ' as i64'); c.ins('!' + slen);
      const need = c.fresh('r'); c.ins(need + ' = sub ' + tlen + ', ' + slenI); c.ins('!' + tlen); c.ins('!' + slenI);
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      const has = c.fresh('r'); c.ins(has + ' = sgt ' + need + ', 0');
      const Lpad = c.newLabel('PDP'), Lnop = c.newLabel('PDN'), Lm = c.newLabel('PDM');
      c.fn.br(has, Lpad, Lnop);
      c.fn.block(Lnop);
      c.ins('!' + need);
      c.ins('store ' + slot + '+0, ' + base.reg + ' as ptr');
      c.fn.jmp(Lm);
      c.fn.block(Lpad);
      const plen = c.fresh('r'); c.ins(plen + ' = call @__ts_str_cplen(' + pad.reg + ')');
      const plenI = c.fresh('r'); c.ins(plenI + ' = sext ' + plen + ' as i64'); c.ins('!' + plen);
      const reps = c.fresh('r'); c.ins(reps + ' = sdiv ' + need + ', ' + plenI);
      const reps1 = c.fresh('r'); c.ins(reps1 + ' = add ' + reps + ', 1'); c.ins('!' + reps); c.ins('!' + plenI);
      const rep = c.fresh('r');
      c.ins(rep + ' = call @__ts_str_repeat(' + pad.reg + ', ' + reps1 + ')');
      c.ins('!' + reps1);
      const z = c.fresh('r'); c.ins(z + ' = 0');
      const fill = c.fresh('r');
      c.ins(fill + ' = call @__ts_str_slice_cp(' + rep + ', ' + z + ', ' + need + ')');
      c.ins('!' + rep); c.ins('!' + z); c.ins('!' + need);
      const cat = c.fresh('r');
      if (mn === 'padStart') c.ins(cat + ' = call @__ts_str_concat(' + fill + ', ' + base.reg + ')');
      else c.ins(cat + ' = call @__ts_str_concat(' + base.reg + ', ' + fill + ')');
      c.ins('!' + fill);
      c.ins('store ' + slot + '+0, ' + cat + ' as ptr');
      c.ins('!' + cat);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as ptr');
      c.ins('!' + base.reg);
      c.dropV(pad);
      return { reg: out, ty: STR };
    }
    case 'replace': {
      // first occurrence, plain strings (no $ pattern substitution)
      const search = argN(0);
      const repl = argN(1);
      const idx = c.fresh('r');
      c.ins(idx + ' = call @__ts_str_indexof(' + base.reg + ', ' + search.reg + ')');
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      const found = c.fresh('r'); c.ins(found + ' = sge ' + idx + ', 0');
      const Lf = c.newLabel('RPF'), Ln = c.newLabel('RPN'), Lm = c.newLabel('RPM');
      c.fn.br(found, Lf, Ln);
      c.fn.block(Ln);
      c.ins('!' + idx);
      c.ins('store ' + slot + '+0, ' + base.reg + ' as ptr');
      c.fn.jmp(Lm);
      c.fn.block(Lf);
      const slen = c.fresh('r'); c.ins(slen + ' = load ' + search.reg + '+0 as u64');
      const slenI = c.fresh('r'); c.ins(slenI + ' = sext ' + slen + ' as i64'); c.ins('!' + slen);
      const z = c.fresh('r'); c.ins(z + ' = 0');
      const pre = c.fresh('r');
      c.ins(pre + ' = call @__ts_str_slice(' + base.reg + ', ' + z + ', ' + idx + ')');
      c.ins('!' + z);
      const from = c.fresh('r'); c.ins(from + ' = add ' + idx + ', ' + slenI);
      c.ins('!' + idx); c.ins('!' + slenI);
      const blen = c.fresh('r'); c.ins(blen + ' = load ' + base.reg + '+0 as u64');
      const blenI = c.fresh('r'); c.ins(blenI + ' = sext ' + blen + ' as i64'); c.ins('!' + blen);
      const suf = c.fresh('r');
      c.ins(suf + ' = call @__ts_str_slice(' + base.reg + ', ' + from + ', ' + blenI + ')');
      c.ins('!' + from); c.ins('!' + blenI);
      const c1 = c.fresh('r');
      c.ins(c1 + ' = call @__ts_str_concat(' + pre + ', ' + repl.reg + ')');
      c.ins('!' + pre);
      const c2 = c.fresh('r');
      c.ins(c2 + ' = call @__ts_str_concat(' + c1 + ', ' + suf + ')');
      c.ins('!' + c1); c.ins('!' + suf);
      c.ins('store ' + slot + '+0, ' + c2 + ' as ptr');
      c.ins('!' + c2);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as ptr');
      c.ins('!' + base.reg);
      c.dropV(search);
      c.dropV(repl);
      return { reg: out, ty: STR };
    }
    case 'replaceAll': {
      // plain-string search only; a RegExp literal argument is rejected by
      // the static pre-scan (UNSUPPORTED_REGEXP); no $ pattern substitution
      const search = argN(0);
      const repl = argN(1);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_replaceall(' + base.reg + ', ' + search.reg + ', ' + repl.reg + ')');
      c.ins('!' + base.reg);
      c.dropV(search);
      c.dropV(repl);
      return { reg: r, ty: STR };
    }
    case 'match': case 'matchAll': case 'search': {
      throw unsupported('REGEXP', 'String.' + mn + ' (regex family: no regexp engine yet)');
    }
    case 'localeCompare': {
      throw unsupported('INTL', 'String.localeCompare (Intl family)');
    }
    case 'split': {
      const sep = argN(0, c.litStr(''));
      const lim = args.length > 1 ? toI64(c, genExpr(c, args[1])) : null;
      const arrTy = arrT(STR);
      const arr = buildArray(c, [], STR);
      const arrSlot = c.fresh('s'); c.ins(arrSlot + ' = stack_alloc 8');
      c.ins('store ' + arrSlot + '+0, ' + arr + ' as ptr'); c.ins('!' + arr);
      const cntSlot = c.fresh('s'); c.ins(cntSlot + ' = stack_alloc 8');
      c.ins('store ' + cntSlot + '+0, 0 as i64');
      const cntInc = () => { if (!lim) return; const cc = c.fresh('r'); c.ins(cc + ' = load ' + cntSlot + '+0 as i64'); const cn = c.fresh('r'); c.ins(cn + ' = add ' + cc + ', 1'); c.ins('!' + cc); c.ins('store ' + cntSlot + '+0, ' + cn + ' as i64'); c.ins('!' + cn); };
      const sepLen = c.fresh('r'); c.ins(sepLen + ' = load ' + sep.reg + '+0 as u64');
      const isEmpty = c.fresh('r'); c.ins(isEmpty + ' = eq ' + sepLen + ', 0'); c.ins('!' + sepLen);
      const Lchars = c.newLabel('SPC'), Lseps = c.newLabel('SPS'), Lm = c.newLabel('SPM');
      c.fn.br(isEmpty, Lchars, Lseps);
      c.fn.block(Lchars);
      {
        const clen = c.fresh('r'); c.ins(clen + ' = call @__ts_str_cplen(' + base.reg + ')');
        const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
        c.ins('store ' + iSlot + '+0, 0 as i64');
        const Lc = c.newLabel('SPCC'), Lb = c.newLabel('SPCB'), Le = c.newLabel('SPCE');
        const Lx0 = c.newLabel('SPCX');
        c.fn.jmp(Lc);
        c.fn.block(Lc);
        const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as i64');
        const iu = c.fresh('r'); c.ins(iu + ' = zext ' + i + ' as u64');
        const more = c.fresh('r'); c.ins(more + ' = ult ' + iu + ', ' + clen); c.ins('!' + iu);
        if (lim) {
          const cnt = c.fresh('r'); c.ins(cnt + ' = load ' + cntSlot + '+0 as i64');
          const ge = c.fresh('r'); c.ins(ge + ' = sge ' + cnt + ', ' + lim); c.ins('!' + cnt);
          const Llim = c.newLabel('SPCL'), Lgo = c.newLabel('SPCG');
          c.fn.br(ge, Llim, Lgo);
          c.fn.block(Llim);
          c.ins('!' + more);
          c.fn.jmp(Le);
          c.fn.block(Lgo);
        }
        c.fn.br(more, Lb, Lx0);
        c.fn.block(Lx0);
        c.fn.jmp(Le);
        c.fn.block(Lb);
        const a1 = c.fresh('r'); c.ins(a1 + ' = add ' + i + ', 1');
        const ch = c.fresh('r');
        c.ins(ch + ' = call @__ts_str_slice_cp(' + base.reg + ', ' + i + ', ' + a1 + ')');
        c.ins('!' + a1);
        arrPushVal(c, arrSlot, { reg: ch, ty: STR }, arrTy);
        cntInc();
        const nx = c.fresh('r'); c.ins(nx + ' = add ' + i + ', 1');
        c.ins('store ' + iSlot + '+0, ' + nx + ' as i64'); c.ins('!' + nx); c.ins('!' + i);
        c.fn.jmp(Lc);
        c.fn.block(Le);
        c.ins('!' + i);
        c.ins('!' + clen);
      }
      c.fn.jmp(Lm);
      c.fn.block(Lseps);
      {
        const posSlot = c.fresh('s'); c.ins(posSlot + ' = stack_alloc 8');
        c.ins('store ' + posSlot + '+0, 0 as i64');
        const Lc = c.newLabel('SPSC'), Lb = c.newLabel('SPSB'), Le = c.newLabel('SPSE');
        c.fn.jmp(Lc);
        c.fn.block(Lc);
        const pos = c.fresh('r'); c.ins(pos + ' = load ' + posSlot + '+0 as i64');
        if (lim) {
          const cnt = c.fresh('r'); c.ins(cnt + ' = load ' + cntSlot + '+0 as i64');
          const ge = c.fresh('r'); c.ins(ge + ' = sge ' + cnt + ', ' + lim); c.ins('!' + cnt);
          const Llim = c.newLabel('SPSL'), Lgo = c.newLabel('SPSG');
          c.fn.br(ge, Llim, Lgo);
          c.fn.block(Llim);
          c.ins('!' + pos);
          c.fn.jmp(Lm);
          c.fn.block(Lgo);
        }
        const idx = c.fresh('r');
        c.ins(idx + ' = call @__ts_str_indexof_from(' + base.reg + ', ' + sep.reg + ', ' + pos + ')');
        const found = c.fresh('r'); c.ins(found + ' = sge ' + idx + ', 0');
        c.fn.br(found, Lb, Le);
        c.fn.block(Lb);
        const part = c.fresh('r');
        c.ins(part + ' = call @__ts_str_slice(' + base.reg + ', ' + pos + ', ' + idx + ')');
        arrPushVal(c, arrSlot, { reg: part, ty: STR }, arrTy);
        cntInc();
        const sl = c.fresh('r'); c.ins(sl + ' = load ' + sep.reg + '+0 as u64');
        const slI = c.fresh('r'); c.ins(slI + ' = sext ' + sl + ' as i64'); c.ins('!' + sl);
        const np = c.fresh('r'); c.ins(np + ' = add ' + idx + ', ' + slI);
        c.ins('!' + idx); c.ins('!' + slI);
        c.ins('store ' + posSlot + '+0, ' + np + ' as i64'); c.ins('!' + np); c.ins('!' + pos);
        c.fn.jmp(Lc);
        c.fn.block(Le);
        const blen = c.fresh('r'); c.ins(blen + ' = load ' + base.reg + '+0 as u64');
        const blenI = c.fresh('r'); c.ins(blenI + ' = sext ' + blen + ' as i64'); c.ins('!' + blen);
        const tail = c.fresh('r');
        c.ins(tail + ' = call @__ts_str_slice(' + base.reg + ', ' + pos + ', ' + blenI + ')');
        c.ins('!' + pos); c.ins('!' + blenI); c.ins('!' + idx);
        arrPushVal(c, arrSlot, { reg: tail, ty: STR }, arrTy);
      }
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const out = c.fresh('r'); c.ins(out + ' = load ' + arrSlot + '+0 as ptr');
      if (lim) c.ins('!' + lim);
      c.dropV(sep);
      c.ins('!' + base.reg);
      return { reg: out, ty: arrTy };
    }
    case 'charAt': {
      const i = toI64(c, genExpr(c, args[0]));
      const j = c.fresh('r'); c.ins(j + ' = add ' + i + ', 1');
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_slice_cp(' + base.reg + ', ' + i + ', ' + j + ')');
      c.ins('!' + i); c.ins('!' + j); c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'toString': case 'valueOf': return base;
    case 'concat': {
      let acc = base;
      for (const a of args) {
        const sv = argStr(args.indexOf(a));
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_str_concat(' + acc.reg + ', ' + sv.reg + ')');
        c.ins('!' + acc.reg); c.ins('!' + sv.reg);
        acc = { reg: r, ty: STR };
      }
      return acc;
    }
    default: throw unsupported('STR_METHOD_' + mn, 'string method ' + mn);
  }
}
export function numMethod(c, base, mn, e) {
  switch (mn) {
    case 'toFixed': {
      const dv = e.arguments.length ? genExpr(c, e.arguments[0]) : { reg: c.constF64(0), ty: NUM };
      const di = c.fresh('r');
      c.ins(di + ' = fptosi ' + dv.reg + ' as u32');
      c.ins('!' + dv.reg);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_to_fixed(' + base.reg + ', ' + di + ')');
      c.ins('!' + di); c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    case 'toString': {
      if (e.arguments.length) {
        const rv = genExpr(c, e.arguments[0]);
        const ri = toI64(c, rv);
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_num_radix_str(' + base.reg + ', ' + ri + ')');
        c.ins('!' + ri); c.ins('!' + base.reg);
        return { reg: r, ty: STR };
      }
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_num_str(' + base.reg + ')');
      c.ins('!' + base.reg);
      return { reg: r, ty: STR };
    }
    default: throw unsupported('NUM_METHOD_' + mn, 'number method ' + mn);
  }
}
// ---- Array std surface (line A, 2026-11-29): shared emission helpers ----
// Array layout: +0 len u64, +8 cap u64, elements 8-byte slots from +16.
export function arrLenReg(c, baseReg) {
  const l = c.fresh('r'); c.ins(l + ' = load ' + baseReg + '+0 as u64'); return l;
}
export function numToI64(c, v) {
  const t = c.fresh('r'); c.ins(t + ' = fptosi ' + v.reg + ' as i64'); c.ins('!' + v.reg);
  if (v.present) c.ins('!' + v.present); return t;
}
export function sliceBoundI64(c, xI64, lenU64) {
  const lens = c.fresh('r'); c.ins(lens + ' = sext ' + lenU64 + ' as i64'); c.ins('!' + lenU64);
  const r = c.fresh('r'); c.ins(r + ' = call @__ts_slice_bound(' + xI64 + ', ' + lens + ', 0)');
  c.ins('!' + xI64); c.ins('!' + lens); return r;
}
export function allocArrDyn(c, lenU64, capU64) {
  const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + capU64 + ', 8');
  const total = c.fresh('r'); c.ins(total + ' = add ' + bytes + ', 16'); c.ins('!' + bytes);
  const buf = c.fresh('r'); c.ins(buf + ' = alloc ' + total); c.ins('!' + total);
  c.ins('store ' + buf + '+0, ' + lenU64 + ' as u64');
  c.ins('store ' + buf + '+8, ' + capU64 + ' as u64');
  c.ins('!' + lenU64); c.ins('!' + capU64); return buf;
}
export function elemPtrReg(c, baseReg, iReg) {
  const eo = c.fresh('r'); c.ins(eo + ' = mul ' + iReg + ', 8'); c.ins('!' + iReg);
  const o2 = c.fresh('r'); c.ins(o2 + ' = add ' + eo + ', 16'); c.ins('!' + eo);
  const p = c.fresh('r'); c.ins(p + ' = ptr_add ' + baseReg + ', ' + o2); c.ins('!' + o2); return p;
}
export function readElemAt(c, baseReg, bt, iReg) {
  const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + iReg + ' as f64'); c.ins('!' + iReg);
  return arrIndexRead(c, { reg: baseReg, ty: bt }, bt, { reg: iF, ty: NUM });
}
export function writeElemAt(c, baseReg, bt, iReg, val) {
  const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + iReg + ' as f64'); c.ins('!' + iReg);
  arrIndexWrite(c, { reg: baseReg, ty: bt }, bt, { reg: iF, ty: NUM }, val);
}
export function sameTy(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
export function tyToTypeNode(ty) {
  switch (ty.k) {
    case 'num': return { type: 'TSNumberKeyword' };
    case 'str': return { type: 'TSStringKeyword' };
    case 'bool': return { type: 'TSBooleanKeyword' };
    case 'arr': { const el = tyToTypeNode(ty.elem); return el ? { type: 'TSArrayType', elementType: el } : null; }
    default: return null;
  }
}
export function annotateCbParams(node, params) {
  if (!node || (node.type !== 'ArrowFunctionExpression' && node.type !== 'FunctionExpression')) return;
  (node.params || []).forEach((p, i) => {
    const sp = params[i];
    if (!sp || p.type !== 'Identifier' || p.typeAnnotation) return;
    const tn = tyToTypeNode(sp.ty);
    if (tn) p.typeAnnotation = { type: 'TSTypeAnnotation', typeAnnotation: tn };
  });
}
export function getArrCallback(c, e, idx, params, retTy, code) {
  const node = e.arguments[idx];
  if (!node) throw unsupported(code || 'ARRAY_CALLBACK', 'missing callback argument');
  // Contextual typing: fnTypeOfNode's return inference probes the body with
  // the arrow's OWN parameter types; unannotated parameters probe as ANY, so
  // `s + x` over two strings infers NUM and the closure job then coerces a
  // string return through f64 (LLVM PtrToInt failure). Attach the contextual
  // parameter types as synthetic annotations first (what TS itself does).
  annotateCbParams(node, params);
  const hint = fnT(params, retTy);
  const cb = (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression')
    ? genFnValueInternal(c, node, hint, null) : genExpr(c, node);
  if (cb.ty.k !== 'fn') throw unsupported(code || 'ARRAY_CALLBACK', 'callback is not a function');
  return cb;
}
export function callArrCallback(c, cb, baseSlot, bt, elem, iReg) {
  const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + iReg + ' as f64'); c.ins('!' + iReg);
  const b = c.fresh('r'); c.ins(b + ' = load ' + baseSlot + '+0 as ptr');
  return callClosureValues(c, cb, '0', [elem, { reg: iF, ty: NUM }, { reg: b, ty: bt }]);
}
export function arrBaseSlot(c, base) {
  const s = c.fresh('s'); c.ins(s + ' = stack_alloc 8');
  c.ins('store ' + s + '+0, ' + base.reg + ' as ptr'); c.ins('!' + base.reg);
  return s;
}
export function arrShallowCopy(c, val) {
  const out = allocArrDyn(c, arrLenReg(c, val.reg), arrLenReg(c, val.reg));
  const len = arrLenReg(c, val.reg);
  const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + len + ', 8'); c.ins('!' + len);
  const src = c.fresh('r'); c.ins(src + ' = ptr_add ' + val.reg + ', 16');
  const dst = c.fresh('r'); c.ins(dst + ' = ptr_add ' + out + ', 16');
  c.ins('call @__ts_memcpy(' + dst + ', ' + src + ', ' + bytes + ')');
  c.ins('!' + dst); c.ins('!' + src); c.ins('!' + bytes);
  return { reg: out, ty: val.ty };
}
export function arrSortDefaultInPlace(c, base) {
  const bt = base.ty;
  const elemTy = bt.k === 'arr' ? bt.elem : ANY;
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 1 as u64');
  const keySlot = c.fresh('s'); c.ins(keySlot + ' = stack_alloc 8');
  const jSlot = c.fresh('s'); c.ins(jSlot + ' = stack_alloc 8');
  const Lo = c.newLabel('SDOC'), Lob = c.newLabel('SDOB'), Loe = c.newLabel('SDOE');
  c.fn.jmp(Lo);
  c.fn.block(Lo);
  const len = c.fresh('r'); c.ins(len + ' = load ' + base.reg + '+0 as u64');
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
  c.ins('!' + len);
  c.fn.br(more, Lob, Loe);
  c.fn.block(Lob);
  const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i + ' as f64');
  const key = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: iF, ty: NUM });
  c.ins('store ' + keySlot + '+0, ' + key.reg + ' as ' + saTy(elemTy));
  c.ins('!' + key.reg);
  if (key.present) c.ins('!' + key.present);
  const jm = c.fresh('r'); c.ins(jm + ' = sub ' + i + ', 1');
  c.ins('store ' + jSlot + '+0, ' + jm + ' as i64');
  c.ins('!' + jm);
  c.ins('!' + i);
  const Li = c.newLabel('SDIC'), Lib = c.newLabel('SDIB'), Lie = c.newLabel('SDIE'), Lie0 = c.newLabel('SDIE0');
  c.fn.jmp(Li);
  c.fn.block(Li);
  const j = c.fresh('r'); c.ins(j + ' = load ' + jSlot + '+0 as i64');
  const jge = c.fresh('r'); c.ins(jge + ' = sge ' + j + ', 0');
  c.fn.br(jge, Lib, Lie0);
  c.fn.block(Lie0);
  c.ins('!' + j);
  c.fn.jmp(Lie);
  c.fn.block(Lib);
  const jF = c.fresh('r'); c.ins(jF + ' = sitofp ' + j + ' as f64');
  const ej = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: jF, ty: NUM });
  const kv = c.fresh('r'); c.ins(kv + ' = load ' + keySlot + '+0 as ' + saTy(elemTy));
  const es = c.toStr(ej);
  const ks = c.toStr({ reg: kv, ty: elemTy });
  const rr = c.fresh('r'); c.ins(rr + ' = call @__ts_str_cmp(' + es.reg + ', ' + ks.reg + ')');
  c.ins('!' + es.reg); c.ins('!' + ks.reg);
  const gt = c.fresh('r'); c.ins(gt + ' = sgt ' + rr + ', 0'); c.ins('!' + rr);
  const Lsh = c.newLabel('SDSH'), Lbrk = c.newLabel('SDBR');
  c.fn.br(gt, Lsh, Lbrk);
  c.fn.block(Lsh);
  c.ins('!' + j);
  const jv = c.fresh('r'); c.ins(jv + ' = load ' + jSlot + '+0 as i64');
  const jF2 = c.fresh('r'); c.ins(jF2 + ' = sitofp ' + jv + ' as f64');
  const ejv = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: jF2, ty: NUM });
  const jp1 = c.fresh('r'); c.ins(jp1 + ' = add ' + jv + ', 1');
  c.ins('!' + jv);
  const jp1F = c.fresh('r'); c.ins(jp1F + ' = sitofp ' + jp1 + ' as f64');
  c.ins('!' + jp1);
  arrIndexWrite(c, { reg: base.reg, ty: bt }, bt, { reg: jp1F, ty: NUM }, ejv);
  const jv2 = c.fresh('r'); c.ins(jv2 + ' = load ' + jSlot + '+0 as i64');
  const jd = c.fresh('r'); c.ins(jd + ' = sub ' + jv2 + ', 1');
  c.ins('!' + jv2);
  c.ins('store ' + jSlot + '+0, ' + jd + ' as i64');
  c.ins('!' + jd);
  c.fn.jmp(Li);
  c.fn.block(Lbrk);
  c.ins('!' + j);
  c.fn.jmp(Lie);
  c.fn.block(Lie);
  const jv3 = c.fresh('r'); c.ins(jv3 + ' = load ' + jSlot + '+0 as i64');
  const jp = c.fresh('r'); c.ins(jp + ' = add ' + jv3 + ', 1');
  c.ins('!' + jv3);
  const jpF = c.fresh('r'); c.ins(jpF + ' = sitofp ' + jp + ' as f64');
  c.ins('!' + jp);
  const kv2 = c.fresh('r'); c.ins(kv2 + ' = load ' + keySlot + '+0 as ' + saTy(elemTy));
  arrIndexWrite(c, { reg: base.reg, ty: bt }, bt, { reg: jpF, ty: NUM }, { reg: kv2, ty: elemTy });
  const ic = c.fresh('r'); c.ins(ic + ' = load ' + iSlot + '+0 as u64');
  const inx = c.fresh('r'); c.ins(inx + ' = add ' + ic + ', 1');
  c.ins('!' + ic);
  c.ins('store ' + iSlot + '+0, ' + inx + ' as u64');
  c.ins('!' + inx);
  c.fn.jmp(Lo);
  c.fn.block(Loe);
  c.ins('!' + i);
}
export function flatPass(c, val) {
  const et = val.ty.elem;
  if (!et || et.k !== 'arr') return arrShallowCopy(c, val);
  const innerTy = et.elem;
  const resTy = arrT(innerTy);
  const arr0 = buildArray(c, [], innerTy);
  const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
  c.ins('store ' + resSlot + '+0, ' + arr0 + ' as ptr'); c.ins('!' + arr0);
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 0 as u64');
  const Lc = c.newLabel('FPC'), Lb = c.newLabel('FPB'), Le = c.newLabel('FPE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const len = arrLenReg(c, val.reg);
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
  c.ins('!' + len);
  c.fn.br(more, Lb, Le);
  c.fn.block(Lb);
  const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
  const inner = readElemAt(c, val.reg, val.ty, i1);
  const jSlot = c.fresh('s'); c.ins(jSlot + ' = stack_alloc 8');
  c.ins('store ' + jSlot + '+0, 0 as u64');
  const Jc = c.newLabel('FPJC'), Jb = c.newLabel('FPJB'), Je = c.newLabel('FPJE');
  c.fn.jmp(Jc);
  c.fn.block(Jc);
  const ilen = arrLenReg(c, inner.reg);
  const j = c.fresh('r'); c.ins(j + ' = load ' + jSlot + '+0 as u64');
  const jmore = c.fresh('r'); c.ins(jmore + ' = ult ' + j + ', ' + ilen);
  c.ins('!' + ilen);
  c.fn.br(jmore, Jb, Je);
  c.fn.block(Jb);
  const j1 = c.fresh('r'); c.ins(j1 + ' = load ' + jSlot + '+0 as u64');
  const ie = readElemAt(c, inner.reg, et, j1);
  arrPushVal(c, resSlot, ie, resTy);
  const jcur = c.fresh('r'); c.ins(jcur + ' = load ' + jSlot + '+0 as u64');
  const jnx = c.fresh('r'); c.ins(jnx + ' = add ' + jcur + ', 1'); c.ins('!' + jcur);
  c.ins('store ' + jSlot + '+0, ' + jnx + ' as u64'); c.ins('!' + jnx);
  c.ins('!' + j);
  c.fn.jmp(Jc);
  c.fn.block(Je);
  c.ins('!' + j);
  c.ins('!' + inner.reg);
  if (inner.present) c.ins('!' + inner.present);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
  const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
  c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
  c.ins('!' + i);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
  const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
  return { reg: out, ty: resTy };
}
export function arrUnshift(c, e, arrTy) {
  const elemTy = arrTy.elem;
  const t = resolveTarget(c, e.callee.object);
  const curSlot = c.fresh('s'); c.ins(curSlot + ' = stack_alloc 8');
  const v0 = t.read();
  c.ins('store ' + curSlot + '+0, ' + v0.reg + ' as ptr');
  c.ins('!' + v0.reg);
  const items = e.arguments.map(a => genExpr(c, a));
  const n = items.length;
  if (n > 0) {
    // ensure capacity for len + n (grow loop, write-back via target)
    const Lc = c.newLabel('UNC'), Lg = c.newLabel('UNG'), Le = c.newLabel('UNE');
    c.fn.jmp(Lc);
    c.fn.block(Lc);
    const cur0 = c.fresh('r'); c.ins(cur0 + ' = load ' + curSlot + '+0 as ptr');
    const len0 = c.fresh('r'); c.ins(len0 + ' = load ' + cur0 + '+0 as u64');
    const cap0 = c.fresh('r'); c.ins(cap0 + ' = load ' + cur0 + '+8 as u64');
    const need = c.fresh('r'); c.ins(need + ' = add ' + len0 + ', ' + n); c.ins('!' + len0);
    const full = c.fresh('r'); c.ins(full + ' = ult ' + cap0 + ', ' + need);
    c.ins('!' + cap0); c.ins('!' + need);
    c.fn.br(full, Lg, Le);
    c.fn.block(Lg);
    const grown = c.fresh('r');
    c.ins(grown + ' = call @__ts_arr_grow(' + cur0 + ')');
    c.ins('!' + cur0);
    t.write({ reg: grown, ty: arrTy });
    const cur1 = t.read();
    c.ins('store ' + curSlot + '+0, ' + cur1.reg + ' as ptr');
    c.ins('!' + cur1.reg);
    c.fn.jmp(Lc);
    c.fn.block(Le);
    c.ins('!' + cur0);
    // shift existing elements right by n (descending, element-wise)
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    const len = c.fresh('r'); c.ins(len + ' = load ' + cur + '+0 as u64');
    const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
    const im0 = c.fresh('r'); c.ins(im0 + ' = sub ' + len + ', 1'); c.ins('!' + len);
    c.ins('store ' + iSlot + '+0, ' + im0 + ' as i64'); c.ins('!' + im0);
    const Sc = c.newLabel('USC'), Sb = c.newLabel('USB'), Se = c.newLabel('USE');
    c.fn.jmp(Sc);
    c.fn.block(Sc);
    const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as i64');
    const ge = c.fresh('r'); c.ins(ge + ' = sge ' + i + ', 0');
    c.fn.br(ge, Sb, Se);
    c.fn.block(Sb);
    const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as i64');
    const ev = readElemAt(c, cur, arrTy, i1);
    const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as i64');
    const di = c.fresh('r'); c.ins(di + ' = add ' + i2 + ', ' + n); c.ins('!' + i2);
    writeElemAt(c, cur, arrTy, di, ev);
    const i3 = c.fresh('r'); c.ins(i3 + ' = load ' + iSlot + '+0 as i64');
    const dec = c.fresh('r'); c.ins(dec + ' = sub ' + i3 + ', 1'); c.ins('!' + i3);
    c.ins('store ' + iSlot + '+0, ' + dec + ' as i64'); c.ins('!' + dec);
    c.ins('!' + i);
    c.fn.jmp(Sc);
    c.fn.block(Se);
    c.ins('!' + i);
    // write items at 0..n-1; write-back may have moved the array, re-read it
    const cur2 = c.fresh('r'); c.ins(cur2 + ' = load ' + curSlot + '+0 as ptr');
    items.forEach((it, k) => {
      const kr = c.fresh('r'); c.ins(kr + ' = ' + k);
      writeElemAt(c, cur2, arrTy, kr, it);
    });
    c.ins('!' + cur2);
    c.ins('!' + cur);
  } else {
    items.forEach(it => c.dropV(it));
  }
  if (t.baseReg) c.ins('!' + t.baseReg);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
  const len = c.fresh('r'); c.ins(len + ' = load ' + cur + '+0 as u64');
  c.ins('!' + cur);
  const f = c.fresh('r'); c.ins(f + ' = sitofp ' + len + ' as f64');
  c.ins('!' + len);
  return { reg: f, ty: NUM };
}
export function arrSplice(c, e, arrTy) {
  const elemTy = arrTy.elem;
  const t = resolveTarget(c, e.callee.object);
  const curSlot = c.fresh('s'); c.ins(curSlot + ' = stack_alloc 8');
  const v0 = t.read();
  c.ins('store ' + curSlot + '+0, ' + v0.reg + ' as ptr');
  c.ins('!' + v0.reg);
  const finish = (removed) => {
    if (t.baseReg) c.ins('!' + t.baseReg);
    return removed;
  };
  if (!e.arguments.length) {
    const empty = buildArray(c, [], elemTy);
    return finish({ reg: empty, ty: arrT(elemTy) });
  }
  const cur0 = c.fresh('r'); c.ins(cur0 + ' = load ' + curSlot + '+0 as ptr');
  const start = sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[0])), arrLenReg(c, cur0));
  c.ins('!' + cur0);
  // delete count: default = len - start; else clamp(arg, 0, len - start)
  const dcSlot = c.fresh('s'); c.ins(dcSlot + ' = stack_alloc 8');
  // original length, captured before any mutation: element writes bump the
  // header length as a side effect, so the final length must be computed
  // from this snapshot, not from a post-write header read
  const lenSlot = c.fresh('s'); c.ins(lenSlot + ' = stack_alloc 8');
  {
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    const len = arrLenReg(c, cur); c.ins('!' + cur);
    c.ins('store ' + lenSlot + '+0, ' + len + ' as u64');
    const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
    const avail = c.fresh('r'); c.ins(avail + ' = sub ' + lenI + ', ' + start); c.ins('!' + lenI);
    if (e.arguments.length > 1) {
      const d0 = numToI64(c, genExpr(c, e.arguments[1]));
      const neg = c.fresh('r'); c.ins(neg + ' = slt ' + d0 + ', 0');
      const Ln = c.newLabel('SPDN'), Lp = c.newLabel('SPDP'), Lm = c.newLabel('SPDM');
      c.fn.br(neg, Ln, Lp);
      c.fn.block(Ln);
      c.ins('store ' + dcSlot + '+0, 0 as i64'); c.ins('!' + d0);
      c.fn.jmp(Lm);
      c.fn.block(Lp);
      const big = c.fresh('r'); c.ins(big + ' = sgt ' + d0 + ', ' + avail);
      const Lc1 = c.newLabel('SPDC'), Lc2 = c.newLabel('SPDK'), Lm2 = c.newLabel('SPDM2');
      c.fn.br(big, Lc1, Lc2);
      c.fn.block(Lc1);
      c.ins('store ' + dcSlot + '+0, ' + avail + ' as i64'); c.ins('!' + d0);
      c.fn.jmp(Lm2);
      c.fn.block(Lc2);
      c.ins('store ' + dcSlot + '+0, ' + d0 + ' as i64'); c.ins('!' + d0);
      c.fn.jmp(Lm2);
      c.fn.block(Lm2);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
    } else {
      c.ins('store ' + dcSlot + '+0, ' + avail + ' as i64');
    }
    c.ins('!' + avail);
  }
  const items = e.arguments.slice(2).map(a => genExpr(c, a));
  const nIns = items.length;
  // removed segment (copy out before mutation)
  const dc = c.fresh('r'); c.ins(dc + ' = load ' + dcSlot + '+0 as i64');
  const dcU = c.fresh('r'); c.ins(dcU + ' = trunc ' + dc + ' as u64'); c.ins('!' + dc);
  const dcU2 = c.fresh('r'); c.ins(dcU2 + ' = load ' + dcSlot + '+0 as u64');
  const removed = allocArrDyn(c, dcU, dcU2);
  {
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    const dcB = c.fresh('r'); c.ins(dcB + ' = load ' + dcSlot + '+0 as i64');
    const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + dcB + ', 8'); c.ins('!' + dcB);
    const srcp = c.fresh('r');
    const so = c.fresh('r'); c.ins(so + ' = mul ' + start + ', 8');
    const so2 = c.fresh('r'); c.ins(so2 + ' = add ' + so + ', 16'); c.ins('!' + so);
    c.ins(srcp + ' = ptr_add ' + cur + ', ' + so2); c.ins('!' + so2);
    const dst = c.fresh('r'); c.ins(dst + ' = ptr_add ' + removed + ', 16');
    c.ins('call @__ts_memcpy(' + dst + ', ' + srcp + ', ' + bytes + ')');
    c.ins('!' + dst); c.ins('!' + srcp); c.ins('!' + bytes);
    c.ins('!' + cur);
  }
  // ensure capacity for len - dc + nIns
  if (nIns > 0) {
    const Lc = c.newLabel('SPGC'), Lg = c.newLabel('SPGG'), Le = c.newLabel('SPGE');
    c.fn.jmp(Lc);
    c.fn.block(Lc);
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    const len = c.fresh('r'); c.ins(len + ' = load ' + cur + '+0 as u64');
    const cap = c.fresh('r'); c.ins(cap + ' = load ' + cur + '+8 as u64');
    const dcv = c.fresh('r'); c.ins(dcv + ' = load ' + dcSlot + '+0 as u64');
    const need = c.fresh('r'); c.ins(need + ' = sub ' + len + ', ' + dcv);
    c.ins('!' + dcv);
    const need2 = c.fresh('r'); c.ins(need2 + ' = add ' + need + ', ' + nIns);
    c.ins('!' + need); c.ins('!' + len);
    const full = c.fresh('r'); c.ins(full + ' = ult ' + cap + ', ' + need2);
    c.ins('!' + cap); c.ins('!' + need2);
    c.fn.br(full, Lg, Le);
    c.fn.block(Lg);
    const grown = c.fresh('r');
    c.ins(grown + ' = call @__ts_arr_grow(' + cur + ')');
    c.ins('!' + cur);
    t.write({ reg: grown, ty: arrTy });
    const cur1 = t.read();
    c.ins('store ' + curSlot + '+0, ' + cur1.reg + ' as ptr');
    c.ins('!' + cur1.reg);
    c.fn.jmp(Lc);
    c.fn.block(Le);
    c.ins('!' + cur);
  }
  // shift tail: tailStart = start + dc, tailLen = len - tailStart, dest = start + nIns
  {
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    const len = c.fresh('r'); c.ins(len + ' = load ' + cur + '+0 as u64');
    const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
    const dcv = c.fresh('r'); c.ins(dcv + ' = load ' + dcSlot + '+0 as i64');
    const tailStart = c.fresh('r'); c.ins(tailStart + ' = add ' + start + ', ' + dcv); c.ins('!' + dcv);
    const tailLen = c.fresh('r'); c.ins(tailLen + ' = sub ' + lenI + ', ' + tailStart); c.ins('!' + lenI);
    const delta = nIns - 0; // dest offset relative to tailStart: nIns - dc (runtime, signed)
    const dcv2 = c.fresh('r'); c.ins(dcv2 + ' = load ' + dcSlot + '+0 as i64');
    const dlt = c.fresh('r'); c.ins(dlt + ' = sub ' + nIns + ', ' + dcv2); c.ins('!' + dcv2);
    const nz = c.fresh('r'); c.ins(nz + ' = ne ' + dlt + ', 0');
    const Lmv = c.newLabel('SPMV'), Lsk = c.newLabel('SPSK'), Lm = c.newLabel('SPMM');
    c.fn.br(nz, Lmv, Lsk);
    c.fn.block(Lsk);
    c.fn.jmp(Lm);
    c.fn.block(Lmv);
    const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
    const pos = c.fresh('r'); c.ins(pos + ' = sgt ' + dlt + ', 0');
    const Lrt = c.newLabel('SPRT'), Llf = c.newLabel('SPLF'), Ljm = c.newLabel('SPJM');
    c.fn.br(pos, Lrt, Llf);
    c.fn.block(Lrt); // shift right: k from tailLen-1 downto 0
    {
      const k0 = c.fresh('r'); c.ins(k0 + ' = sub ' + tailLen + ', 1');
      c.ins('store ' + iSlot + '+0, ' + k0 + ' as i64'); c.ins('!' + k0);
      const Kc = c.newLabel('SPRC'), Kb = c.newLabel('SPRB'), Ke = c.newLabel('SPRE');
      c.fn.jmp(Kc);
      c.fn.block(Kc);
      const k = c.fresh('r'); c.ins(k + ' = load ' + iSlot + '+0 as i64');
      const ge = c.fresh('r'); c.ins(ge + ' = sge ' + k + ', 0');
      c.fn.br(ge, Kb, Ke);
      c.fn.block(Kb);
      const k1 = c.fresh('r'); c.ins(k1 + ' = load ' + iSlot + '+0 as i64');
      const si = c.fresh('r'); c.ins(si + ' = add ' + tailStart + ', ' + k1); c.ins('!' + k1);
      const ev = readElemAt(c, cur, arrTy, si);
      const k2 = c.fresh('r'); c.ins(k2 + ' = load ' + iSlot + '+0 as i64');
      const si2 = c.fresh('r'); c.ins(si2 + ' = add ' + tailStart + ', ' + k2); c.ins('!' + k2);
      const di = c.fresh('r'); c.ins(di + ' = add ' + si2 + ', ' + dlt); c.ins('!' + si2);
      writeElemAt(c, cur, arrTy, di, ev);
      const k3 = c.fresh('r'); c.ins(k3 + ' = load ' + iSlot + '+0 as i64');
      const dec = c.fresh('r'); c.ins(dec + ' = sub ' + k3 + ', 1'); c.ins('!' + k3);
      c.ins('store ' + iSlot + '+0, ' + dec + ' as i64'); c.ins('!' + dec);
      c.ins('!' + k);
      c.fn.jmp(Kc);
      c.fn.block(Ke);
      c.ins('!' + k);
    }
    c.fn.jmp(Ljm);
    c.fn.block(Llf); // shift left: k from 0 to tailLen-1
    {
      c.ins('store ' + iSlot + '+0, 0 as i64');
      const Kc = c.newLabel('SPLC'), Kb = c.newLabel('SPLB'), Ke = c.newLabel('SPLE');
      c.fn.jmp(Kc);
      c.fn.block(Kc);
      const k = c.fresh('r'); c.ins(k + ' = load ' + iSlot + '+0 as i64');
      const lt = c.fresh('r'); c.ins(lt + ' = slt ' + k + ', ' + tailLen);
      c.fn.br(lt, Kb, Ke);
      c.fn.block(Kb);
      const k1 = c.fresh('r'); c.ins(k1 + ' = load ' + iSlot + '+0 as i64');
      const si = c.fresh('r'); c.ins(si + ' = add ' + tailStart + ', ' + k1); c.ins('!' + k1);
      const ev = readElemAt(c, cur, arrTy, si);
      const k2 = c.fresh('r'); c.ins(k2 + ' = load ' + iSlot + '+0 as i64');
      const si2 = c.fresh('r'); c.ins(si2 + ' = add ' + tailStart + ', ' + k2); c.ins('!' + k2);
      const di = c.fresh('r'); c.ins(di + ' = add ' + si2 + ', ' + dlt); c.ins('!' + si2);
      writeElemAt(c, cur, arrTy, di, ev);
      const k3 = c.fresh('r'); c.ins(k3 + ' = load ' + iSlot + '+0 as i64');
      const inc = c.fresh('r'); c.ins(inc + ' = add ' + k3 + ', 1'); c.ins('!' + k3);
      c.ins('store ' + iSlot + '+0, ' + inc + ' as i64'); c.ins('!' + inc);
      c.ins('!' + k);
      c.fn.jmp(Kc);
      c.fn.block(Ke);
      c.ins('!' + k);
    }
    c.fn.jmp(Ljm);
    c.fn.block(Ljm);
    c.fn.jmp(Lm);
    c.fn.block(Lm);
    c.ins('!' + tailStart); c.ins('!' + tailLen); c.ins('!' + dlt);
    c.ins('!' + cur);
  }
  // write items at start.. and set final length
  {
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    items.forEach((it, k) => {
      const si = c.fresh('r'); c.ins(si + ' = add ' + start + ', ' + k);
      writeElemAt(c, cur, arrTy, si, it);
    });
    const len = c.fresh('r'); c.ins(len + ' = load ' + lenSlot + '+0 as u64');
    const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
    const dcv = c.fresh('r'); c.ins(dcv + ' = load ' + dcSlot + '+0 as i64');
    const nl = c.fresh('r'); c.ins(nl + ' = sub ' + lenI + ', ' + dcv); c.ins('!' + dcv); c.ins('!' + lenI);
    const nl2 = c.fresh('r'); c.ins(nl2 + ' = add ' + nl + ', ' + nIns); c.ins('!' + nl);
    c.ins('store ' + cur + '+0, ' + nl2 + ' as u64'); c.ins('!' + nl2);
    c.ins('!' + cur);
  }
  c.ins('!' + start);
  return finish({ reg: removed, ty: arrT(elemTy) });
}
export function arrMethod(c, base, mn, e) {
  const bt = base.ty;
  const elemTy = bt.k === 'arr' ? bt.elem : ANY;
  switch (mn) {
    case 'join': {
      const sep = e.arguments.length ? c.toStr(genExpr(c, e.arguments[0])) : c.litStr(',');
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const empty = c.litStr('');
      c.ins('store ' + resSlot + '+0, ' + empty.reg + ' as ptr'); c.ins('!' + empty.reg);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('JC'), Lb = c.newLabel('JB'), Le = c.newLabel('JE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const len = c.fresh('r'); c.ins(len + ' = load ' + base.reg + '+0 as u64');
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
      c.ins('!' + len);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const idxF = c.fresh('r'); c.ins(idxF + ' = sitofp ' + i + ' as f64');
      const elem = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: idxF, ty: NUM });
      const es = c.toStr(elem);
      const acc = c.fresh('r'); c.ins(acc + ' = load ' + resSlot + '+0 as ptr');
      const nz = c.fresh('r'); c.ins(nz + ' = ne ' + i + ', 0');
      c.ins('!' + i);
      const Ls = c.newLabel('JS'), Lm = c.newLabel('JM'), LmT = c.newLabel('JMT');
      c.fn.br(nz, Ls, LmT);
      c.fn.block(Ls);
      const withSep = c.fresh('r');
      c.ins(withSep + ' = call @__ts_str_concat(' + acc + ', ' + sep.reg + ')');
      c.ins('!' + acc);
      c.ins('store ' + resSlot + '+0, ' + withSep + ' as ptr');
      c.ins('!' + withSep);
      c.fn.jmp(Lm);
      c.fn.block(LmT);
      c.ins('!' + acc);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const acc2 = c.fresh('r'); c.ins(acc2 + ' = load ' + resSlot + '+0 as ptr');
      const joined = c.fresh('r');
      c.ins(joined + ' = call @__ts_str_concat(' + acc2 + ', ' + es.reg + ')');
      c.ins('!' + acc2); c.ins('!' + es.reg);
      c.ins('store ' + resSlot + '+0, ' + joined + ' as ptr');
      c.ins('!' + joined);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1');
      c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64');
      c.ins('!' + nx);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + base.reg);
      c.ins('!' + sep.reg);
      const out = c.fresh('r');
      c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    case 'sort': {
      if (!e.arguments.length) { arrSortDefaultInPlace(c, base); return base; }
      const cmpNode = e.arguments[0];
      const cmpHint = fnT([{ name: 'a', ty: elemTy, opt: false }, { name: 'b', ty: elemTy, opt: false }], NUM);
      const cmp = (cmpNode.type === 'ArrowFunctionExpression' || cmpNode.type === 'FunctionExpression')
        ? genFnValueInternal(c, cmpNode, cmpHint, null) : genExpr(c, cmpNode);
      if (cmp.ty.k !== 'fn') throw unsupported('SORT_CMP', 'sort comparator not a function');
      arrSortInPlace(c, base, cmp);
      c.ins('!' + cmp.reg);
      return base;
    }
    case 'indexOf': case 'includes': {
      const needle = genExpr(c, e.arguments[0]);
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      c.ins('store ' + resSlot + '+0, -1 as i64');
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      if (e.arguments.length > 1) {
        const fi = sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[1])), arrLenReg(c, base.reg));
        c.ins('store ' + iSlot + '+0, ' + fi + ' as u64'); c.ins('!' + fi);
      }
      const needleSlot = c.fresh('s'); c.ins(needleSlot + ' = stack_alloc 8');
      c.ins('store ' + needleSlot + '+0, ' + needle.reg + ' as ' + saTy(elemTy));
      c.ins('!' + needle.reg);
      if (needle.present) c.ins('!' + needle.present);
      const Lc = c.newLabel('IC'), Lb = c.newLabel('IB'), Lhit = c.newLabel('IH'), Le = c.newLabel('IE'), Let = c.newLabel('IET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const len = c.fresh('r'); c.ins(len + ' = load ' + base.reg + '+0 as u64');
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
      c.ins('!' + len);
      c.fn.br(more, Lb, Let);
      c.fn.block(Let);
      c.ins('!' + i);
      c.fn.jmp(Le);
      c.fn.block(Lb);
      const idxF = c.fresh('r'); c.ins(idxF + ' = sitofp ' + i + ' as f64');
      const elem = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: idxF, ty: NUM });
      const nv = c.fresh('r'); c.ins(nv + ' = load ' + needleSlot + '+0 as ' + saTy(elemTy));
      const eq = strictEq(c, elem, { reg: nv, ty: elemTy }, false);
      const Lb2 = c.newLabel('IB2');
      c.fn.br(eq, Lhit, Lb2);
      c.fn.block(Lhit);
      c.ins('!' + i);
      const iv = c.fresh('r'); c.ins(iv + ' = load ' + iSlot + '+0 as u64');
      c.ins('store ' + resSlot + '+0, ' + iv + ' as i64');
      c.ins('!' + iv);
      c.fn.jmp(Le);
      c.fn.block(Lb2);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1');
      c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64');
      c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + base.reg);
      const found = c.fresh('r');
      c.ins(found + ' = load ' + resSlot + '+0 as i64');
      if (mn === 'indexOf') {
        const f = c.fresh('r');
        c.ins(f + ' = sitofp ' + found + ' as f64');
        c.ins('!' + found);
        return { reg: f, ty: NUM };
      }
      const ne = c.fresh('r'); c.ins(ne + ' = ne ' + found + ', -1');
      c.ins('!' + found);
      const out = c.fresh('r'); c.ins(out + ' = zext ' + ne + ' as i64'); c.ins('!' + ne);
      return { reg: out, ty: BOOL };
    }
    case 'at': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'at on tuple');
      if (!e.arguments.length) throw unsupported('ARRAY_AT', 'at() without index');
      const ii = numToI64(c, genExpr(c, e.arguments[0]));
      const len = arrLenReg(c, base.reg);
      const lens = c.fresh('r'); c.ins(lens + ' = sext ' + len + ' as i64'); c.ins('!' + len);
      const neg = c.fresh('r'); c.ins(neg + ' = slt ' + ii + ', 0');
      const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
      const Lp = c.newLabel('AATP'), Ln = c.newLabel('AATN'), Lm = c.newLabel('AATM');
      c.fn.br(neg, Ln, Lp);
      c.fn.block(Lp);
      c.ins('store ' + slot + '+0, ' + ii + ' as i64'); c.ins('!' + ii);
      c.fn.jmp(Lm);
      c.fn.block(Ln);
      const adj = c.fresh('r'); c.ins(adj + ' = add ' + lens + ', ' + ii); c.ins('!' + ii);
      c.ins('store ' + slot + '+0, ' + adj + ' as i64'); c.ins('!' + adj);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      c.ins('!' + lens);
      const fi = c.fresh('r'); c.ins(fi + ' = load ' + slot + '+0 as i64');
      const r = readElemAt(c, base.reg, bt, fi);
      c.ins('!' + base.reg);
      return r;
    }
    case 'lastIndexOf': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'lastIndexOf on tuple');
      if (!e.arguments.length) throw unsupported('ARRAY_LASTINDEXOF', 'lastIndexOf() without argument');
      const needle = genExpr(c, e.arguments[0]);
      const needleSlot = c.fresh('s'); c.ins(needleSlot + ' = stack_alloc 8');
      c.ins('store ' + needleSlot + '+0, ' + needle.reg + ' as ' + saTy(elemTy));
      c.ins('!' + needle.reg);
      if (needle.present) c.ins('!' + needle.present);
      const len = arrLenReg(c, base.reg);
      const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
      const sSlot = c.fresh('s'); c.ins(sSlot + ' = stack_alloc 8');
      if (e.arguments.length > 1) {
        const f = numToI64(c, genExpr(c, e.arguments[1]));
        const neg = c.fresh('r'); c.ins(neg + ' = slt ' + f + ', 0');
        const Ln = c.newLabel('LAN'), Lp = c.newLabel('LAP'), Lm = c.newLabel('LAM');
        c.fn.br(neg, Ln, Lp);
        c.fn.block(Ln);
        const adj = c.fresh('r'); c.ins(adj + ' = add ' + lenI + ', ' + f); c.ins('!' + f);
        c.ins('store ' + sSlot + '+0, ' + adj + ' as i64'); c.ins('!' + adj);
        c.fn.jmp(Lm);
        c.fn.block(Lp);
        c.ins('store ' + sSlot + '+0, ' + f + ' as i64'); c.ins('!' + f);
        c.fn.jmp(Lm);
        c.fn.block(Lm);
      } else {
        c.ins('store ' + sSlot + '+0, ' + lenI + ' as i64');
      }
      {
        const s0 = c.fresh('r'); c.ins(s0 + ' = load ' + sSlot + '+0 as i64');
        const big = c.fresh('r'); c.ins(big + ' = sge ' + s0 + ', ' + lenI);
        const Lb2 = c.newLabel('LACB'), Lk = c.newLabel('LACK'), Lm2 = c.newLabel('LACM');
        c.fn.br(big, Lb2, Lk);
        c.fn.block(Lb2);
        const lm1 = c.fresh('r'); c.ins(lm1 + ' = sub ' + lenI + ', 1'); c.ins('!' + s0);
        c.ins('store ' + sSlot + '+0, ' + lm1 + ' as i64'); c.ins('!' + lm1);
        c.fn.jmp(Lm2);
        c.fn.block(Lk);
        c.ins('!' + s0);
        c.fn.jmp(Lm2);
        c.fn.block(Lm2);
      }
      c.ins('!' + lenI);
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      c.ins('store ' + resSlot + '+0, -1 as i64');
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      const sv = c.fresh('r'); c.ins(sv + ' = load ' + sSlot + '+0 as i64');
      c.ins('store ' + iSlot + '+0, ' + sv + ' as i64'); c.ins('!' + sv);
      const Lc = c.newLabel('LAC'), Lb = c.newLabel('LAB'), Lhit = c.newLabel('LAH'), Lnx = c.newLabel('LANX'), Le = c.newLabel('LAE'), Let = c.newLabel('LAET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as i64');
      const ge = c.fresh('r'); c.ins(ge + ' = sge ' + i + ', 0');
      c.fn.br(ge, Lb, Let);
      c.fn.block(Let);
      c.ins('!' + i);
      c.fn.jmp(Le);
      c.fn.block(Lb);
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as i64');
      const elem = readElemAt(c, base.reg, bt, i1);
      const nv = c.fresh('r'); c.ins(nv + ' = load ' + needleSlot + '+0 as ' + saTy(elemTy));
      const eq = strictEq(c, elem, { reg: nv, ty: elemTy }, false);
      c.fn.br(eq, Lhit, Lnx);
      c.fn.block(Lhit);
      c.ins('!' + i);
      const iv = c.fresh('r'); c.ins(iv + ' = load ' + iSlot + '+0 as i64');
      c.ins('store ' + resSlot + '+0, ' + iv + ' as i64'); c.ins('!' + iv);
      c.fn.jmp(Le);
      c.fn.block(Lnx);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as i64');
      const dec = c.fresh('r'); c.ins(dec + ' = sub ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + dec + ' as i64'); c.ins('!' + dec);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + base.reg);
      const found = c.fresh('r'); c.ins(found + ' = load ' + resSlot + '+0 as i64');
      const fr = c.fresh('r'); c.ins(fr + ' = sitofp ' + found + ' as f64'); c.ins('!' + found);
      return { reg: fr, ty: NUM };
    }
    case 'pop': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'pop on tuple');
      if (elemTy.k === 'opt') throw unsupported('ARRAY_POP_OPT', 'pop on opt-element array');
      const len = arrLenReg(c, base.reg);
      const isz = c.fresh('r'); c.ins(isz + ' = eq ' + len + ', 0');
      const valSlot = c.fresh('s'); c.ins(valSlot + ' = stack_alloc 8');
      const s0 = c.undefSentinel(elemTy);
      c.ins('store ' + valSlot + '+0, ' + s0 + ' as ' + saTy(elemTy)); c.ins('!' + s0);
      const presSlot = c.fresh('s'); c.ins(presSlot + ' = stack_alloc 8');
      c.ins('store ' + presSlot + '+0, 0 as i64');
      const Lh = c.newLabel('POH'), Lem = c.newLabel('POE'), Lm = c.newLabel('POM');
      c.fn.br(isz, Lem, Lh);
      c.fn.block(Lh);
      const last = c.fresh('r'); c.ins(last + ' = sub ' + len + ', 1');
      c.ins('store ' + base.reg + '+0, ' + last + ' as u64');
      const elem = readElemAt(c, base.reg, bt, last);
      c.ins('store ' + valSlot + '+0, ' + elem.reg + ' as ' + saTy(elemTy)); c.ins('!' + elem.reg);
      if (elem.present) c.ins('!' + elem.present);
      c.ins('store ' + presSlot + '+0, 1 as i64');
      c.fn.jmp(Lm);
      c.fn.block(Lem);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      c.ins('!' + len);
      c.ins('!' + base.reg);
      const v = c.fresh('r'); c.ins(v + ' = load ' + valSlot + '+0 as ' + saTy(elemTy));
      const p = c.fresh('r'); c.ins(p + ' = load ' + presSlot + '+0 as i64');
      return { reg: v, ty: optT(elemTy), present: p };
    }
    case 'shift': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'shift on tuple');
      if (elemTy.k === 'opt') throw unsupported('ARRAY_SHIFT_OPT', 'shift on opt-element array');
      const len = arrLenReg(c, base.reg);
      const isz = c.fresh('r'); c.ins(isz + ' = eq ' + len + ', 0');
      const valSlot = c.fresh('s'); c.ins(valSlot + ' = stack_alloc 8');
      const s0 = c.undefSentinel(elemTy);
      c.ins('store ' + valSlot + '+0, ' + s0 + ' as ' + saTy(elemTy)); c.ins('!' + s0);
      const presSlot = c.fresh('s'); c.ins(presSlot + ' = stack_alloc 8');
      c.ins('store ' + presSlot + '+0, 0 as i64');
      const Lh = c.newLabel('SHH'), Lem = c.newLabel('SHE'), Lm = c.newLabel('SHM');
      c.fn.br(isz, Lem, Lh);
      c.fn.block(Lh);
      const e0 = readElemAt(c, base.reg, bt, c.constI64(0));
      c.ins('store ' + valSlot + '+0, ' + e0.reg + ' as ' + saTy(elemTy)); c.ins('!' + e0.reg);
      if (e0.present) c.ins('!' + e0.present);
      c.ins('store ' + presSlot + '+0, 1 as i64');
      const lim = c.fresh('r'); c.ins(lim + ' = sub ' + len + ', 1');
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('SHC'), Lb = c.newLabel('SHB'), Le2 = c.newLabel('SHE2');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + lim);
      c.fn.br(more, Lb, Le2);
      c.fn.block(Lb);
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const ip1 = c.fresh('r'); c.ins(ip1 + ' = add ' + i1 + ', 1'); c.ins('!' + i1);
      const ev = readElemAt(c, base.reg, bt, ip1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      writeElemAt(c, base.reg, bt, i2, ev);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le2);
      c.ins('!' + i);
      c.ins('store ' + base.reg + '+0, ' + lim + ' as u64'); c.ins('!' + lim);
      c.fn.jmp(Lm);
      c.fn.block(Lem);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      c.ins('!' + len);
      c.ins('!' + base.reg);
      const v = c.fresh('r'); c.ins(v + ' = load ' + valSlot + '+0 as ' + saTy(elemTy));
      const p = c.fresh('r'); c.ins(p + ' = load ' + presSlot + '+0 as i64');
      return { reg: v, ty: optT(elemTy), present: p };
    }
    case 'reverse': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'reverse on tuple');
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('RVC'), Lb = c.newLabel('RVB'), Le = c.newLabel('RVE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const len = arrLenReg(c, base.reg);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const jm = c.fresh('r'); c.ins(jm + ' = sub ' + len + ', 1'); c.ins('!' + len);
      const j = c.fresh('r'); c.ins(j + ' = sub ' + jm + ', ' + i); c.ins('!' + jm);
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + j); c.ins('!' + j);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const e1 = readElemAt(c, base.reg, bt, i1);
      const len2 = arrLenReg(c, base.reg);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const jm2 = c.fresh('r'); c.ins(jm2 + ' = sub ' + len2 + ', 1'); c.ins('!' + len2);
      const j2 = c.fresh('r'); c.ins(j2 + ' = sub ' + jm2 + ', ' + i2); c.ins('!' + jm2); c.ins('!' + i2);
      const e2 = readElemAt(c, base.reg, bt, j2);
      const i3 = c.fresh('r'); c.ins(i3 + ' = load ' + iSlot + '+0 as u64');
      writeElemAt(c, base.reg, bt, i3, e2);
      const len3 = arrLenReg(c, base.reg);
      const i4 = c.fresh('r'); c.ins(i4 + ' = load ' + iSlot + '+0 as u64');
      const jm3 = c.fresh('r'); c.ins(jm3 + ' = sub ' + len3 + ', 1'); c.ins('!' + len3);
      const j3 = c.fresh('r'); c.ins(j3 + ' = sub ' + jm3 + ', ' + i4); c.ins('!' + jm3); c.ins('!' + i4);
      writeElemAt(c, base.reg, bt, j3, e1);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      return base;
    }
    case 'fill': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'fill on tuple');
      if (!e.arguments.length) throw unsupported('ARRAY_FILL', 'fill() without value');
      const val = genExpr(c, e.arguments[0]);
      const valSlot = c.fresh('s'); c.ins(valSlot + ' = stack_alloc 8');
      c.ins('store ' + valSlot + '+0, ' + val.reg + ' as ' + saTy(elemTy));
      c.ins('!' + val.reg);
      if (val.present) c.ins('!' + val.present);
      const startI = e.arguments.length > 1
        ? sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[1])), arrLenReg(c, base.reg))
        : c.constI64(0);
      let endI;
      if (e.arguments.length > 2) {
        endI = sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[2])), arrLenReg(c, base.reg));
      } else {
        const l = arrLenReg(c, base.reg);
        endI = c.fresh('r'); c.ins(endI + ' = sext ' + l + ' as i64'); c.ins('!' + l);
      }
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, ' + startI + ' as i64'); c.ins('!' + startI);
      const Lc = c.newLabel('FLC'), Lb = c.newLabel('FLB'), Le = c.newLabel('FLE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as i64');
      const more = c.fresh('r'); c.ins(more + ' = slt ' + i + ', ' + endI);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const v = c.fresh('r'); c.ins(v + ' = load ' + valSlot + '+0 as ' + saTy(elemTy));
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as i64');
      writeElemAt(c, base.reg, bt, i1, { reg: v, ty: elemTy });
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + endI);
      return base;
    }
    case 'copyWithin': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'copyWithin on tuple');
      if (e.arguments.length < 2) throw unsupported('ARRAY_COPYWITHIN', 'copyWithin needs target and start');
      const len = arrLenReg(c, base.reg);
      const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
      const t = sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[0])), arrLenReg(c, base.reg));
      const s = sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[1])), arrLenReg(c, base.reg));
      const hasEnd = e.arguments.length > 2;
      const e2 = hasEnd ? sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[2])), arrLenReg(c, base.reg)) : lenI;
      const raw = c.fresh('r'); c.ins(raw + ' = sub ' + e2 + ', ' + s);
      const avail = c.fresh('r'); c.ins(avail + ' = sub ' + lenI + ', ' + t);
      // s/t are consumed only inside the Ldo branch; park them in slots so the
      // merge block sees identical register states on both paths
      const sSlot = c.fresh('s'); c.ins(sSlot + ' = stack_alloc 8');
      c.ins('store ' + sSlot + '+0, ' + s + ' as i64'); c.ins('!' + s);
      const tSlot = c.fresh('s'); c.ins(tSlot + ' = stack_alloc 8');
      c.ins('store ' + tSlot + '+0, ' + t + ' as i64'); c.ins('!' + t);
      const cntSlot = c.fresh('s'); c.ins(cntSlot + ' = stack_alloc 8');
      const lt = c.fresh('r'); c.ins(lt + ' = slt ' + raw + ', ' + avail);
      const Lr = c.newLabel('CWR'), La = c.newLabel('CWA'), Lm = c.newLabel('CWM');
      c.fn.br(lt, Lr, La);
      c.fn.block(Lr);
      c.ins('store ' + cntSlot + '+0, ' + raw + ' as i64');
      c.fn.jmp(Lm);
      c.fn.block(La);
      c.ins('store ' + cntSlot + '+0, ' + avail + ' as i64');
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      c.ins('!' + raw); c.ins('!' + avail);
      const cntv = c.fresh('r'); c.ins(cntv + ' = load ' + cntSlot + '+0 as i64');
      const pos = c.fresh('r'); c.ins(pos + ' = sgt ' + cntv + ', 0'); c.ins('!' + cntv);
      const Ldo = c.newLabel('CWDO'), Lsk = c.newLabel('CWSK'), Lm2 = c.newLabel('CWM2');
      c.fn.br(pos, Ldo, Lsk);
      c.fn.block(Ldo);
      const cnt2 = c.fresh('r'); c.ins(cnt2 + ' = load ' + cntSlot + '+0 as i64');
      const cntu = c.fresh('r'); c.ins(cntu + ' = trunc ' + cnt2 + ' as u64'); c.ins('!' + cnt2);
      const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + cntu + ', 8'); c.ins('!' + cntu);
      const tmp = c.fresh('r'); c.ins(tmp + ' = alloc ' + bytes);
      const s2 = c.fresh('r'); c.ins(s2 + ' = load ' + sSlot + '+0 as i64');
      const srcp = elemPtrReg(c, base.reg, s2);
      c.ins('call @__ts_memcpy(' + tmp + ', ' + srcp + ', ' + bytes + ')');
      c.ins('!' + srcp);
      const t2 = c.fresh('r'); c.ins(t2 + ' = load ' + tSlot + '+0 as i64');
      const dstp = elemPtrReg(c, base.reg, t2);
      c.ins('call @__ts_memcpy(' + dstp + ', ' + tmp + ', ' + bytes + ')');
      c.ins('!' + dstp); c.ins('!' + tmp); c.ins('!' + bytes);
      c.fn.jmp(Lm2);
      c.fn.block(Lsk);
      c.fn.jmp(Lm2);
      c.fn.block(Lm2);
      if (hasEnd) c.ins('!' + e2);
      c.ins('!' + lenI);
      return base;
    }
    case 'slice': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'slice on tuple');
      const from = e.arguments.length > 0
        ? sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[0])), arrLenReg(c, base.reg))
        : c.constI64(0);
      let to;
      if (e.arguments.length > 1) {
        to = sliceBoundI64(c, numToI64(c, genExpr(c, e.arguments[1])), arrLenReg(c, base.reg));
      } else {
        const l = arrLenReg(c, base.reg);
        to = c.fresh('r'); c.ins(to + ' = sext ' + l + ' as i64'); c.ins('!' + l);
      }
      const diff = c.fresh('r'); c.ins(diff + ' = sub ' + to + ', ' + from); c.ins('!' + to);
      const cntSlot = c.fresh('s'); c.ins(cntSlot + ' = stack_alloc 8');
      const neg = c.fresh('r'); c.ins(neg + ' = slt ' + diff + ', 0');
      const Ln = c.newLabel('SLN'), Lp = c.newLabel('SLP'), Lm = c.newLabel('SLM');
      c.fn.br(neg, Ln, Lp);
      c.fn.block(Ln);
      c.ins('store ' + cntSlot + '+0, 0 as i64'); c.ins('!' + diff);
      c.fn.jmp(Lm);
      c.fn.block(Lp);
      c.ins('store ' + cntSlot + '+0, ' + diff + ' as i64'); c.ins('!' + diff);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const cntA = c.fresh('r'); c.ins(cntA + ' = load ' + cntSlot + '+0 as u64');
      const cntB = c.fresh('r'); c.ins(cntB + ' = load ' + cntSlot + '+0 as u64');
      const out = allocArrDyn(c, cntA, cntB);
      const cntC = c.fresh('r'); c.ins(cntC + ' = load ' + cntSlot + '+0 as i64');
      const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + cntC + ', 8'); c.ins('!' + cntC);
      const srcp = elemPtrReg(c, base.reg, from);
      const dstp = c.fresh('r'); c.ins(dstp + ' = ptr_add ' + out + ', 16');
      c.ins('call @__ts_memcpy(' + dstp + ', ' + srcp + ', ' + bytes + ')');
      c.ins('!' + dstp); c.ins('!' + srcp); c.ins('!' + bytes);
      c.ins('!' + base.reg);
      return { reg: out, ty: arrT(elemTy) };
    }
    case 'concat': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'concat on tuple');
      const args = e.arguments.map(a => genExpr(c, a));
      const isSpread = args.map(a => a.ty.k === 'arr' && sameTy(a.ty.elem, elemTy));
      const totSlot = c.fresh('s'); c.ins(totSlot + ' = stack_alloc 8');
      const bl = arrLenReg(c, base.reg);
      c.ins('store ' + totSlot + '+0, ' + bl + ' as u64'); c.ins('!' + bl);
      args.forEach((a, k) => {
        if (isSpread[k]) {
          const al = arrLenReg(c, a.reg);
          const cur = c.fresh('r'); c.ins(cur + ' = load ' + totSlot + '+0 as u64');
          const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', ' + al); c.ins('!' + cur); c.ins('!' + al);
          c.ins('store ' + totSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
        } else {
          const cur = c.fresh('r'); c.ins(cur + ' = load ' + totSlot + '+0 as u64');
          const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
          c.ins('store ' + totSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
        }
      });
      const totA = c.fresh('r'); c.ins(totA + ' = load ' + totSlot + '+0 as u64');
      const totB = c.fresh('r'); c.ins(totB + ' = load ' + totSlot + '+0 as u64');
      const out = allocArrDyn(c, totA, totB);
      const offSlot = c.fresh('s'); c.ins(offSlot + ' = stack_alloc 8');
      c.ins('store ' + offSlot + '+0, 0 as u64');
      const copySeg = (srcReg, srcTy) => {
        const sl = arrLenReg(c, srcReg);
        const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + sl + ', 8');
        const off = c.fresh('r'); c.ins(off + ' = load ' + offSlot + '+0 as u64');
        const dstp = elemPtrReg(c, out, off);
        const srcp = c.fresh('r'); c.ins(srcp + ' = ptr_add ' + srcReg + ', 16');
        c.ins('call @__ts_memcpy(' + dstp + ', ' + srcp + ', ' + bytes + ')');
        c.ins('!' + dstp); c.ins('!' + srcp); c.ins('!' + bytes);
        const cur = c.fresh('r'); c.ins(cur + ' = load ' + offSlot + '+0 as u64');
        const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', ' + sl); c.ins('!' + cur); c.ins('!' + sl);
        c.ins('store ' + offSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      };
      copySeg(base.reg, bt);
      args.forEach((a, k) => {
        if (isSpread[k]) {
          copySeg(a.reg, a.ty);
          c.ins('!' + a.reg);
          if (a.present) c.ins('!' + a.present);
        } else {
          const off = c.fresh('r'); c.ins(off + ' = load ' + offSlot + '+0 as u64');
          const ep = elemPtrReg(c, out, off);
          const cv = c.coerce(a, elemTy);
          c.ins('store ' + ep + '+0, ' + cv.reg + ' as ' + saTy(elemTy));
          c.ins('!' + cv.reg);
          if (cv.present) c.ins('!' + cv.present);
          c.ins('!' + ep);
          const cur = c.fresh('r'); c.ins(cur + ' = load ' + offSlot + '+0 as u64');
          const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
          c.ins('store ' + offSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
        }
      });
      c.ins('!' + base.reg);
      return { reg: out, ty: arrT(elemTy) };
    }
    case 'forEach': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'forEach on tuple');
      const cb = getArrCallback(c, e, 0, [{ name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], VOID, 'ARRAY_CALLBACK');
      const baseSlot = arrBaseSlot(c, base);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('FEC'), Lb = c.newLabel('FEB'), Le = c.newLabel('FEE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
      const len = arrLenReg(c, b0); c.ins('!' + b0);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const rr = callArrCallback(c, cb, baseSlot, bt, elem, i2);
      if (rr && rr.reg) { c.ins('!' + rr.reg); if (rr.present) c.ins('!' + rr.present); }
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + cb.reg);
      return { reg: null, ty: VOID };
    }
    case 'map': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'map on tuple');
      const cb = getArrCallback(c, e, 0, [{ name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], ANY, 'ARRAY_CALLBACK');
      const retTy = cb.ty.ret;
      if (retTy.k === 'void') throw unsupported('ARRAY_MAP', 'map callback returns void');
      const resTy = arrT(retTy);
      const out = allocArrDyn(c, arrLenReg(c, base.reg), arrLenReg(c, base.reg));
      const baseSlot = arrBaseSlot(c, base);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('MPC'), Lb = c.newLabel('MPB'), Le = c.newLabel('MPE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
      const len = arrLenReg(c, b0); c.ins('!' + b0);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const rr = callArrCallback(c, cb, baseSlot, bt, elem, i2);
      if (!rr || !rr.reg) throw unsupported('ARRAY_MAP', 'map callback returned no value');
      const i3 = c.fresh('r'); c.ins(i3 + ' = load ' + iSlot + '+0 as u64');
      writeElemAt(c, out, resTy, i3, rr);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + cb.reg);
      return { reg: out, ty: resTy };
    }
    case 'filter': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'filter on tuple');
      const cb = getArrCallback(c, e, 0, [{ name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], BOOL, 'ARRAY_CALLBACK');
      const arr0 = buildArray(c, [], elemTy);
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      c.ins('store ' + resSlot + '+0, ' + arr0 + ' as ptr'); c.ins('!' + arr0);
      const baseSlot = arrBaseSlot(c, base);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('FIC'), Lb = c.newLabel('FIB'), Le = c.newLabel('FIE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
      const len = arrLenReg(c, b0); c.ins('!' + b0);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const rr = callArrCallback(c, cb, baseSlot, bt, elem, i2);
      const tv = c.truthy(rr);
      const Lk = c.newLabel('FIK'), Ln = c.newLabel('FIN'), Lm = c.newLabel('FIM');
      c.fn.br(tv, Lk, Ln);
      c.fn.block(Lk);
      const b2 = c.fresh('r'); c.ins(b2 + ' = load ' + baseSlot + '+0 as ptr');
      const iK = c.fresh('r'); c.ins(iK + ' = load ' + iSlot + '+0 as u64');
      const elem2 = readElemAt(c, b2, bt, iK); c.ins('!' + b2);
      arrPushVal(c, resSlot, elem2, bt);
      c.fn.jmp(Lm);
      c.fn.block(Ln);
      c.fn.jmp(Lm);
      c.fn.block(Lm);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + cb.reg);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: bt };
    }
    case 'find': case 'findIndex': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', mn + ' on tuple');
      if (mn === 'find' && elemTy.k === 'opt') throw unsupported('ARRAY_FIND_OPT', 'find on opt-element array');
      const cb = getArrCallback(c, e, 0, [{ name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], BOOL, 'ARRAY_CALLBACK');
      const valSlot = c.fresh('s'); c.ins(valSlot + ' = stack_alloc 8');
      if (mn === 'find') {
        const s0 = c.undefSentinel(elemTy);
        c.ins('store ' + valSlot + '+0, ' + s0 + ' as ' + saTy(elemTy)); c.ins('!' + s0);
      } else {
        c.ins('store ' + valSlot + '+0, -1 as i64');
      }
      const presSlot = c.fresh('s'); c.ins(presSlot + ' = stack_alloc 8');
      c.ins('store ' + presSlot + '+0, 0 as i64');
      const baseSlot = arrBaseSlot(c, base);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('FDC'), Lb = c.newLabel('FDB'), Lhit = c.newLabel('FDH'), Lcont = c.newLabel('FDN'), Le = c.newLabel('FDE'), Let = c.newLabel('FDET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
      const len = arrLenReg(c, b0); c.ins('!' + b0);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
      c.fn.br(more, Lb, Let);
      c.fn.block(Let);
      c.ins('!' + i);
      c.fn.jmp(Le);
      c.fn.block(Lb);
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const rr = callArrCallback(c, cb, baseSlot, bt, elem, i2);
      const tv = c.truthy(rr);
      c.fn.br(tv, Lhit, Lcont);
      c.fn.block(Lhit);
      if (mn === 'find') {
        const b2 = c.fresh('r'); c.ins(b2 + ' = load ' + baseSlot + '+0 as ptr');
        const iK = c.fresh('r'); c.ins(iK + ' = load ' + iSlot + '+0 as u64');
        const elem2 = readElemAt(c, b2, bt, iK); c.ins('!' + b2);
        c.ins('store ' + valSlot + '+0, ' + elem2.reg + ' as ' + saTy(elemTy)); c.ins('!' + elem2.reg);
        if (elem2.present) c.ins('!' + elem2.present);
      } else {
        const iv = c.fresh('r'); c.ins(iv + ' = load ' + iSlot + '+0 as u64');
        c.ins('store ' + valSlot + '+0, ' + iv + ' as i64'); c.ins('!' + iv);
      }
      c.ins('store ' + presSlot + '+0, 1 as i64');
      c.ins('!' + i);
      c.fn.jmp(Le);
      c.fn.block(Lcont);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + cb.reg);
      if (mn === 'find') {
        const v = c.fresh('r'); c.ins(v + ' = load ' + valSlot + '+0 as ' + saTy(elemTy));
        const p = c.fresh('r'); c.ins(p + ' = load ' + presSlot + '+0 as i64');
        return { reg: v, ty: optT(elemTy), present: p };
      }
      const fv = c.fresh('r'); c.ins(fv + ' = load ' + valSlot + '+0 as i64');
      const fr = c.fresh('r'); c.ins(fr + ' = sitofp ' + fv + ' as f64'); c.ins('!' + fv);
      return { reg: fr, ty: NUM };
    }
    case 'some': case 'every': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', mn + ' on tuple');
      const isSome = mn === 'some';
      const cb = getArrCallback(c, e, 0, [{ name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], BOOL, 'ARRAY_CALLBACK');
      const boolSlot = c.fresh('s'); c.ins(boolSlot + ' = stack_alloc 8');
      c.ins('store ' + boolSlot + '+0, ' + (isSome ? 0 : 1) + ' as i64');
      const baseSlot = arrBaseSlot(c, base);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('SEC'), Lb = c.newLabel('SEB'), Lhit = c.newLabel('SEH'), Lcont = c.newLabel('SEN'), Le = c.newLabel('SEE'), Let = c.newLabel('SEET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
      const len = arrLenReg(c, b0); c.ins('!' + b0);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
      c.fn.br(more, Lb, Let);
      c.fn.block(Let);
      c.ins('!' + i);
      c.fn.jmp(Le);
      c.fn.block(Lb);
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const rr = callArrCallback(c, cb, baseSlot, bt, elem, i2);
      const tv = c.truthy(rr);
      if (isSome) c.fn.br(tv, Lhit, Lcont); else c.fn.br(tv, Lcont, Lhit);
      c.fn.block(Lhit);
      c.ins('store ' + boolSlot + '+0, ' + (isSome ? 1 : 0) + ' as i64');
      c.ins('!' + i);
      c.fn.jmp(Le);
      c.fn.block(Lcont);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + cb.reg);
      const out = c.fresh('r'); c.ins(out + ' = load ' + boolSlot + '+0 as i64');
      return { reg: out, ty: BOOL };
    }
    case 'reduce': case 'reduceRight': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', mn + ' on tuple');
      const reverse = mn === 'reduceRight';
      const hasInit = e.arguments.length > 1;
      const initVal = hasInit ? genExpr(c, e.arguments[1]) : null;
      const accTy = hasInit ? initVal.ty : elemTy;
      if (accTy.k === 'opt' || accTy.k === 'union' || accTy.k === 'any' || accTy.k === 'fn') {
        if (initVal) c.dropV(initVal);
        throw unsupported('ARRAY_REDUCE_TYPE', mn + ' accumulator type ' + accTy.k);
      }
      const cb = getArrCallback(c, e, 0, [{ name: 'a', ty: accTy, opt: false }, { name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'arr', ty: bt, opt: false }], accTy, 'ARRAY_CALLBACK');
      if (cb.ty.ret.k === 'opt' || cb.ty.ret.k === 'union') throw unsupported('ARRAY_REDUCE_TYPE', mn + ' callback return type ' + cb.ty.ret.k);
      const baseSlot = arrBaseSlot(c, base);
      const accSlot = c.fresh('s'); c.ins(accSlot + ' = stack_alloc 8');
      if (initVal) {
        c.ins('store ' + accSlot + '+0, ' + initVal.reg + ' as ' + saTy(accTy));
        c.ins('!' + initVal.reg);
        if (initVal.present) c.ins('!' + initVal.present);
      } else {
        const s0 = c.undefSentinel(accTy);
        c.ins('store ' + accSlot + '+0, ' + s0 + ' as ' + saTy(accTy)); c.ins('!' + s0);
        const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
        const len = arrLenReg(c, b0); c.ins('!' + b0);
        const nz = c.fresh('r'); c.ins(nz + ' = ne ' + len + ', 0'); c.ins('!' + len);
        const Ls = c.newLabel('RDS'), Lk = c.newLabel('RDK'), Lm = c.newLabel('RDM');
        c.fn.br(nz, Ls, Lk);
        c.fn.block(Ls);
        const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
        let zIdx;
        if (reverse) {
          const l2 = arrLenReg(c, b1);
          zIdx = c.fresh('r'); c.ins(zIdx + ' = sub ' + l2 + ', 1'); c.ins('!' + l2);
        } else zIdx = c.constI64(0);
        const e0 = readElemAt(c, b1, bt, zIdx); c.ins('!' + b1);
        c.ins('store ' + accSlot + '+0, ' + e0.reg + ' as ' + saTy(accTy)); c.ins('!' + e0.reg);
        if (e0.present) c.ins('!' + e0.present);
        c.fn.jmp(Lm);
        c.fn.block(Lk);
        c.fn.jmp(Lm);
        c.fn.block(Lm);
      }
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      {
        const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
        const len = arrLenReg(c, b0); c.ins('!' + b0);
        const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
        let st;
        if (reverse) {
          const sub = hasInit ? 1 : 2;
          st = c.fresh('r'); c.ins(st + ' = sub ' + lenI + ', ' + sub);
        } else {
          st = c.constI64(hasInit ? 0 : 1);
          c.ins('!' + lenI);
        }
        if (reverse) c.ins('!' + lenI);
        c.ins('store ' + iSlot + '+0, ' + st + ' as i64'); c.ins('!' + st);
      }
      const Lc = c.newLabel('RDC'), Lb = c.newLabel('RDB'), Le = c.newLabel('RDE');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as i64');
      let more;
      if (reverse) {
        more = c.fresh('r'); c.ins(more + ' = sge ' + i + ', 0');
      } else {
        const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
        const len = arrLenReg(c, b0); c.ins('!' + b0);
        const lenI = c.fresh('r'); c.ins(lenI + ' = sext ' + len + ' as i64'); c.ins('!' + len);
        more = c.fresh('r'); c.ins(more + ' = slt ' + i + ', ' + lenI); c.ins('!' + lenI);
      }
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const acc = c.fresh('r'); c.ins(acc + ' = load ' + accSlot + '+0 as ' + saTy(accTy));
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as i64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as i64');
      const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i2 + ' as f64'); c.ins('!' + i2);
      const b2 = c.fresh('r'); c.ins(b2 + ' = load ' + baseSlot + '+0 as ptr');
      const rr = callClosureValues(c, cb, '0', [{ reg: acc, ty: accTy }, elem, { reg: iF, ty: NUM }, { reg: b2, ty: bt }]);
      if (!rr || !rr.reg) throw unsupported('ARRAY_REDUCE_TYPE', mn + ' callback returned no value');
      c.ins('store ' + accSlot + '+0, ' + rr.reg + ' as ' + saTy(accTy)); c.ins('!' + rr.reg);
      if (rr.present) c.ins('!' + rr.present);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as i64');
      const nx = c.fresh('r'); c.ins(nx + ' = ' + (reverse ? 'sub' : 'add') + ' ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as i64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + cb.reg);
      const out = c.fresh('r'); c.ins(out + ' = load ' + accSlot + '+0 as ' + saTy(accTy));
      return { reg: out, ty: accTy };
    }
    case 'flat': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'flat on tuple');
      let nesting = 0; { let tt = bt; while (tt && tt.k === 'arr') { nesting++; tt = tt.elem; } }
      const maxPass = Math.max(nesting - 1, 0);
      const depthNode = e.arguments[0];
      if (!depthNode) {
        if (maxPass === 0) { const cp = arrShallowCopy(c, base); c.ins('!' + base.reg); return cp; }
        const r = flatPass(c, base); c.ins('!' + base.reg); return r;
      }
      if (depthNode.type === 'Literal' && typeof depthNode.value === 'number') {
        const d = Math.floor(depthNode.value);
        if (d <= 0 || maxPass === 0) { const cp = arrShallowCopy(c, base); c.ins('!' + base.reg); return cp; }
        let cur = base;
        const passes = Math.min(d, maxPass);
        for (let p = 0; p < passes; p++) { const nv = flatPass(c, cur); c.ins('!' + cur.reg); cur = nv; }
        return cur;
      }
      const dv = numToI64(c, genExpr(c, depthNode));
      if (maxPass === 0) { c.ins('!' + dv); const cp = arrShallowCopy(c, base); c.ins('!' + base.reg); return cp; }
      const curSlot = arrBaseSlot(c, base);
      let curTy = bt;
      for (let p = 0; p < maxPass; p++) {
        const doP = c.fresh('r'); c.ins(doP + ' = sgt ' + dv + ', ' + p);
        const Lp = c.newLabel('FLPP'), Ls = c.newLabel('FLPS'), Lm = c.newLabel('FLPM');
        c.fn.br(doP, Lp, Ls);
        c.fn.block(Lp);
        const curV = c.fresh('r'); c.ins(curV + ' = load ' + curSlot + '+0 as ptr');
        const nv = flatPass(c, { reg: curV, ty: curTy });
        c.ins('store ' + curSlot + '+0, ' + nv.reg + ' as ptr'); c.ins('!' + nv.reg);
        c.ins('!' + curV);
        c.fn.jmp(Lm);
        c.fn.block(Ls);
        c.fn.jmp(Lm);
        c.fn.block(Lm);
        curTy = nv.ty;
      }
      c.ins('!' + dv);
      const out = c.fresh('r'); c.ins(out + ' = load ' + curSlot + '+0 as ptr');
      return { reg: out, ty: curTy };
    }
    case 'flatMap': {
      if (bt.k !== 'arr') throw unsupported('ARRAY_METHOD_TUPLE', 'flatMap on tuple');
      const cb = getArrCallback(c, e, 0, [{ name: 'v', ty: elemTy, opt: false }, { name: 'i', ty: NUM, opt: false }, { name: 'a', ty: bt, opt: false }], ANY, 'ARRAY_CALLBACK');
      const retTy = cb.ty.ret;
      if (retTy.k === 'void') throw unsupported('ARRAY_FLATMAP', 'flatMap callback returns void');
      const resElemTy = retTy.k === 'arr' ? retTy.elem : retTy;
      const resTy = arrT(resElemTy);
      const arr0 = buildArray(c, [], resElemTy);
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      c.ins('store ' + resSlot + '+0, ' + arr0 + ' as ptr'); c.ins('!' + arr0);
      const baseSlot = arrBaseSlot(c, base);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('FMC'), Lb = c.newLabel('FMB'), Le = c.newLabel('FME');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const b0 = c.fresh('r'); c.ins(b0 + ' = load ' + baseSlot + '+0 as ptr');
      const len = arrLenReg(c, b0); c.ins('!' + b0);
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len); c.ins('!' + len);
      c.fn.br(more, Lb, Le);
      c.fn.block(Lb);
      const b1 = c.fresh('r'); c.ins(b1 + ' = load ' + baseSlot + '+0 as ptr');
      const i1 = c.fresh('r'); c.ins(i1 + ' = load ' + iSlot + '+0 as u64');
      const elem = readElemAt(c, b1, bt, i1); c.ins('!' + b1);
      const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
      const rr = callArrCallback(c, cb, baseSlot, bt, elem, i2);
      if (!rr || !rr.reg) throw unsupported('ARRAY_FLATMAP', 'flatMap callback returned no value');
      if (rr.ty.k === 'arr') {
        const jSlot = c.fresh('s'); c.ins(jSlot + ' = stack_alloc 8');
        c.ins('store ' + jSlot + '+0, 0 as u64');
        const Jc = c.newLabel('FMJC'), Jb = c.newLabel('FMJB'), Je = c.newLabel('FMJE');
        c.fn.jmp(Jc);
        c.fn.block(Jc);
        const jlen = arrLenReg(c, rr.reg);
        const j = c.fresh('r'); c.ins(j + ' = load ' + jSlot + '+0 as u64');
        const jmore = c.fresh('r'); c.ins(jmore + ' = ult ' + j + ', ' + jlen); c.ins('!' + jlen);
        c.fn.br(jmore, Jb, Je);
        c.fn.block(Jb);
        const j1 = c.fresh('r'); c.ins(j1 + ' = load ' + jSlot + '+0 as u64');
        const ie = readElemAt(c, rr.reg, rr.ty, j1);
        arrPushVal(c, resSlot, ie, resTy);
        const jcur = c.fresh('r'); c.ins(jcur + ' = load ' + jSlot + '+0 as u64');
        const jnx = c.fresh('r'); c.ins(jnx + ' = add ' + jcur + ', 1'); c.ins('!' + jcur);
        c.ins('store ' + jSlot + '+0, ' + jnx + ' as u64'); c.ins('!' + jnx);
        c.ins('!' + j);
        c.fn.jmp(Jc);
        c.fn.block(Je);
        c.ins('!' + j);
        c.ins('!' + rr.reg);
        if (rr.present) c.ins('!' + rr.present);
      } else {
        arrPushVal(c, resSlot, rr, resTy);
      }
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.ins('!' + i);
      c.fn.jmp(Lc);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + cb.reg);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: resTy };
    }
    case 'toString': {
      return arrMethod(c, base, 'join', { arguments: [] });
    }
    case 'entries': case 'keys': case 'values': {
      throw unsupported('ARRAY_ITERATOR', mn + '() needs the iterator protocol (not yet in the translator)');
    }
    case 'push': throw unsupported('PUSH_TARGET', 'push on non-target expression');
    default: throw unsupported('ARRAY_METHOD_' + mn, 'array method ' + mn);
  }
}
export function arrSortInPlace(c, base, cmp) {
  const bt = base.ty;
  const elemTy = bt.k === 'arr' ? bt.elem : ANY;
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 1 as u64');
  const keySlot = c.fresh('s'); c.ins(keySlot + ' = stack_alloc 8');
  const jSlot = c.fresh('s'); c.ins(jSlot + ' = stack_alloc 8');
  const Lo = c.newLabel('SOC'), Lob = c.newLabel('SOB'), Loe = c.newLabel('SOE');
  c.fn.jmp(Lo);
  c.fn.block(Lo);
  const len = c.fresh('r'); c.ins(len + ' = load ' + base.reg + '+0 as u64');
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
  c.ins('!' + len);
  c.fn.br(more, Lob, Loe);
  c.fn.block(Lob);
  const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i + ' as f64');
  const key = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: iF, ty: NUM });
  c.ins('store ' + keySlot + '+0, ' + key.reg + ' as ' + saTy(elemTy));
  c.ins('!' + key.reg);
  if (key.present) c.ins('!' + key.present);
  const jm = c.fresh('r'); c.ins(jm + ' = sub ' + i + ', 1');
  c.ins('store ' + jSlot + '+0, ' + jm + ' as i64');
  c.ins('!' + jm);
  c.ins('!' + i);
  const Li = c.newLabel('SIC'), Lib = c.newLabel('SIB'), Lie = c.newLabel('SIE'), Lie0 = c.newLabel('SIE0');
  c.fn.jmp(Li);
  c.fn.block(Li);
  const j = c.fresh('r'); c.ins(j + ' = load ' + jSlot + '+0 as i64');
  const jge = c.fresh('r'); c.ins(jge + ' = sge ' + j + ', 0');
  c.fn.br(jge, Lib, Lie0);
  c.fn.block(Lie0);
  c.ins('!' + j);
  c.fn.jmp(Lie);
  c.fn.block(Lib);
  const jF = c.fresh('r'); c.ins(jF + ' = sitofp ' + j + ' as f64');
  const ej = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: jF, ty: NUM });
  const kv = c.fresh('r'); c.ins(kv + ' = load ' + keySlot + '+0 as ' + saTy(elemTy));
  const rr = callClosureValues(c, cmp, '0', [ej, { reg: kv, ty: elemTy }]);
  const gt = c.fresh('r'); c.ins(gt + ' = fcmp_gt ' + rr.reg + ', 0.0');
  c.ins('!' + rr.reg);
  const Lsh = c.newLabel('SSH'), Lbrk = c.newLabel('SBR');
  c.fn.br(gt, Lsh, Lbrk);
  c.fn.block(Lsh);
  c.ins('!' + j);
  const jv = c.fresh('r'); c.ins(jv + ' = load ' + jSlot + '+0 as i64');
  const jF2 = c.fresh('r'); c.ins(jF2 + ' = sitofp ' + jv + ' as f64');
  const ejv = arrIndexRead(c, { reg: base.reg, ty: bt }, bt, { reg: jF2, ty: NUM });
  const jp1 = c.fresh('r'); c.ins(jp1 + ' = add ' + jv + ', 1');
  c.ins('!' + jv);
  const jp1F = c.fresh('r'); c.ins(jp1F + ' = sitofp ' + jp1 + ' as f64');
  c.ins('!' + jp1);
  arrIndexWrite(c, { reg: base.reg, ty: bt }, bt, { reg: jp1F, ty: NUM }, ejv);
  const jv2 = c.fresh('r'); c.ins(jv2 + ' = load ' + jSlot + '+0 as i64');
  const jd = c.fresh('r'); c.ins(jd + ' = sub ' + jv2 + ', 1');
  c.ins('!' + jv2);
  c.ins('store ' + jSlot + '+0, ' + jd + ' as i64');
  c.ins('!' + jd);
  c.fn.jmp(Li);
  c.fn.block(Lbrk);
  c.ins('!' + j);
  c.fn.jmp(Lie);
  c.fn.block(Lie);
  const jv3 = c.fresh('r'); c.ins(jv3 + ' = load ' + jSlot + '+0 as i64');
  const jp = c.fresh('r'); c.ins(jp + ' = add ' + jv3 + ', 1');
  c.ins('!' + jv3);
  const jpF = c.fresh('r'); c.ins(jpF + ' = sitofp ' + jp + ' as f64');
  c.ins('!' + jp);
  const kv2 = c.fresh('r'); c.ins(kv2 + ' = load ' + keySlot + '+0 as ' + saTy(elemTy));
  arrIndexWrite(c, { reg: base.reg, ty: bt }, bt, { reg: jpF, ty: NUM }, { reg: kv2, ty: elemTy });
  const ic = c.fresh('r'); c.ins(ic + ' = load ' + iSlot + '+0 as u64');
  const inx = c.fresh('r'); c.ins(inx + ' = add ' + ic + ', 1');
  c.ins('!' + ic);
  c.ins('store ' + iSlot + '+0, ' + inx + ' as u64');
  c.ins('!' + inx);
  c.fn.jmp(Lo);
  c.fn.block(Loe);
  c.ins('!' + i);
}
export function arrPush(c, e, arrTy) {
  const t = resolveTarget(c, e.callee.object);
  const curSlot = c.fresh('s'); c.ins(curSlot + ' = stack_alloc 8');
  const v0 = t.read();
  c.ins('store ' + curSlot + '+0, ' + v0.reg + ' as ptr');
  c.ins('!' + v0.reg);
  for (const a of e.arguments) {
    const item = genExpr(c, a);
    const len = c.fresh('r'); const cur0 = c.fresh('r');
    c.ins(cur0 + ' = load ' + curSlot + '+0 as ptr');
    c.ins(len + ' = load ' + cur0 + '+0 as u64');
    const cap = c.fresh('r'); c.ins(cap + ' = load ' + cur0 + '+8 as u64');
    const full = c.fresh('r'); c.ins(full + ' = eq ' + len + ', ' + cap);
    c.ins('!' + cap);
    const Lg = c.newLabel('PG'), Lm = c.newLabel('PM'), Lm0 = c.newLabel('PM0');
    c.fn.br(full, Lg, Lm0);
    c.fn.block(Lm0);
    c.ins('!' + cur0);
    c.fn.jmp(Lm);
    c.fn.block(Lg);
    const grown = c.fresh('r');
    c.ins(grown + ' = call @__ts_arr_grow(' + cur0 + ')');
    c.ins('!' + cur0);
    t.write({ reg: grown, ty: arrTy });
    const cur1 = t.read();
    c.ins('store ' + curSlot + '+0, ' + cur1.reg + ' as ptr');
    c.ins('!' + cur1.reg);
    c.fn.jmp(Lm);
    c.fn.block(Lm);
    const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
    const lenF = c.fresh('r'); c.ins(lenF + ' = sitofp ' + len + ' as f64');
    c.ins('!' + len);
    arrIndexWrite(c, { reg: cur, ty: arrTy }, arrTy, { reg: lenF, ty: NUM }, item);
    c.ins('!' + cur);
  }
  if (t.baseReg) c.ins('!' + t.baseReg);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + curSlot + '+0 as ptr');
  const len = c.fresh('r'); c.ins(len + ' = load ' + cur + '+0 as u64');
  c.ins('!' + cur);
  const f = c.fresh('r'); c.ins(f + ' = sitofp ' + len + ' as f64');
  c.ins('!' + len);
  return { reg: f, ty: NUM };
}
export function objectCall(c, mn, e) {
  if (mn === 'keys' || mn === 'getOwnPropertyNames') {
    const v = genExpr(c, e.arguments[0]);
    let fields = null;
    if (v.ty.k === 'obj') fields = v.ty.fields.filter(f => f.symId == null);
    else if (v.ty.k === 'cls') { const ci = findClass(c.fc, v.ty.name); fields = classLayout(ci).fields; }
    if (!fields) throw unsupported('OBJECT_KEYS_DYNAMIC', 'Object.keys on ' + v.ty.k);
    if (!fields.some(f => f.opt)) {
      if (v.reg) c.ins('!' + v.reg);
      const elems = fields.map(f => c.litStr(f.name));
      const arr = buildArray(c, elems, STR);
      return { reg: arr, ty: arrT(STR) };
    }
    // presence-aware: count present fields, allocate, then fill
    const cntSlot = c.fresh('s'); c.ins(cntSlot + ' = stack_alloc 8');
    c.ins('store ' + cntSlot + '+0, 0 as u64');
    fields.forEach((f, fi) => {
      if (!f.opt) {
        const cur = c.fresh('r'); c.ins(cur + ' = load ' + cntSlot + '+0 as u64');
        const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
        c.ins('store ' + cntSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
        return;
      }
      const off = fieldOffset(v.ty.k === 'obj' ? v.ty.fields : fields, v.ty.k === 'obj' ? v.ty.fields.indexOf(f) : fi);
      const has = c.fresh('r'); c.ins(has + ' = load ' + v.reg + '+' + (off + 8) + ' as i64');
      const ne = c.fresh('r'); c.ins(ne + ' = ne ' + has + ', 0'); c.ins('!' + has);
      const Linc = c.newLabel('KINC'), Lskip = c.newLabel('KSKIP'), LskipT = c.newLabel('KSKIPT');
      c.fn.br(ne, Linc, LskipT);
      c.fn.block(Linc);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + cntSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + cntSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      c.fn.jmp(Lskip);
      c.fn.block(LskipT);
      c.fn.jmp(Lskip);
      c.fn.block(Lskip);
    });
    const n = c.fresh('r'); c.ins(n + ' = load ' + cntSlot + '+0 as u64');
    const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + n + ', 8');
    const total = c.fresh('r'); c.ins(total + ' = add ' + bytes + ', 16'); c.ins('!' + bytes);
    const buf = c.fresh('r'); c.ins(buf + ' = alloc ' + total); c.ins('!' + total);
    c.ins('store ' + buf + '+0, ' + n + ' as u64');
    c.ins('store ' + buf + '+8, ' + n + ' as u64');
    c.ins('!' + n);
    const idxSlot = c.fresh('s'); c.ins(idxSlot + ' = stack_alloc 8');
    c.ins('store ' + idxSlot + '+0, 0 as u64');
    fields.forEach((f, fi) => {
      const storeOne = () => {
        const nm = c.litStr(f.name);
        const ix = c.fresh('r'); c.ins(ix + ' = load ' + idxSlot + '+0 as u64');
        const eo = c.fresh('r'); c.ins(eo + ' = mul ' + ix + ', 8');
        const ep = c.fresh('r'); c.ins(ep + ' = ptr_add ' + buf + ', ' + eo); c.ins('!' + eo);
        c.ins('store ' + ep + '+16, ' + nm.reg + ' as ptr');
        c.ins('!' + nm.reg); c.ins('!' + ep);
        const nx = c.fresh('r'); c.ins(nx + ' = add ' + ix + ', 1'); c.ins('!' + ix);
        c.ins('store ' + idxSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
      };
      if (!f.opt) { storeOne(); return; }
      const off = fieldOffset(v.ty.k === 'obj' ? v.ty.fields : fields, v.ty.k === 'obj' ? v.ty.fields.indexOf(f) : fi);
      const has = c.fresh('r'); c.ins(has + ' = load ' + v.reg + '+' + (off + 8) + ' as i64');
      const ne = c.fresh('r'); c.ins(ne + ' = ne ' + has + ', 0'); c.ins('!' + has);
      const Linc = c.newLabel('KPUT'), Lskip = c.newLabel('KSKP'), LskipT = c.newLabel('KSKPT');
      c.fn.br(ne, Linc, LskipT);
      c.fn.block(Linc);
      storeOne();
      c.fn.jmp(Lskip);
      c.fn.block(LskipT);
      c.fn.jmp(Lskip);
      c.fn.block(Lskip);
    });
    if (v.reg) c.ins('!' + v.reg);
    return { reg: buf, ty: arrT(STR) };
  }
  if (mn === 'assign') {
    const target = genExpr(c, e.arguments[0]);
    const fields = [];
    const srcs = []; // {reg, fields, isFnValue}
    if (target.ty.k === 'fn') { fields.push({ name: '__call', ty: target.ty, opt: false }); srcs.push({ reg: target.reg, fields: [{ name: '__call', ty: target.ty }], direct: true }); }
    else if (target.ty.k === 'obj') { for (const f of target.ty.fields) fields.push({ ...f }); srcs.push({ reg: target.reg, fields: target.ty.fields }); }
    else throw unsupported('OBJECT_ASSIGN_TARGET', 'Object.assign target ' + target.ty.k);
    for (let i = 1; i < e.arguments.length; i++) {
      const sv = genExpr(c, e.arguments[i]);
      if (sv.ty.k !== 'obj') throw unsupported('OBJECT_ASSIGN_SOURCE', 'Object.assign source ' + sv.ty.k);
      for (const f of sv.ty.fields) {
        const ex = fields.find(x => x.name === f.name && x.symId === f.symId);
        if (!ex) fields.push({ ...f });
      }
      srcs.push({ reg: sv.reg, fields: sv.ty.fields });
    }
    const outTy = objT(fields);
    const obj = c.fresh('r');
    c.ins(obj + ' = alloc ' + Math.max(8, fieldsSize(fields)));
    fields.forEach((f, fi) => {
      // last source containing the field wins
      let src = null;
      for (const s of srcs) if (s.fields.some(x => x.name === f.name && x.symId === f.symId)) src = s;
      const sfi = src.fields.findIndex(x => x.name === f.name && x.symId === f.symId);
      const off = fieldOffset(fields, fi);
      if (src.direct) {
        c.ins('store ' + obj + '+' + off + ', ' + src.reg + ' as ptr');
      } else {
        const soff = fieldOffset(src.fields, sfi);
        const val = c.fresh('r');
        c.ins(val + ' = load ' + src.reg + '+' + soff + ' as ' + saTy(fieldInner(f)));
        c.ins('store ' + obj + '+' + off + ', ' + val + ' as ' + saTy(fieldInner(f)));
        c.ins('!' + val);
        if (fieldIsOpt(f)) {
          const p = c.fresh('r');
          c.ins(p + ' = load ' + src.reg + '+' + (soff + 8) + ' as i64');
          c.ins('store ' + obj + '+' + (off + 8) + ', ' + p + ' as i64');
          c.ins('!' + p);
        }
      }
    });
    for (const s of srcs) c.ins('!' + s.reg);
    return { reg: obj, ty: outTy };
  }
  if (mn === 'values' || mn === 'entries') {
    const v = genExpr(c, e.arguments[0]);
    let allFields = null, baseOff = 0;
    if (v.ty.k === 'obj') allFields = v.ty.fields;
    else if (v.ty.k === 'cls') { const ci = findClass(c.fc, v.ty.name); allFields = classLayout(ci).fields; baseOff = 8; }
    if (!allFields) throw unsupported(mn === 'values' ? 'OBJECT_VALUES_DYNAMIC' : 'OBJECT_ENTRIES_DYNAMIC', 'Object.' + mn + ' on ' + v.ty.k);
    const fields = allFields.filter(f => f.symId == null);
    const offOf = (f) => baseOff + fieldOffset(allFields, allFields.indexOf(f));
    const tys = [];
    for (const f of fields) { const ft = fieldInner(f); if (!tys.some(x => typeKey(x) === typeKey(ft))) tys.push(ft); }
    const valTy = !tys.length ? ANY : tys.length === 1 ? tys[0] : unionT(tys);
    const elemTy = mn === 'values' ? valTy : tupT([STR, valTy]);
    const loadElem = (f) => {
      const raw = c.fresh('r');
      c.ins(raw + ' = load ' + v.reg + '+' + offOf(f) + ' as ' + saTy(fieldInner(f)));
      const cv = c.coerce({ reg: raw, ty: fieldInner(f) }, valTy);
      if (mn === 'values') return cv;
      const blk = c.fresh('r');
      c.ins(blk + ' = alloc 16');
      const nm = c.litStr(f.name);
      c.ins('store ' + blk + '+0, ' + nm.reg + ' as ptr');
      c.ins('!' + nm.reg);
      c.ins('store ' + blk + '+8, ' + cv.reg + ' as ' + saTy(valTy));
      c.ins('!' + cv.reg);
      return { reg: blk, ty: elemTy };
    };
    if (!fields.some(f => fieldIsOpt(f))) {
      const elems = fields.map(loadElem);
      const arr = buildArray(c, elems, elemTy);
      if (v.reg) c.ins('!' + v.reg);
      return { reg: arr, ty: arrT(elemTy) };
    }
    // presence-aware: count present fields, allocate, then fill
    const cntSlot = c.fresh('s'); c.ins(cntSlot + ' = stack_alloc 8');
    c.ins('store ' + cntSlot + '+0, 0 as u64');
    const bump = () => {
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + cntSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
      c.ins('store ' + cntSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
    };
    const withPresent = (f, body) => {
      if (!fieldIsOpt(f)) { body(); return; }
      const has = c.fresh('r'); c.ins(has + ' = load ' + v.reg + '+' + (offOf(f) + 8) + ' as i64');
      const ne = c.fresh('r'); c.ins(ne + ' = ne ' + has + ', 0'); c.ins('!' + has);
      const Lin = c.newLabel('VIN'), Lout = c.newLabel('VOUT'), LoutT = c.newLabel('VOUTT');
      c.fn.br(ne, Lin, LoutT);
      c.fn.block(Lin);
      body();
      c.fn.jmp(Lout);
      c.fn.block(LoutT);
      c.fn.jmp(Lout);
      c.fn.block(Lout);
    };
    fields.forEach(f => withPresent(f, bump));
    const n = c.fresh('r'); c.ins(n + ' = load ' + cntSlot + '+0 as u64');
    const bytes = c.fresh('r'); c.ins(bytes + ' = mul ' + n + ', 8');
    const total = c.fresh('r'); c.ins(total + ' = add ' + bytes + ', 16'); c.ins('!' + bytes);
    const buf = c.fresh('r'); c.ins(buf + ' = alloc ' + total); c.ins('!' + total);
    c.ins('store ' + buf + '+0, ' + n + ' as u64');
    c.ins('store ' + buf + '+8, ' + n + ' as u64');
    c.ins('!' + n);
    const idxSlot = c.fresh('s'); c.ins(idxSlot + ' = stack_alloc 8');
    c.ins('store ' + idxSlot + '+0, 0 as u64');
    fields.forEach(f => withPresent(f, () => {
      const ev = loadElem(f);
      const ix = c.fresh('r'); c.ins(ix + ' = load ' + idxSlot + '+0 as u64');
      const eo = c.fresh('r'); c.ins(eo + ' = mul ' + ix + ', 8');
      const ep = c.fresh('r'); c.ins(ep + ' = ptr_add ' + buf + ', ' + eo); c.ins('!' + eo);
      c.ins('store ' + ep + '+16, ' + ev.reg + ' as ' + saTy(elemTy));
      c.ins('!' + ev.reg); c.ins('!' + ep);
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + ix + ', 1'); c.ins('!' + ix);
      c.ins('store ' + idxSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
    }));
    if (v.reg) c.ins('!' + v.reg);
    return { reg: buf, ty: arrT(elemTy) };
  }
  if (mn === 'freeze') {
    // static model has no runtime freeze bit: identity return, and later
    // writes are NOT blocked (registered divergence)
    const v = genExpr(c, e.arguments[0]);
    return v;
  }
  if (mn === 'hasOwn') {
    const v = genExpr(c, e.arguments[0]);
    let fields = null, baseOff = 0;
    if (v.ty.k === 'obj') fields = v.ty.fields;
    else if (v.ty.k === 'cls') { const ci = findClass(c.fc, v.ty.name); fields = classLayout(ci).fields; baseOff = 8; }
    if (!fields) throw unsupported('OBJECT_HASOWN_DYNAMIC', 'Object.hasOwn on ' + v.ty.k);
    return objHasOwn(c, v, fields, baseOff, e.arguments[1]);
  }
  if (mn === 'create') {
    const proto = e.arguments[0];
    if (e.arguments.length > 1) throw unsupported('OBJECT_CREATE_PROPS', 'Object.create with a properties object (descriptor form)');
    if (!proto || (proto.type === 'Literal' && proto.value === null)) {
      const obj = c.fresh('r');
      c.ins(obj + ' = alloc 8');
      return { reg: obj, ty: objT([]) };
    }
    throw unsupported('OBJECT_CREATE_PROTO', 'Object.create with a prototype (no prototype chain in the static model)');
  }
  if (mn === 'fromEntries') {
    const a = e.arguments[0];
    if (!a || a.type !== 'ArrayExpression') throw unsupported('OBJECT_FROM_ENTRIES_DYNAMIC', 'Object.fromEntries of a non-literal iterable');
    const byName = new Map();
    for (const el of a.elements) {
      if (!el || el.type !== 'ArrayExpression' || el.elements.length !== 2) throw unsupported('OBJECT_FROM_ENTRIES_DYNAMIC', 'Object.fromEntries entry is not a literal pair');
      const k = el.elements[0];
      if (!k || k.type !== 'Literal' || typeof k.value !== 'string') throw unsupported('OBJECT_FROM_ENTRIES_DYNAMIC', 'Object.fromEntries with a non-literal key');
      const vv = genExpr(c, el.elements[1]);
      if (byName.has(k.value)) c.dropV(byName.get(k.value));
      byName.set(k.value, vv);
    }
    const fields = [...byName.entries()].map(([name, vv]) => ({ name, ty: vv.ty, opt: false }));
    const obj = c.fresh('r');
    c.ins(obj + ' = alloc ' + Math.max(8, fieldsSize(fields)));
    fields.forEach((f, fi) => {
      const vv = byName.get(f.name);
      const off = fieldOffset(fields, fi);
      c.ins('store ' + obj + '+' + off + ', ' + vv.reg + ' as ' + saTy(f.ty));
      c.ins('!' + vv.reg);
      if (vv.present) c.ins('!' + vv.present);
    });
    return { reg: obj, ty: objT(fields) };
  }
  throw unsupported('OBJECT_' + mn, 'Object.' + mn);
}
export function jsonCall(c, mn, e) {
  if (mn === 'parse') {
    const a = e.arguments[0];
    let text = null;
    if (a.type === 'Literal' && typeof a.value === 'string') text = a.value;
    else if (a.type === 'TemplateLiteral' && !a.expressions.length) text = a.quasis.map(q => q.value.cooked || '').join('');
    if (text === null) throw unsupported('JSON_PARSE_DYNAMIC', 'JSON.parse of non-literal (needs runtime parser)');
    let js;
    try { js = JSON.parse(text); } catch (err) { throw new Reject('UNSUPPORTED_JSON_PARSE', 'invalid JSON literal'); }
    return genJSValue(c, js);
  }
  if (mn === 'stringify') {
    const v = e.arguments.length ? genExpr(c, e.arguments[0]) : { reg: null, ty: UNDEF };
    const stk = c.fresh('s'); c.ins(stk + ' = stack_alloc 2048');
    const dSlot = c.fresh('s'); c.ins(dSlot + ' = stack_alloc 8');
    c.ins('store ' + dSlot + '+0, 0 as u64');
    return jsonStrValue(c, v, { stk, dSlot }, 'top');
  }
  throw unsupported('JSON_' + mn, 'JSON.' + mn);
}
export function jsonStaticOmitTy(ty) {
  switch (ty.k) {
    case 'undef': case 'void': case 'fn': case 'sym': return true;
    case 'opt': return jsonStaticOmitTy(ty.inner);
    case 'lit': return jsonStaticOmitTy(ty.base);
    default: return false;
  }
}
export function jsonDynamicOmitTy(ty) {
  if (jsonStaticOmitTy(ty)) return false;
  switch (ty.k) {
    case 'opt': return true;
    case 'union': return ty.opts.some(o => jsonStaticOmitTy(o));
    case 'lit': return jsonDynamicOmitTy(ty.base);
    default: return false;
  }
}
export function jsonOmitCond(c, v) {
  // i64 reg: 1 = include the field, 0 = omit it; null = never omits.
  // Uses but does not consume v.reg / v.present.
  if (v.ty.k === 'opt') {
    const inner = jsonOmitCond(c, { reg: v.reg, ty: v.ty.inner });
    const p = c.fresh('r'); c.ins(p + ' = ne ' + v.present + ', 0');
    const pz = c.fresh('r'); c.ins(pz + ' = zext ' + p + ' as i64'); c.ins('!' + p);
    if (inner === null) return pz;
    const a = c.fresh('r'); c.ins(a + ' = and ' + pz + ', ' + inner);
    c.ins('!' + pz); c.ins('!' + inner);
    return a;
  }
  if (v.ty.k === 'union') {
    const omitIdx = v.ty.opts.map((o, i) => jsonStaticOmitTy(o) ? i : -1).filter(i => i >= 0);
    if (!omitIdx.length) return null;
    const tag = c.fresh('r'); c.ins(tag + ' = load ' + v.reg + '+0 as i64');
    const accSlot = c.fresh('s'); c.ins(accSlot + ' = stack_alloc 8');
    c.ins('store ' + accSlot + '+0, 0 as i64');
    for (const idx of omitIdx) {
      const eq = c.fresh('r'); c.ins(eq + ' = eq ' + tag + ', ' + idx);
      const z = c.fresh('r'); c.ins(z + ' = zext ' + eq + ' as i64'); c.ins('!' + eq);
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + accSlot + '+0 as i64');
      const nx = c.fresh('r'); c.ins(nx + ' = or ' + cur + ', ' + z); c.ins('!' + cur); c.ins('!' + z);
      c.ins('store ' + accSlot + '+0, ' + nx + ' as i64'); c.ins('!' + nx);
    }
    c.ins('!' + tag);
    const acc = c.fresh('r'); c.ins(acc + ' = load ' + accSlot + '+0 as i64');
    const nz = c.fresh('r'); c.ins(nz + ' = eq ' + acc + ', 0'); c.ins('!' + acc);
    const r = c.fresh('r'); c.ins(r + ' = zext ' + nz + ' as i64'); c.ins('!' + nz);
    return r;
  }
  if (v.ty.k === 'lit') return jsonOmitCond(c, { reg: v.reg, ty: v.ty.base, present: v.present });
  return null;
}
export function jsonEnter(c, st, ptrReg) {
  const d = c.fresh('r'); c.ins(d + ' = load ' + st.dSlot + '+0 as u64');
  const full = c.fresh('r'); c.ins(full + ' = uge ' + d + ', 256');
  const Lok = c.newLabel('JEOK'), Lfull = c.newLabel('JEFULL'), LokT = c.newLabel('JEOKT');
  c.fn.br(full, Lfull, LokT);
  c.fn.block(Lfull);
  c.ins('panic(66011)');
  c.fn.block(LokT);
  c.fn.jmp(Lok);
  c.fn.block(Lok);
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 0 as u64');
  const Lc = c.newLabel('JEC'), Lb = c.newLabel('JEB'), Le = c.newLabel('JEE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const done = c.fresh('r'); c.ins(done + ' = uge ' + i + ', ' + d);
  c.fn.br(done, Le, Lb);
  c.fn.block(Lb);
  const eo = c.fresh('r'); c.ins(eo + ' = mul ' + i + ', 8');
  const ep = c.fresh('r'); c.ins(ep + ' = ptr_add ' + st.stk + ', ' + eo); c.ins('!' + eo);
  const pv = c.fresh('r'); c.ins(pv + ' = load ' + ep + '+0 as ptr'); c.ins('!' + ep);
  const same = c.fresh('r'); c.ins(same + ' = eq ' + pv + ', ' + ptrReg); c.ins('!' + pv);
  const Lcyc = c.newLabel('JECYC'), Lnext = c.newLabel('JENEXT'), LnextT = c.newLabel('JENEXTT');
  c.fn.br(same, Lcyc, LnextT);
  c.fn.block(Lcyc);
  c.ins('panic(66010)');
  c.fn.block(LnextT);
  c.fn.jmp(Lnext);
  c.fn.block(Lnext);
  const ni = c.fresh('r'); c.ins(ni + ' = add ' + i + ', 1'); c.ins('!' + i);
  c.ins('store ' + iSlot + '+0, ' + ni + ' as u64'); c.ins('!' + ni);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
  const eo2 = c.fresh('r'); c.ins(eo2 + ' = mul ' + d + ', 8');
  const ep2 = c.fresh('r'); c.ins(ep2 + ' = ptr_add ' + st.stk + ', ' + eo2); c.ins('!' + eo2);
  c.ins('store ' + ep2 + '+0, ' + ptrReg + ' as ptr'); c.ins('!' + ep2);
  const nd = c.fresh('r'); c.ins(nd + ' = add ' + d + ', 1'); c.ins('!' + d);
  c.ins('store ' + st.dSlot + '+0, ' + nd + ' as u64'); c.ins('!' + nd);
}
export function jsonExit(c, st) {
  const d = c.fresh('r'); c.ins(d + ' = load ' + st.dSlot + '+0 as u64');
  const nd = c.fresh('r'); c.ins(nd + ' = sub ' + d + ', 1'); c.ins('!' + d);
  c.ins('store ' + st.dSlot + '+0, ' + nd + ' as u64'); c.ins('!' + nd);
}
export function jsonStrValue(c, v, st, ctx, d) {
  d = d || 0;
  if (d > 64) {
    // static unrolling cap for recursive types: loud runtime failure
    // (a genuine cycle trips the 66010 pointer-stack check long before)
    if (v.reg) c.ins('!' + v.reg);
    if (v.present) c.ins('!' + v.present);
    const p = c.fresh('r');
    c.ins(p + ' = call @__ts_json_too_deep()');
    return { reg: p, ty: STR };
  }
  const ty = v.ty;
  switch (ty.k) {
    case 'undef': case 'void': case 'fn': case 'sym':
      if (v.reg) c.ins('!' + v.reg);
      if (ctx === 'field') return { omit: true };
      if (ctx === 'elem') return c.litStr('null');
      throw unsupported('JSON_STRINGIFY_UNDEFINED', 'JSON.stringify of ' + ty.k + ' (JS returns undefined, not a string)');
    case 'null':
      if (v.reg) c.ins('!' + v.reg);
      return c.litStr('null');
    case 'bool': {
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const Lt = c.newLabel('JBT'), Lf = c.newLabel('JBF'), Le = c.newLabel('JBE');
      c.fn.br(v.reg, Lt, Lf);
      c.fn.block(Lt);
      const t = c.litStr('true');
      c.ins('store ' + resSlot + '+0, ' + t.reg + ' as ptr'); c.ins('!' + t.reg);
      c.fn.jmp(Le);
      c.fn.block(Lf);
      const f = c.litStr('false');
      c.ins('store ' + resSlot + '+0, ' + f.reg + ' as ptr'); c.ins('!' + f.reg);
      c.fn.jmp(Le);
      c.fn.block(Le);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    case 'num': case 'enum': {
      let fr = v.reg;
      if (ty.k === 'enum') { const f2 = c.fresh('r'); c.ins(f2 + ' = sitofp ' + v.reg + ' as f64'); c.ins('!' + v.reg); fr = f2; }
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_json_num(' + fr + ')');
      c.ins('!' + fr);
      return { reg: r, ty: STR };
    }
    case 'str': {
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_json_quote(' + v.reg + ')');
      c.ins('!' + v.reg);
      return { reg: r, ty: STR };
    }
    case 'date': {
      const iso = c.fresh('r');
      c.ins(iso + ' = call @__ts_date_iso(' + v.reg + ')');
      c.ins('!' + v.reg);
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_json_quote(' + iso + ')');
      c.ins('!' + iso);
      return { reg: r, ty: STR };
    }
    case 'lit':
      return jsonStrValue(c, { reg: v.reg, ty: ty.base, present: v.present }, st, ctx, d);
    case 'opt': {
      // array elements of opt type carry no presence flag (reads fabricate
      // present=1): stringify the inner value directly
      if (!v.present) return jsonStrValue(c, { reg: v.reg, ty: ty.inner }, st, ctx, d + 1);
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const has = c.fresh('r'); c.ins(has + ' = ne ' + v.present + ', 0');
      c.ins('!' + v.present);
      const Lt = c.newLabel('JOT'), Lf = c.newLabel('JOF'), Le = c.newLabel('JOE');
      c.fn.br(has, Lt, Lf);
      c.fn.block(Lt);
      const inner = jsonStrValue(c, { reg: v.reg, ty: ty.inner }, st, ctx, d + 1);
      if (inner.omit) { const ph = c.litStr('null'); c.ins('store ' + resSlot + '+0, ' + ph.reg + ' as ptr'); c.ins('!' + ph.reg); }
      else { c.ins('store ' + resSlot + '+0, ' + inner.reg + ' as ptr'); c.ins('!' + inner.reg); }
      c.fn.jmp(Le);
      c.fn.block(Lf);
      if (v.reg) c.ins('!' + v.reg);
      if (ctx === 'top') { c.ins('panic(66012)'); }
      else { const ph = c.litStr('null'); c.ins('store ' + resSlot + '+0, ' + ph.reg + ' as ptr'); c.ins('!' + ph.reg); c.fn.jmp(Le); }
      c.fn.block(Le);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    case 'arr': case 'tup': {
      if (ty.k === 'arr' && ty.elem.k === 'any') {
        // untyped elements cannot be dispatched statically: an empty array
        // is exactly "[]", anything else fails loudly
        const len = c.fresh('r'); c.ins(len + ' = load ' + v.reg + '+0 as u64');
        const nz = c.fresh('r'); c.ins(nz + ' = ne ' + len + ', 0'); c.ins('!' + len);
        const Lok = c.newLabel('JAOK'), Lbad = c.newLabel('JABAD');
        c.fn.br(nz, Lbad, Lok);
        c.fn.block(Lbad);
        if (v.reg) c.ins('!' + v.reg);
        c.ins('panic(66014)');
        c.fn.block(Lok);
        if (v.reg) c.ins('!' + v.reg);
        if (v.present) c.ins('!' + v.present);
        return c.litStr('[]');
      }
      jsonEnter(c, st, v.reg);
      const accSlot = c.fresh('s'); c.ins(accSlot + ' = stack_alloc 8');
      const open = c.litStr('[');
      c.ins('store ' + accSlot + '+0, ' + open.reg + ' as ptr'); c.ins('!' + open.reg);
      const firstSlot = c.fresh('s'); c.ins(firstSlot + ' = stack_alloc 8');
      c.ins('store ' + firstSlot + '+0, 1 as i64');
      const appendStr = (sReg) => {
        const cur = c.fresh('r'); c.ins(cur + ' = load ' + accSlot + '+0 as ptr');
        const nx = c.fresh('r'); c.ins(nx + ' = call @__ts_str_concat(' + cur + ', ' + sReg + ')');
        c.ins('!' + cur); c.ins('!' + sReg);
        c.ins('store ' + accSlot + '+0, ' + nx + ' as ptr'); c.ins('!' + nx);
      };
      const appendSep = () => {
        const f = c.fresh('r'); c.ins(f + ' = load ' + firstSlot + '+0 as i64');
        const isF = c.fresh('r'); c.ins(isF + ' = eq ' + f + ', 1'); c.ins('!' + f);
        const L1 = c.newLabel('JSF'), L2 = c.newLabel('JSR'), L3 = c.newLabel('JSD');
        c.fn.br(isF, L1, L2);
        c.fn.block(L1);
        c.ins('store ' + firstSlot + '+0, 0 as i64');
        c.fn.jmp(L3);
        c.fn.block(L2);
        appendStr(c.litStr(',').reg);
        c.ins('store ' + firstSlot + '+0, 0 as i64');
        c.fn.jmp(L3);
        c.fn.block(L3);
      };
      if (ty.k === 'tup') {
        ty.elems.forEach((et, i) => {
          const ev = c.fresh('r');
          c.ins(ev + ' = load ' + v.reg + '+' + (i * 8) + ' as ' + saTy(et));
          const s = jsonStrValue(c, { reg: ev, ty: et }, st, 'elem', d + 1);
          appendSep();
          appendStr(s.reg);
        });
      } else {
        const len = c.fresh('r'); c.ins(len + ' = load ' + v.reg + '+0 as u64');
        const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
        c.ins('store ' + iSlot + '+0, 0 as u64');
        const Lc = c.newLabel('JAC'), Lb = c.newLabel('JAB'), Le = c.newLabel('JAE');
        c.fn.jmp(Lc);
        c.fn.block(Lc);
        const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
        const done = c.fresh('r'); c.ins(done + ' = uge ' + i + ', ' + len);
        c.fn.br(done, Le, Lb);
        c.fn.block(Lb);
        const eo = c.fresh('r'); c.ins(eo + ' = mul ' + i + ', 8');
        const ep = c.fresh('r'); c.ins(ep + ' = ptr_add ' + v.reg + ', ' + eo); c.ins('!' + eo);
        const ev = c.fresh('r'); c.ins(ev + ' = load ' + ep + '+16 as ' + saTy(ty.elem)); c.ins('!' + ep);
        const s = jsonStrValue(c, { reg: ev, ty: ty.elem }, st, 'elem', d + 1);
        appendSep();
        appendStr(s.reg);
        const ni = c.fresh('r'); c.ins(ni + ' = add ' + i + ', 1'); c.ins('!' + i);
        c.ins('store ' + iSlot + '+0, ' + ni + ' as u64'); c.ins('!' + ni);
        c.fn.jmp(Lc);
        c.fn.block(Le);
        c.ins('!' + i);
        c.ins('!' + len);
      }
      appendStr(c.litStr(']').reg);
      jsonExit(c, st);
      if (v.reg) c.ins('!' + v.reg);
      if (v.present) c.ins('!' + v.present);
      const out = c.fresh('r'); c.ins(out + ' = load ' + accSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    case 'obj': case 'cls': {
      let fields, baseOff = 0;
      if (ty.k === 'obj') fields = ty.fields;
      else { const ci = findClass(c.fc, ty.name); fields = classLayout(ci).fields; baseOff = 8; }
      jsonEnter(c, st, v.reg);
      const accSlot = c.fresh('s'); c.ins(accSlot + ' = stack_alloc 8');
      const open = c.litStr('{');
      c.ins('store ' + accSlot + '+0, ' + open.reg + ' as ptr'); c.ins('!' + open.reg);
      const firstSlot = c.fresh('s'); c.ins(firstSlot + ' = stack_alloc 8');
      c.ins('store ' + firstSlot + '+0, 1 as i64');
      const appendStr = (sReg) => {
        const cur = c.fresh('r'); c.ins(cur + ' = load ' + accSlot + '+0 as ptr');
        const nx = c.fresh('r'); c.ins(nx + ' = call @__ts_str_concat(' + cur + ', ' + sReg + ')');
        c.ins('!' + cur); c.ins('!' + sReg);
        c.ins('store ' + accSlot + '+0, ' + nx + ' as ptr'); c.ins('!' + nx);
      };
      const appendSep = () => {
        const f = c.fresh('r'); c.ins(f + ' = load ' + firstSlot + '+0 as i64');
        const isF = c.fresh('r'); c.ins(isF + ' = eq ' + f + ', 1'); c.ins('!' + f);
        const L1 = c.newLabel('JOF2'), L2 = c.newLabel('JOR2'), L3 = c.newLabel('JOD2');
        c.fn.br(isF, L1, L2);
        c.fn.block(L1);
        c.ins('store ' + firstSlot + '+0, 0 as i64');
        c.fn.jmp(L3);
        c.fn.block(L2);
        appendStr(c.litStr(',').reg);
        c.ins('store ' + firstSlot + '+0, 0 as i64');
        c.fn.jmp(L3);
        c.fn.block(L3);
      };
      const writeField = (name, sReg) => {
        appendSep();
        appendStr(c.litStr(JSON.stringify(name) + ':').reg);
        appendStr(sReg);
      };
      for (const f of fields) {
        if (f.symId != null) continue;
        const effTy = fieldIsOpt(f) ? optT(fieldInner(f)) : f.ty;
        if (jsonStaticOmitTy(effTy)) continue;
        const off = baseOff + fieldOffset(fields, fields.indexOf(f));
        const raw = c.fresh('r');
        c.ins(raw + ' = load ' + v.reg + '+' + off + ' as ' + saTy(fieldInner(f)));
        const fv = { reg: raw, ty: effTy };
        if (fieldIsOpt(f)) {
          const pres = c.fresh('r');
          c.ins(pres + ' = load ' + v.reg + '+' + (off + 8) + ' as i64');
          fv.present = pres;
        }
        if (!jsonDynamicOmitTy(effTy)) {
          const s = jsonStrValue(c, fv, st, 'field', d + 1);
          if (!s.omit) writeField(f.name, s.reg);
          else if (fv.present) c.ins('!' + fv.present);
        } else {
          const cond = jsonOmitCond(c, fv);
          const ne = c.fresh('r'); c.ins(ne + ' = ne ' + cond + ', 0'); c.ins('!' + cond);
          const Lin = c.newLabel('JOIN'), Lout = c.newLabel('JOOUT'), LoutT = c.newLabel('JOOUTT');
          c.fn.br(ne, Lin, LoutT);
          c.fn.block(Lin);
          const s = jsonStrValue(c, fv, st, 'field', d + 1);
          if (!s.omit) writeField(f.name, s.reg);
          c.fn.jmp(Lout);
          c.fn.block(LoutT);
          c.ins('!' + fv.reg);
          if (fv.present) c.ins('!' + fv.present);
          c.fn.jmp(Lout);
          c.fn.block(Lout);
        }
      }
      appendStr(c.litStr('}').reg);
      jsonExit(c, st);
      if (v.reg) c.ins('!' + v.reg);
      if (v.present) c.ins('!' + v.present);
      const out = c.fresh('r'); c.ins(out + ' = load ' + accSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    case 'union': {
      const tag = c.fresh('r'); c.ins(tag + ' = load ' + v.reg + '+0 as i64');
      const resSlot = c.fresh('s'); c.ins(resSlot + ' = stack_alloc 8');
      const Lend = c.newLabel('JUE');
      let cur = null;
      ty.opts.forEach((ot, i) => {
        const Lcase = c.newLabel('JUC');
        if (cur) c.fn.block(cur);
        const eq = c.fresh('r'); c.ins(eq + ' = eq ' + tag + ', ' + i);
        const Lnext = c.newLabel('JUN');
        c.fn.br(eq, Lcase, Lnext);
        c.fn.block(Lcase);
        const pay = c.fresh('r');
        c.ins(pay + ' = load ' + v.reg + '+8 as ' + saTy(ot));
        const inner = jsonStrValue(c, { reg: pay, ty: ot }, st, ctx, d + 1);
        if (inner.omit) { const ph = c.litStr('null'); c.ins('store ' + resSlot + '+0, ' + ph.reg + ' as ptr'); c.ins('!' + ph.reg); }
        else { c.ins('store ' + resSlot + '+0, ' + inner.reg + ' as ptr'); c.ins('!' + inner.reg); }
        c.fn.jmp(Lend);
        cur = Lnext;
      });
      if (cur) c.fn.block(cur);
      const ph = c.litStr('null');
      c.ins('store ' + resSlot + '+0, ' + ph.reg + ' as ptr'); c.ins('!' + ph.reg);
      c.fn.jmp(Lend);
      c.fn.block(Lend);
      c.ins('!' + tag);
      if (v.reg) c.ins('!' + v.reg);
      if (v.present) c.ins('!' + v.present);
      const out = c.fresh('r'); c.ins(out + ' = load ' + resSlot + '+0 as ptr');
      return { reg: out, ty: STR };
    }
    default:
      throw unsupported('JSON_STRINGIFY_' + ty.k.toUpperCase(), 'JSON.stringify of ' + ty.k);
  }
}
export function jsTypeOf(v) {
  if (v === null) return NULLT;
  if (typeof v === 'string') return STR;
  if (typeof v === 'number') return NUM;
  if (typeof v === 'boolean') return BOOL;
  if (Array.isArray(v)) {
    if (!v.length) return arrT(ANY);
    let m = jsTypeOf(v[0]);
    for (let i = 1; i < v.length; i++) m = mergeTypes(m, jsTypeOf(v[i]));
    return arrT(m);
  }
  if (typeof v === 'object') return objT(Object.entries(v).map(([k, x]) => ({ name: k, ty: jsTypeOf(x), opt: false })));
  return ANY;
}
export function genJSValue(c, v) {
  if (v === null) return { reg: null, ty: NULLT };
  if (typeof v === 'string') return c.litStr(v);
  if (typeof v === 'number') return { reg: c.constF64(v), ty: NUM };
  if (typeof v === 'boolean') return { reg: c.constI64(v ? 1 : 0), ty: BOOL };
  if (Array.isArray(v)) {
    const ty = jsTypeOf(v);
    const elems = v.map(x => genJSValue(c, x));
    const arr = buildArray(c, elems, ty.elem);
    return { reg: arr, ty };
  }
  if (typeof v === 'object') {
    const ty = jsTypeOf(v);
    const obj = c.fresh('r');
    c.ins(obj + ' = alloc ' + Math.max(8, fieldsSize(ty.fields)));
    ty.fields.forEach((f, i) => {
      const fv = genJSValue(c, v[f.name]);
      const cv = c.coerce(fv, f.ty);
      const off = fieldOffset(ty.fields, i);
      c.ins('store ' + obj + '+' + off + ', ' + cv.reg + ' as ' + saTy(f.ty));
      c.ins('!' + cv.reg);
    });
    return { reg: obj, ty };
  }
  throw unsupported('JSON_VALUE', typeof v);
}

export function genNew(c, e) {
  const callee = e.callee;
  if (callee.type === 'Identifier') {
    const name = callee.name;
    if (name === 'Date') {
      if (!e.arguments.length) {
        // host-supplied clock (012 ambient pattern), see dateStaticCall
        const r = c.fresh('r'); c.ins(r + ' = call @__ts_date_now()');
        return { reg: r, ty: { k: 'date' } };
      }
      if (e.arguments.length === 1) {
        const v = genExpr(c, e.arguments[0]);
        if (v.ty.k === 'num' || v.ty.k === 'enum') return { reg: v.reg, ty: { k: 'date' } };
        if (v.ty.k === 'date') return { reg: v.reg, ty: { k: 'date' } };
        if (v.ty.k === 'str') {
          const r = c.fresh('r');
          c.ins(r + ' = call @__ts_date_parse(' + v.reg + ')');
          c.ins('!' + v.reg);
          return { reg: r, ty: { k: 'date' } };
        }
        throw unsupported('DATE_ARG', 'new Date(' + v.ty.k + ')');
      }
      // multi-arg: UTC compose (JS local-time semantics diverge, DIV-D3)
      return { reg: dateCompose(c, e.arguments, 1), ty: { k: 'date' } };
    }
    if (name === 'Array') return genArrayCtorCall(c, e);
    const ci = findClass(c.fc, name);
    if (ci) {
      const targs = ((e.typeArguments && e.typeArguments.params) || []).map(a => resolveTypeNode(a, c.fc, new Set()));
      const tenv = {};
      ci.typeParams.forEach((t, i) => { if (targs[i]) tenv[t] = targs[i]; });
      const instKey = ci.name + (targs.length ? '<' + targs.map(x => typeKey(x)).join(',') + '>' : '');
      if (!G.classInsts.has(instKey)) { G.classInsts.set(instKey, { ci, tenv }); rtSlot('vt:' + instKey, 'class vtable'); }
      const lay = classLayout(ci);
      const inst = c.fresh('r');
      c.ins(inst + ' = alloc ' + (8 + Math.max(8, fieldsSize(lay.fields))));
      const vtp = c.rtLoad('vt:' + instKey);
      c.ins('store ' + inst + '+0, ' + vtp + ' as ptr');
      c.ins('!' + vtp);
      const ctorInfo = ensureCtor(ci, tenv);
      const cty = substFnTy(ctorFnTy(ci, c), tenv);
      const ea = evalArgs(c, cty, e.arguments);
      emitCall(c, '@' + ctorInfo.saName, null, '0', inst, ea, VOID);
      return { reg: inst, ty: clsT(ci.name, targs.length ? targs : null) };
    }
    throw unsupported('NEW_' + name, 'new ' + name);
  }
  throw unsupported('NEW_EXPR', 'new with computed callee');
}
export function substFnTy(ft, tenv) {
  if (!tenv || !Object.keys(tenv).length) return ft;
  return fnT(ft.params.map(p => ({ ...p, ty: substType(p.ty, tenv) })), substType(ft.ret, tenv));
}
G.classInsts = new Map(); // instKey -> {ci, tenv}
export function genObjectLiteral(c, e, hintObjTy) {
  let shape = literalShape(c, e);
  if (hintObjTy && hintObjTy.k === 'obj' && hintObjTy.fields.length === shape.fields.length) {
    const own = new Map(shape.fields.map(f => [f.name != null ? 'n:' + f.name : 's:' + f.symId, f]));
    if (hintObjTy.fields.every(hf => own.has(hf.name != null ? 'n:' + hf.name : 's:' + hf.symId))) {
      const merged = hintObjTy.fields.map(hf => {
        const of = own.get(hf.name != null ? 'n:' + hf.name : 's:' + hf.symId);
        const ty = (hf.ty && hf.ty.k === 'fn' && of.ty && of.ty.k === 'fn') ? mergeFnTypes(of.ty, hf.ty) : (of.ty && of.ty.k !== 'any' ? of.ty : hf.ty);
        return { ...hf, ty, kind: hf.kind || of.kind };
      });
      shape = objT(merged, shape.lits);
    }
  }
  const obj = c.fresh('r');
  c.ins(obj + ' = alloc ' + Math.max(8, fieldsSize(shape.fields)));
  const shapeIndex = new Map(shape.fields.map((f, i) => [f.name != null ? 'n:' + f.name : 's:' + f.symId, i]));
  let fi = 0;
  for (const p of e.properties) {
    if (p.type === 'SpreadElement') {
      const src = genExpr(c, p.argument);
      let sfields = null, sbase = 0;
      if (src.ty.k === 'obj') sfields = src.ty.fields;
      else if (src.ty.k === 'cls') { const ci = findClass(c.fc, src.ty.name); if (!ci) throw unsupported('SPREAD_TYPE', 'unknown class'); sfields = classLayout(ci).fields; sbase = 8; }
      else throw unsupported('SPREAD_TYPE', 'object spread of ' + src.ty.k);
      for (const sf of sfields) {
        const ti = shapeIndex.get(sf.name != null ? 'n:' + sf.name : 's:' + sf.symId);
        if (ti == null) continue;
        const tf = shape.fields[ti];
        const soff = sbase + fieldOffset(sfields, sfields.indexOf(sf));
        const doff = fieldOffset(shape.fields, ti);
        const inner = fieldInner(sf);
        const v = c.fresh('r');
        c.ins(v + ' = load ' + src.reg + '+' + soff + ' as ' + saTy(inner));
        c.ins('store ' + obj + '+' + doff + ', ' + v + ' as ' + saTy(fieldInner(tf)));
        c.ins('!' + v);
        if (fieldIsOpt(sf)) {
          const pv = c.fresh('r');
          c.ins(pv + ' = load ' + src.reg + '+' + (soff + 8) + ' as i64');
          c.ins('store ' + obj + '+' + (doff + 8) + ', ' + pv + ' as i64');
          c.ins('!' + pv);
        } else if (fieldIsOpt(tf)) {
          c.ins('store ' + obj + '+' + (doff + 8) + ', 1 as i64');
        }
      }
      c.dropV(src);
      continue;
    }
    let fIdx;
    if (p.type === 'ObjectMethod') fIdx = shapeIndex.get('n:' + (p.key.name || p.key.value));
    else { const k = propKeyOf(c, p); fIdx = shapeIndex.get(k.symId != null ? 's:' + k.symId : 'n:' + k.name); }
    if (fIdx == null) fIdx = fi;
    fi++;
    const f = shape.fields[fIdx];
    const off = fieldOffset(shape.fields, fIdx);
    if (p.type === 'ObjectMethod') {
      const fv = genFnValueInternal(c, p, f.ty, { reg: obj, ty: shape });
      c.ins('store ' + obj + '+' + off + ', ' + fv.reg + ' as ptr');
      c.ins('!' + fv.reg);
      continue;
    }
    const isFn = p.value && (p.value.type === 'ArrowFunctionExpression' || p.value.type === 'FunctionExpression');
    if (isFn) {
      const fv = genFnValueInternal(c, p.value, f.ty, { reg: obj, ty: shape });
      c.ins('store ' + obj + '+' + off + ', ' + fv.reg + ' as ptr');
      c.ins('!' + fv.reg);
      continue;
    }
    let v = genExpr(c, p.value);
    v = c.coerce(v, fieldIsOpt(f) ? optT(f.ty) : f.ty);
    c.ins('store ' + obj + '+' + off + ', ' + v.reg + ' as ' + saTy(f.ty));
    c.ins('!' + v.reg);
    if (fieldIsOpt(f)) {
      c.ins('store ' + obj + '+' + (off + 8) + ', ' + (v.present || '1') + ' as i64');
      if (v.present) c.ins('!' + v.present);
    }
  }
  return { reg: obj, ty: shape };
}
export function spreadInto(c, arrSlot, srcVal, elemTy) {
  // append every element of srcVal (arr/tup/str) into the array in arrSlot
  const arrTy = arrT(elemTy);
  const srcTy = srcVal.ty;
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, 0 as u64');
  const Lc = c.newLabel('SPRC'), Lb = c.newLabel('SPRB'), Le = c.newLabel('SPRE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const len = c.fresh('r');
  if (srcTy.k === 'tup') c.ins(len + ' = ' + srcTy.elems.length);
  else c.ins(len + ' = load ' + srcVal.reg + '+0 as u64');
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
  c.ins('!' + len);
  c.fn.br(more, Lb, Le);
  c.fn.block(Lb);
  let elem;
  if (srcTy.k === 'str') {
    const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
    const ii = c.fresh('r'); c.ins(ii + ' = sext ' + i2 + ' as i64'); c.ins('!' + i2);
    const a1 = c.fresh('r'); c.ins(a1 + ' = add ' + ii + ', 1');
    const r = c.fresh('r');
    c.ins(r + ' = call @__ts_str_slice(' + srcVal.reg + ', ' + ii + ', ' + a1 + ')');
    c.ins('!' + ii); c.ins('!' + a1); c.ins('!' + i);
    elem = { reg: r, ty: STR };
  } else if (srcTy.k === 'tup') {
    c.ins('!' + i);
    elem = tupElemLoad(c, srcVal, i, elemTy);
  } else {
    const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i + ' as f64');
    c.ins('!' + i);
    elem = arrIndexRead(c, srcVal, srcTy, { reg: iF, ty: NUM });
    if (elemTy.k !== 'any' && elem.ty !== elemTy) elem = { reg: elem.reg, ty: elemTy, present: elem.present };
  }
  arrPushVal(c, arrSlot, elem, arrTy);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
  const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1'); c.ins('!' + cur);
  c.ins('store ' + iSlot + '+0, ' + nx + ' as u64'); c.ins('!' + nx);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
}
export function genArrayLiteral(c, e, hintTy) {
  const staticTy = hintTy || typeOfExpr(c, e);
  if (e.elements.some(el => el && el.type === 'SpreadElement')) {
    let elemTy = staticTy.k === 'arr' ? staticTy.elem : ANY;
    if (elemTy.k === 'any') {
      // infer from the literal's own parts (spread operands and elements)
      for (const el of e.elements) {
        if (!el) continue;
        const t = el.type === 'SpreadElement' ? elemTyOf(typeOfExpr(c, el.argument), 0) : typeOfExpr(c, el);
        if (t && t.k !== 'any') { elemTy = t; break; }
      }
    }
    const arr = buildArray(c, [], elemTy);
    const arrSlot = c.fresh('s'); c.ins(arrSlot + ' = stack_alloc 8');
    c.ins('store ' + arrSlot + '+0, ' + arr + ' as ptr'); c.ins('!' + arr);
    for (const el of e.elements) {
      if (!el) throw unsupported('SPARSE_ARRAY', 'array hole');
      if (el.type === 'SpreadElement') {
        const src = genExpr(c, el.argument);
        if (src.ty.k !== 'arr' && src.ty.k !== 'tup' && src.ty.k !== 'str') throw unsupported('SPREAD_TYPE', 'array spread of ' + src.ty.k);
        spreadInto(c, arrSlot, src, elemTy);
        c.dropV(src);
      } else {
        const v = genExpr(c, el);
        arrPushVal(c, arrSlot, v, arrT(elemTy));
      }
    }
    const out = c.fresh('r'); c.ins(out + ' = load ' + arrSlot + '+0 as ptr');
    return { reg: out, ty: arrT(elemTy) };
  }
  if (staticTy.k === 'tup') {
    const blk = c.fresh('r');
    c.ins(blk + ' = alloc ' + Math.max(8, staticTy.elems.length * 8));
    e.elements.forEach((el, i) => {
      if (!el) throw unsupported('SPARSE_ARRAY', 'array hole');
      if (el.type === 'SpreadElement') throw unsupported('SPREAD', 'spread in array literal');
      let v = genExpr(c, el);
      v = c.coerce(v, staticTy.elems[i] || ANY);
      c.ins('store ' + blk + '+' + (i * 8) + ', ' + v.reg + ' as ' + saTy(staticTy.elems[i] || ANY));
      c.ins('!' + v.reg);
      if (v.present) c.ins('!' + v.present);
    });
    return { reg: blk, ty: staticTy };
  }
  const elemTy = staticTy.k === 'arr' ? staticTy.elem : ANY;
  const elems = [];
  for (const el of e.elements) {
    if (!el) throw unsupported('SPARSE_ARRAY', 'array hole');
    if (el.type === 'SpreadElement') throw unsupported('SPREAD', 'spread in array literal');
    elems.push(genExpr(c, el));
  }
  const arr = buildArray(c, elems, elemTy);
  return { reg: arr, ty: arrT(elemTy) };
}

export const PRELUDE2 = `
@__ts_fabs(v: f64) -> f64:
L_ENTRY:
    neg = fcmp_lt v, 0.0
    br neg -> L_N, L_P
L_N:
    !neg
    nv = fsub 0.0, v
    !v
    return nv
L_P:
    !neg
    return v

@__ts_pad(v: i64, w: i64) -> ptr:
L_ENTRY:
    h = call @sa_fmt_i64(v, 10)
    !v
    s = call @__ts_fmtbuf_str(h)
    !h
    n = load s+0 as u64
    ge = sge n, w
    br ge -> L_RET, L_PAD
L_RET:
    !ge
    !n
    !w
    return s
L_PAD:
    !ge
    tot = add w, 8
    out = alloc tot
    !tot
    store out+0, w as u64
    i_slot = stack_alloc 8
    store i_slot+0, 0 as u64
    jmp L_FC
L_FC:
    i = load i_slot+0 as u64
    more = ult i, w
    br more -> L_FB, L_FD
L_FB:
    !more
    body = ptr_add out, 8
    dst = ptr_add body, i
    !body
    store dst+0, 48 as u8
    !dst
    nx = add i, 1
    store i_slot+0, nx as u64
    !nx
    !i
    jmp L_FC
L_FD:
    !more
    !i
    off = sub w, n
    body2 = ptr_add out, 8
    dst2 = ptr_add body2, off
    !body2
    !off
    src = ptr_add s, 8
    call @__ts_memcpy(dst2, src, n)
    !dst2
    !src
    !n
    !w
    !s
    return out

@__ts_date_iso(ms: f64) -> ptr:
L_ENTRY:
    rem_slot = stack_alloc 8
    days_slot = stack_alloc 8
    hh_slot = stack_alloc 8
    mm_slot = stack_alloc 8
    ss_slot = stack_alloc 8
    ms_slot = stack_alloc 8
    era_slot = stack_alloc 8
    yoe_slot = stack_alloc 8
    y_slot = stack_alloc 8
    doy_slot = stack_alloc 8
    mp_slot = stack_alloc 8
    d_slot = stack_alloc 8
    m_slot = stack_alloc 8
    t = fptosi ms as i64
    !ms
    d0 = sdiv t, 86400000
    r0 = srem t, 86400000
    !t
    neg = slt r0, 0
    br neg -> L_ADJ, L_OK
L_ADJ:
    !neg
    r1 = add r0, 86400000
    store rem_slot+0, r1 as u64
    !r1
    d1 = sub d0, 1
    store days_slot+0, d1 as u64
    !d1
    !r0
    !d0
    jmp L_CIV
L_OK:
    !neg
    store rem_slot+0, r0 as u64
    !r0
    store days_slot+0, d0 as u64
    !d0
    jmp L_CIV
L_CIV:
    rem = load rem_slot+0 as u64
    hh = sdiv rem, 3600000
    store hh_slot+0, hh as u64
    !hh
    q1 = srem rem, 3600000
    !rem
    mm = sdiv q1, 60000
    store mm_slot+0, mm as u64
    !mm
    q2 = srem q1, 60000
    !q1
    ss = sdiv q2, 1000
    store ss_slot+0, ss as u64
    !ss
    ms3 = srem q2, 1000
    store ms_slot+0, ms3 as u64
    !ms3
    !q2
    days = load days_slot+0 as u64
    z = add days, 719468
    !days
    era = sdiv z, 146097
    store era_slot+0, era as u64
    em = mul era, 146097
    !era
    doe = sub z, em
    !em
    !z
    t1 = sdiv doe, 1460
    t2 = sdiv doe, 36524
    t3 = sdiv doe, 146096
    yoe0 = sub doe, t1
    !t1
    yoe1 = add yoe0, t2
    !yoe0
    !t2
    yoe2 = sub yoe1, t3
    !yoe1
    !t3
    yoe = sdiv yoe2, 365
    !yoe2
    store yoe_slot+0, yoe as u64
    era2 = load era_slot+0 as u64
    y0 = mul era2, 400
    !era2
    y1 = add y0, yoe
    !y0
    !yoe
    store y_slot+0, y1 as u64
    !y1
    yoe3 = load yoe_slot+0 as u64
    a1 = mul yoe3, 365
    a2 = sdiv yoe3, 4
    a3 = sdiv yoe3, 100
    !yoe3
    doy0 = sub doe, a1
    !a1
    !doe
    doy1 = sub doy0, a2
    !doy0
    !a2
    doy = add doy1, a3
    !doy1
    !a3
    store doy_slot+0, doy as u64
    !doy
    doy2 = load doy_slot+0 as u64
    b1 = mul doy2, 5
    b2 = add b1, 2
    !b1
    mp = sdiv b2, 153
    !b2
    !doy2
    store mp_slot+0, mp as u64
    mp2 = load mp_slot+0 as u64
    !mp
    c1 = mul mp2, 153
    c2 = add c1, 2
    !c1
    c3 = sdiv c2, 5
    !c2
    !mp2
    doy3 = load doy_slot+0 as u64
    dd0 = sub doy3, c3
    dd = add dd0, 1
    !dd0
    !doy3
    !c3
    store d_slot+0, dd as u64
    !dd
    mp3 = load mp_slot+0 as u64
    lt10 = slt mp3, 10
    br lt10 -> L_M1, L_M2
L_M1:
    !lt10
    mv = add mp3, 3
    !mp3
    store m_slot+0, mv as u64
    !mv
    jmp L_Y
L_M2:
    !lt10
    mv = sub mp3, 9
    !mp3
    store m_slot+0, mv as u64
    !mv
    jmp L_Y
L_Y:
    m2 = load m_slot+0 as u64
    le2 = sle m2, 2
    !m2
    br le2 -> L_Y1, L_Y0
L_Y1:
    !le2
    y2 = load y_slot+0 as u64
    y3 = add y2, 1
    !y2
    store y_slot+0, y3 as u64
    !y3
    jmp L_FMT
L_Y0:
    !le2
    jmp L_FMT
L_FMT:
    yv = load y_slot+0 as u64
    sy = call @__ts_pad(yv, 4)
    !yv
    mov = load m_slot+0 as u64
    sm = call @__ts_pad(mov, 2)
    !mov
    dyv = load d_slot+0 as u64
    sd = call @__ts_pad(dyv, 2)
    !dyv
    hhv = load hh_slot+0 as u64
    sh = call @__ts_pad(hhv, 2)
    !hhv
    miv = load mm_slot+0 as u64
    smi = call @__ts_pad(miv, 2)
    !miv
    sev = load ss_slot+0 as u64
    sse = call @__ts_pad(sev, 2)
    !sev
    msv = load ms_slot+0 as u64
    sms = call @__ts_pad(msv, 3)
    !msv
    dash = call @__ts_str_const(&TSC_DASH_S, 1)
    r1 = call @__ts_str_concat(sy, dash)
    !sy
    !dash
    r2 = call @__ts_str_concat(r1, sm)
    !r1
    !sm
    dash2 = call @__ts_str_const(&TSC_DASH_S, 1)
    r3 = call @__ts_str_concat(r2, dash2)
    !r2
    !dash2
    r4 = call @__ts_str_concat(r3, sd)
    !r3
    !sd
    tt = call @__ts_str_const(&TSC_T_S, 1)
    r5 = call @__ts_str_concat(r4, tt)
    !r4
    !tt
    r6 = call @__ts_str_concat(r5, sh)
    !r5
    !sh
    co1 = call @__ts_str_const(&TSC_COLON_S, 1)
    r7 = call @__ts_str_concat(r6, co1)
    !r6
    !co1
    r8 = call @__ts_str_concat(r7, smi)
    !r7
    !smi
    co2 = call @__ts_str_const(&TSC_COLON_S, 1)
    r9 = call @__ts_str_concat(r8, co2)
    !r8
    !co2
    r10 = call @__ts_str_concat(r9, sse)
    !r9
    !sse
    dot = call @__ts_str_const(&TSC_DOT_S, 1)
    r11 = call @__ts_str_concat(r10, dot)
    !r10
    !dot
    r12 = call @__ts_str_concat(r11, sms)
    !r11
    !sms
    zz = call @__ts_str_const(&TSC_Z_S, 1)
    r13 = call @__ts_str_concat(r12, zz)
    !r12
    !zz
    return r13
`;

// ---------------- narrowing (typeof / null / discriminant guards) ----------------
export function narrowByTypeof(cur, lit, positive) {
  const named = { string: STR, number: NUM, boolean: BOOL, undefined: UNDEF, symbol: SYM };
  if (cur.k === 'union') {
    const kept = cur.opts.filter(o => (typeNameOf(o) === lit) === positive);
    if (!kept.length || kept.length === cur.opts.length) return null;
    return kept.length === 1 ? kept[0] : unionT(kept);
  }
  if (cur.k === 'any') return positive ? (named[lit] || null) : null;
  if (cur.k === 'opt') {
    if (positive) {
      if (lit === 'undefined') return UNDEF;
      if (typeNameOf(cur.inner) === lit) return cur.inner;
      return null;
    }
    if (typeNameOf(cur.inner) === lit) return UNDEF;
    if (lit === 'undefined') return cur.inner;
    return null;
  }
  return null;
}
export function narrowByNull(cur, kind, positive) {
  if (cur.k === 'union') {
    const kept = cur.opts.filter(o => (o.k === kind) === positive);
    if (!kept.length || kept.length === cur.opts.length) return null;
    return kept.length === 1 ? kept[0] : unionT(kept);
  }
  if (cur.k === 'opt' && kind === 'undef') return positive ? UNDEF : cur.inner;
  return null;
}
export function narrowBindings(c, test, whenTrue) {
  const out = [];
  const curTyOf = (name) => {
    const info = c.lookup(name);
    if (info) return info.ty;
    const cap = c.captures.get(name);
    if (cap) return cap.ty;
    const rv = rtVarOf(c.fc, name);
    return rv ? rv.ty : null;
  };
  const collect = (t, wt) => {
    if (!t) return;
    if (t.type === 'LogicalExpression' && t.operator === '&&' && wt) { collect(t.left, true); collect(t.right, true); return; }
    if (t.type === 'UnaryExpression' && t.operator === '!') { collect(t.argument, !wt); return; }
    if (t.type !== 'BinaryExpression' || !['===', '!==', '==', '!='].includes(t.operator)) return;
    const positive = (t.operator === '===' || t.operator === '==') === wt;
    const typeofSide = (a, b) => a.type === 'UnaryExpression' && a.operator === 'typeof' && a.argument.type === 'Identifier' && b.type === 'Literal' && typeof b.value === 'string' ? { name: a.argument.name, lit: b.value } : null;
    const ts = typeofSide(t.left, t.right) || typeofSide(t.right, t.left);
    if (ts) {
      const cur = curTyOf(ts.name);
      if (cur) { const n = narrowByTypeof(cur, ts.lit, positive); if (n) out.push([ts.name, n, cur]); }
      return;
    }
    const nullSide = (a, b) => a.type === 'Identifier' && ((b.type === 'Literal' && b.value === null) || (b.type === 'Identifier' && b.name === 'undefined')) ? { name: a.name, kind: b.type === 'Literal' ? 'null' : 'undef' } : null;
    const ns = nullSide(t.left, t.right) || nullSide(t.right, t.left);
    if (ns) {
      const cur = curTyOf(ns.name);
      if (cur) { const n = narrowByNull(cur, ns.kind, positive); if (n) out.push([ns.name, n, cur]); }
      return;
    }
    const discSide = (a, b) => a.type === 'MemberExpression' && a.object.type === 'Identifier' && b.type === 'Literal' ? { name: a.object.name, field: memberName(a), lit: b.value } : null;
    const ds = discSide(t.left, t.right) || discSide(t.right, t.left);
    if (ds && ds.field) {
      const cur = curTyOf(ds.name);
      if (cur && cur.k === 'union') {
        const kept = cur.opts.filter(o => {
          if (o.k !== 'obj' || !o.lits) return true;
          if (!(ds.field in o.lits)) return !positive;
          return positive ? o.lits[ds.field] === ds.lit : o.lits[ds.field] !== ds.lit;
        });
        if (kept.length && kept.length !== cur.opts.length) out.push([ds.name, kept.length === 1 ? kept[0] : unionT(kept), cur]);
      }
    }
  };
  collect(test, whenTrue);
  return out;
}
export function withNarrowed(c, bindings, fn) {
  if (!bindings.length) { fn(); return; }
  c.pushScope();
  const savedCaps = [];
  for (const [name, ty, origTy] of bindings) {
    const info = c.lookup(name);
    const cap = !info ? c.captures.get(name) : null;
    const rv = !info && !cap ? rtVarOf(c.fc, name) : null;
    const orig = origTy || (info ? info.ty : cap ? cap.ty : rv ? rv.ty : null);
    const needsUnbox = orig && (orig.k === 'union' || orig.k === 'any') && ty.k !== 'union' && ty.k !== 'any' && ty.k !== 'opt';
    if (needsUnbox) {
      // materialize the narrowed value: payload of the box, converted to the narrowed type
      let cur = null;
      if (info) cur = c.loadVar(info);
      else if (cap) cur = loadCapture(c, cap);
      else if (rv) cur = rtVarLoad(c, rv.key);
      if (cur) {
        let conv;
        if (ty.k === 'null' || ty.k === 'undef') conv = cur.reg;
        else {
          const pay = c.fresh('r'); c.ins(pay + ' = load ' + cur.reg + '+8 as i64');
          if (ty.k === 'bool') conv = pay;
          else if (ty.k === 'num' || ty.k === 'enum' || (ty.k === 'lit' && ty.base.k === 'num')) { conv = c.fresh('r'); c.ins(conv + ' = bitcast ' + pay + ' as f64'); c.ins('!' + pay); }
          else { conv = c.fresh('r'); c.ins(conv + ' = bitcast ' + pay + ' as ptr'); c.ins('!' + pay); }
          c.ins('!' + cur.reg);
        }
        const shadow = c.allocVar(name, ty);
        c.storeVar(shadow, { reg: conv, ty });
        continue;
      }
    }
    if (info) { c.declare(name, { ...info, ty }); continue; }
    if (cap) { savedCaps.push([name, cap]); c.captures.set(name, { ...cap, ty }); continue; }
    if (rv) c.declare(name, { ty, rtKey: rv.key, kind: 'rt' });
  }
  try { fn(); } finally {
    for (const [name, cap] of savedCaps) c.captures.set(name, cap);
    c.popScope();
  }
}

// ---------------- statements ----------------
export function exitDrops(c, exceptReg) {
  for (const r of ['rt', 'env', 'self']) if (r !== exceptReg) c.ins('!' + r);
}
export function genReturn(c, st) {
  if (c.isCtor) {
    if (st.argument) { const v = genExpr(c, st.argument); excRouteIfThrown(c, v); if (!c.fn.terminated) c.dropV(v); }
    if (c.fn.terminated) return;
    exitDrops(c, null);
    c.fn.ret(null);
    return;
  }
  if (c.retTy.k === 'void') {
    if (st.argument) { const v = genExpr(c, st.argument); excRouteIfThrown(c, v); if (!c.fn.terminated) c.dropV(v); }
    if (c.fn.terminated) return;
    exitDrops(c, null);
    c.fn.ret(null);
    return;
  }
  if (st.argument && (st.argument.type === 'ArrowFunctionExpression' || st.argument.type === 'FunctionExpression') && c.retTy.k === 'fn') {
    genReturnValue(c, genFnValueInternal(c, st.argument, c.retTy, null));
    return;
  }
  if (st.argument && st.argument.type === 'ObjectExpression' && c.retTy.k === 'obj') {
    genReturnValue(c, genObjectLiteral(c, st.argument, c.retTy));
    return;
  }
  // (pidx-census) as in evalArgs: a returned array literal that would infer
  // as any[] takes its element type from the declared return type.
  if (st.argument && st.argument.type === 'ArrayExpression' && c.retTy.k === 'arr') {
    const st2 = typeOfExpr(c, st.argument);
    if (st2.k === 'arr' && st2.elem.k === 'any') { genReturnValue(c, genArrayLiteral(c, st.argument, c.retTy)); return; }
  }
  genReturnValue(c, st.argument ? genExpr(c, st.argument) : null);
}
export function genReturnValue(c, v0) {
  const retTy = c.retTy;
  let v = v0;
  if (!v) {
    v = { reg: c.undefSentinel(retTy.k === 'opt' ? retTy.inner : retTy), ty: retTy.k === 'opt' ? retTy.inner : retTy };
    if (retTy.k === 'opt') v = { reg: v.reg, ty: retTy, present: c.constI64(0) };
  }
  v = c.coerce(v, retTy);
  if (v0) excRouteIfThrown(c, v);
  if (retTy.k === 'opt') {
    const blk = c.fresh('r');
    c.ins(blk + ' = alloc 16');
    c.ins('store ' + blk + '+0, ' + v.reg + ' as ' + saTy(retTy.inner));
    c.ins('!' + v.reg);
    c.ins('store ' + blk + '+8, ' + (v.present || '1') + ' as i64');
    if (v.present) c.ins('!' + v.present);
    exitDrops(c, blk);
    c.fn.ret(blk);
    return;
  }
  exitDrops(c, v.reg);
  c.fn.ret(v.reg);
}
export function zeroValue(c, ty) {
  switch (ty.k) {
    case 'num': case 'enum': return { reg: c.undefSentinel(ty), ty };
    case 'bool': return { reg: c.constI64(0), ty };
    case 'opt': return { reg: c.undefSentinel(ty.inner), ty, present: c.constI64(0) };
    case 'void': return null;
    default: { const z = c.fresh('r'); c.ins(z + ' = 0'); return { reg: z, ty }; }
  }
}
export function capturedNamesOf(c, bodyStmts, extraNodes) {
  const declared = new Map();
  const probe = {
    lookup: (n) => declared.get(n) || null,
    captures: new Map(),
    fc: c.fc,
  };
  const collect = (n) => {
    for (const x of walk(n)) {
      if (x.type === 'VariableDeclaration') for (const d of x.declarations) { const s = new Set(); collectPatternNames(d.id, s); for (const nm of s) declared.set(nm, { ty: ANY, cell: false }); }
      if (x.type === 'FunctionDeclaration' && x.id) declared.set(x.id.name, { ty: ANY, cell: false });
    }
  };
  for (const st of bodyStmts || []) collect(st);
  for (const n of extraNodes || []) collect(n);
  const names = new Set();
  const scan = (n) => {
    for (const x of walk(n)) {
      if (x.type === 'ArrowFunctionExpression' || x.type === 'FunctionExpression') {
        const { captures } = analyzeCaptures(probe, x, x.body && x.body.type === 'BlockStatement' ? x.body.body : null);
        for (const k of captures.keys()) names.add(k);
      }
    }
  };
  for (const st of bodyStmts || []) scan(st);
  for (const n of extraNodes || []) scan(n);
  return names;
}
// ---------------- exceptions (batch 2, 6-3 C_hybrid) ----------------
// A thrown JS value (numbers only; strings stay UNSUPPORTED_ERROR_MESSAGE)
// is carried in two rt slots: exc:value (f64 payload) + exc:active (i64
// flag). Throwing functions return their zero value with the flag set;
// emitCall skips calls while the flag is set, and excCheck — emitted at
// statement boundaries and store commits — routes control to the innermost
// try unwind block, or bails out of the function (zero return / main exit
// 1). Runtime traps (panic) are NOT catchable, per the hybrid decision.
// Known boundary: the flag is observed at statement/commit points, so a
// member/index read directly on a throwing call's result inside the same
// expression can trap instead of unwinding.
export function excBail(c) {
  if (c.fnKind === 'main') { c.fn.jmp('L_TS_UNCAUGHT'); return; }
  genReturnValue(c, null);
}
export function excBrToUnwind(c, fReg, unwindLabel, Lcont) {
  // br to a shared unwind block must go through a single-predecessor
  // trampoline: the br dropAt for the flag register is only sound when
  // every incoming edge of the target agrees on that register's state,
  // and an unwind block has many edges from unrelated program points.
  const Ltr = c.newLabel('XTR');
  c.fn.br(fReg, Ltr, Lcont);
  c.fn.block(Ltr);
  c.fn.jmp(unwindLabel);
  c.fn.block(Lcont);
}
export function excCheck(c) {
  if (!G.excEnabled || c.fn.terminated) return;
  const f = rtVarLoad(c, 'exc:active');
  const Lcont = c.newLabel('XK');
  const top = c.tryStack[c.tryStack.length - 1];
  if (top) {
    excBrToUnwind(c, f.reg, top.unwind, Lcont);
    return;
  }
  const Lb = c.newLabel('XB');
  c.fn.br(f.reg, Lb, Lcont);
  c.fn.block(Lb);
  excBail(c);
  c.fn.block(Lcont);
}
export function excPropagate(c) {
  // after a finally on the unwind path: flag still set — keep unwinding
  const f = rtVarLoad(c, 'exc:active');
  const top = c.tryStack[c.tryStack.length - 1];
  if (top) {
    const Ldead = c.newLabel('XD');
    excBrToUnwind(c, f.reg, top.unwind, Ldead);
  } else {
    c.ins('!' + f.reg);
  }
  excBail(c);
}
export function ensureExcSave(c) {
  G.excSaveN = (G.excSaveN || 0) + 1;
  const key = 'exc:save:' + G.excSaveN;
  if (!G.rtVars.has(key)) { G.rtVars.set(key, { key, ty: NUM, initNode: null, fc: c.fc, name: key }); rtSlot(key); }
  return key;
}
export function genFinallyUnwind(c, finalizer) {
  // Unwind-path finally: an exception is in flight (flag set). Park its
  // payload and clear the flag so the finalizer's own statements commit
  // normally instead of being routed away by excRouteIfThrown; a throw
  // inside the finalizer supersedes (it sets the flag again), otherwise
  // the parked payload is restored and keeps unwinding.
  const key = ensureExcSave(c);
  const sv = rtVarLoad(c, 'exc:value');
  rtVarStore(c, key, sv);
  excSetFlag(c, false);
  genStmt(c, finalizer);
  if (c.fn.terminated) return;
  const f = rtVarLoad(c, 'exc:active');
  const Lnew = c.newLabel('XFN'), Lres = c.newLabel('XFR');
  c.fn.br(f.reg, Lnew, Lres);
  c.fn.block(Lnew);
  excPropagate(c);
  c.fn.block(Lres);
  const sv2 = rtVarLoad(c, key);
  rtVarStore(c, 'exc:value', sv2);
  excSetFlag(c, true);
  excPropagate(c);
}
export function excSetFlag(c, on) {
  rtVarStore(c, 'exc:active', { reg: c.constI64(on ? 1 : 0), ty: BOOL });
}
export function excRouteIfThrown(c, v) {
  // Called right after evaluating a value that is about to be returned or
  // stored. If the exception flag is set, v is dropped and control routes
  // to the innermost unwind block (or bails); otherwise emission continues
  // in a fresh block with the flag known clear.
  if (!G.excEnabled || c._excBailing || c.fn.terminated) return;
  const f = rtVarLoad(c, 'exc:active');
  const top = c.tryStack[c.tryStack.length - 1];
  const Lnorm = c.newLabel('XN');
  if (top) {
    const Lth = c.newLabel('XT');
    c.fn.br(f.reg, Lth, Lnorm);
    c.fn.block(Lth);
    if (v) c.dropV(v);
    c.fn.jmp(top.unwind);
    c.fn.block(Lnorm);
    return;
  }
  // (the Lth block above is single-predecessor, so its jmp into the shared
  // unwind block is state-consistent: the flag reg was dropped at Lth entry
  // and v was dropped explicitly)
  const Lb = c.newLabel('XB');
  c.fn.br(f.reg, Lb, Lnorm);
  c.fn.block(Lb);
  if (v) c.dropV(v);
  c._excBailing = true;
  excBail(c);
  c._excBailing = false;
  c.fn.block(Lnorm);
}

export function takeLabels(c) {
  const ls = c.pendingLabels;
  c.pendingLabels = [];
  return ls.length ? ls : null;
}

export function genBlock(c, stmts) {
  for (const st of stmts) {
    if (c.fn.terminated) break;
    genStmt(c, st);
    excCheck(c);
  }
}
export function genStmt(c, st) {
  switch (st.type) {
    case 'BlockStatement': c.pushScope(); genBlock(c, st.body); c.popScope(); return;
    case 'EmptyStatement': case 'DebuggerStatement': return;
    case 'ExpressionStatement': { const v = genExpr(c, st.expression); c.dropV(v); return; }
    case 'VariableDeclaration': genVarDecl(c, st); return;
    case 'TSDeclareFunction': return;
    case 'FunctionDeclaration': {
      if (!st.id) return;
      const name = st.id.name;
      const info = c.allocVar(name, fnTypeOfNode(st, c), { cell: true });
      const fv = genFnValueInternal(c, st, info.ty, null);
      c.storeVar(info, fv);
      return;
    }
    case 'ReturnStatement': genReturn(c, st); return;
    case 'IfStatement': {
      const t = genExpr(c, st.test);
      const cond = t.ty.k === 'union' ? truthyTagged(c, t) : c.truthy(t);
      const Lt = c.newLabel('IT'), Lf = c.newLabel('IF'), Le = c.newLabel('IE');
      const hasElse = !!st.alternate;
      c.fn.br(cond, Lt, Lf);
      c.fn.block(Lt);
      withNarrowed(c, narrowBindings(c, st.test, true), () => { c.pushScope(); genStmt(c, st.consequent); c.popScope(); });
      if (!c.fn.terminated) c.fn.jmp(Le);
      c.fn.block(Lf);
      if (hasElse) withNarrowed(c, narrowBindings(c, st.test, false), () => { c.pushScope(); genStmt(c, st.alternate); c.popScope(); });
      if (!c.fn.terminated) c.fn.jmp(Le);
      c.fn.block(Le);
      return;
    }
    case 'WhileStatement': {
      const Lc = c.newLabel('WC'), Lb = c.newLabel('WB'), Le = c.newLabel('WE'), LeT = c.newLabel('WET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const t = genExpr(c, st.test);
      const cond = t.ty.k === 'union' ? truthyTagged(c, t) : c.truthy(t);
      c.fn.br(cond, Lb, LeT);
      c.fn.block(Lb);
      c.loops.push({ breakTo: Le, continueTo: Lc, labels: takeLabels(c) });
      c.pushScope(); genStmt(c, st.body); c.popScope();
      c.loops.pop();
      if (!c.fn.terminated) c.fn.jmp(Lc);
      c.fn.block(LeT);
      c.fn.jmp(Le);
      c.fn.block(Le);
      return;
    }
    case 'DoWhileStatement': {
      const Lb = c.newLabel('DB'), Lc = c.newLabel('DC'), Le = c.newLabel('DE');
      c.fn.jmp(Lb);
      c.fn.block(Lb);
      c.loops.push({ breakTo: Le, continueTo: Lc, labels: takeLabels(c) });
      c.pushScope(); genStmt(c, st.body); c.popScope();
      c.loops.pop();
      if (!c.fn.terminated) c.fn.jmp(Lc);
      c.fn.block(Lc);
      const t = genExpr(c, st.test);
      const cond = t.ty.k === 'union' ? truthyTagged(c, t) : c.truthy(t);
      const LbT = c.newLabel('DBT'), LeT = c.newLabel('DET');
      c.fn.br(cond, LbT, LeT);
      c.fn.block(LbT);
      c.fn.jmp(Lb);
      c.fn.block(LeT);
      c.fn.jmp(Le);
      c.fn.block(Le);
      return;
    }
    case 'ForStatement': {
      c.pushScope();
      if (st.init) { if (st.init.type === 'VariableDeclaration') genVarDecl(c, st.init); else { const v = genExpr(c, st.init); c.dropV(v); } }
      const Lc = c.newLabel('FC'), Lb = c.newLabel('FB'), Lu = c.newLabel('FU'), Le = c.newLabel('FE'), LeT = c.newLabel('FET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      if (st.test) {
        const t = genExpr(c, st.test);
        const cond = t.ty.k === 'union' ? truthyTagged(c, t) : c.truthy(t);
        c.fn.br(cond, Lb, LeT);
      } else c.fn.jmp(Lb);
      c.fn.block(Lb);
      c.loops.push({ breakTo: Le, continueTo: Lu, labels: takeLabels(c) });
      genStmt(c, st.body);
      c.loops.pop();
      if (!c.fn.terminated) c.fn.jmp(Lu);
      c.fn.block(Lu);
      if (st.update) { const v = genExpr(c, st.update); c.dropV(v); }
      c.fn.jmp(Lc);
      c.fn.block(LeT);
      c.fn.jmp(Le);
      c.fn.block(Le);
      c.popScope();
      return;
    }
    case 'ForOfStatement': {
      const iter = genExpr(c, st.right);
      if (iter.ty.k !== 'arr' && iter.ty.k !== 'tup' && iter.ty.k !== 'str') throw unsupported('FOR_OF', 'for-of over ' + iter.ty.k);
      // strings iterate by byte (the string layer is byte-indexed, 6-5):
      // each element is the 1-byte string at that offset
      const elemTy = iter.ty.k === 'arr' ? iter.ty.elem
        : iter.ty.k === 'str' ? STR
        : (iter.ty.elems.length && iter.ty.elems.every(t => typeKey(t) === typeKey(iter.ty.elems[0]))) ? iter.ty.elems[0] : ANY;
      c.pushScope();
      let elemInfo = null, patternDecl = null;
      if (st.left.type === 'VariableDeclaration') {
        const d = st.left.declarations[0];
        if (!d) throw unsupported('FOR_OF_TARGET', 'empty for-of declaration');
        if (d.id.type === 'Identifier') {
          elemInfo = c.allocVar(d.id.name, elemTy, {});
        } else if (d.id.type === 'ArrayPattern' || d.id.type === 'ObjectPattern') {
          elemInfo = c.allocVar(c.fresh('_fe'), elemTy, {});
          const leafTys = declarePatternOnly(c, d.id, elemTy);
          patternDecl = { pattern: d.id, leafTys };
        } else throw unsupported('FOR_OF_TARGET', d.id.type);
      } else if (st.left.type === 'Identifier') {
        elemInfo = null;
      } else if (st.left.type === 'ArrayPattern' || st.left.type === 'ObjectPattern') {
        elemInfo = c.allocVar(c.fresh('_fe'), elemTy, {});
        const leafTys = new Map();
        patternLeafTypes(c, st.left, elemTy, leafTys);
        patternDecl = { pattern: st.left, leafTys, assign: true };
      } else throw unsupported('FOR_OF_TARGET', st.left.type);
      const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
      c.ins('store ' + iSlot + '+0, 0 as u64');
      const Lc = c.newLabel('OC'), Lb = c.newLabel('OB'), Le = c.newLabel('OE'), LeT = c.newLabel('OET');
      c.fn.jmp(Lc);
      c.fn.block(Lc);
      const len = c.fresh('r');
      if (iter.ty.k === 'tup') { c.ins(len + ' = ' + iter.ty.elems.length); }
      else c.ins(len + ' = load ' + iter.reg + '+0 as u64');
      const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
      const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
      c.ins('!' + len);
      c.fn.br(more, Lb, LeT);
      c.fn.block(Lb);
      let elem;
      if (iter.ty.k === 'str') {
        const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
        const a = c.fresh('r'); c.ins(a + ' = add ' + i2 + ', 1');
        const r = c.fresh('r');
        c.ins(r + ' = call @__ts_str_slice(' + iter.reg + ', ' + i2 + ', ' + a + ')');
        c.ins('!' + i2); c.ins('!' + a); c.ins('!' + i);
        elem = { reg: r, ty: STR };
      } else if (iter.ty.k === 'tup' && elemTy.k !== 'any') {
        elem = tupElemLoad(c, iter, i, elemTy);
        c.ins('!' + i);
      } else {
        const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i + ' as f64');
        c.ins('!' + i);
        elem = arrIndexRead(c, iter, iter.ty, { reg: iF, ty: NUM });
      }
      if (patternDecl) {
        c.storeVar(elemInfo, elem);
        const ev = c.loadVar(elemInfo);
        bindPattern(c, patternDecl.pattern, ev, { kind: patternDecl.assign ? 'assign' : 'predecl', leafTys: patternDecl.leafTys });
        c.dropV(ev);
      }
      else if (elemInfo) c.storeVar(elemInfo, elem);
      else { const t = resolveTarget(c, st.left); t.write(elem); if (t.baseReg) c.ins('!' + t.baseReg); }
      c.loops.push({ breakTo: Le, continueTo: Lc + '_INC', labels: takeLabels(c) });
      genStmt(c, st.body);
      c.loops.pop();
      if (!c.fn.terminated) c.fn.jmp(Lc + '_INC');
      c.fn.block(Lc + '_INC');
      const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
      const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1');
      c.ins('!' + cur);
      c.ins('store ' + iSlot + '+0, ' + nx + ' as u64');
      c.ins('!' + nx);
      c.fn.jmp(Lc);
      c.fn.block(LeT);
      c.fn.jmp(Le);
      c.fn.block(Le);
      c.ins('!' + i);
      c.ins('!' + iter.reg);
      c.popScope();
      return;
    }
    case 'BreakStatement': {
      if (st.label) {
        for (let i = c.loops.length - 1; i >= 0; i--) {
          if (c.loops[i].labels && c.loops[i].labels.includes(st.label.name)) { c.fn.jmp(c.loops[i].breakTo); return; }
        }
        throw unsupported('LABELED', 'break to unknown label ' + st.label.name);
      }
      const top = c.loops[c.loops.length - 1];
      if (!top) throw unsupported('BREAK', 'break outside loop');
      c.fn.jmp(top.breakTo);
      return;
    }
    case 'ContinueStatement': {
      if (st.label) {
        for (let i = c.loops.length - 1; i >= 0; i--) {
          if (c.loops[i].labels && c.loops[i].labels.includes(st.label.name)) {
            if (!c.loops[i].continueTo) throw unsupported('LABELED_CONTINUE', 'continue to non-loop label ' + st.label.name);
            c.fn.jmp(c.loops[i].continueTo);
            return;
          }
        }
        throw unsupported('LABELED', 'continue to unknown label ' + st.label.name);
      }
      const top = c.loops[c.loops.length - 1];
      if (!top || !top.continueTo) throw unsupported('CONTINUE', 'continue outside loop');
      c.fn.jmp(top.continueTo);
      return;
    }
    case 'LabeledStatement': {
      const name = st.label.name;
      if (st.body.type === 'BlockStatement') {
        // labeled block: break <label> exits the block
        const Lend = c.newLabel('LBE');
        c.loops.push({ breakTo: Lend, continueTo: null, labels: [name] });
        genStmt(c, st.body);
        c.loops.pop();
        if (!c.fn.terminated) c.fn.jmp(Lend);
        c.fn.block(Lend);
        return;
      }
      c.pendingLabels.push(name);
      genStmt(c, st.body);
      // if the body did not consume the label (not a loop/switch), the
      // label was meaningless — JS still allows it on any statement
      const ix = c.pendingLabels.indexOf(name);
      if (ix >= 0) c.pendingLabels.splice(ix, 1);
      return;
    }
    case 'SwitchStatement': {
      const disc = genExpr(c, st.discriminant);
      // (pidx-census) strictEq on a tagged-pair pointer is meaningless
      // (I08 build trap). Reject; use `as` to narrow the discriminant.
      if (disc.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'switch on any (6-7)');
      const discSlot = c.fresh('s'); c.ins(discSlot + ' = stack_alloc 8');
      c.ins('store ' + discSlot + '+0, ' + disc.reg + ' as ' + saTy(disc.ty));
      c.ins('!' + disc.reg);
      if (disc.present) c.ins('!' + disc.present);
      const Lend = c.newLabel('SWE');
      const bodyLabels = st.cases.map(() => c.newLabel('SWB'));
      const bodyT = st.cases.map(() => c.newLabel('SWBT'));
      let defaultIdx = st.cases.findIndex(cs => !cs.test);
      st.cases.forEach((cs, i) => {
        if (!cs.test) return;
        const dv = c.fresh('r'); c.ins(dv + ' = load ' + discSlot + '+0 as ' + saTy(disc.ty));
        const tv = genExpr(c, cs.test);
        // (pidx-census) a case test of any type is a tagged-pair pointer;
        // strictEq on it is meaningless (I09 build trap). Reject.
        if (tv.ty.k === 'any') throw unsupported('ANY_ESCAPE', 'switch case of any type (6-7)');
        const eq = strictEq(c, { reg: dv, ty: disc.ty }, tv, false);
        const Lnext = c.newLabel('SWN');
        c.fn.br(eq, bodyT[i], Lnext);
        c.fn.block(Lnext);
      });
      // the default jump belongs to the last test block — emit it BEFORE
      // opening the trampoline blocks (batch 2 fix: after them it landed
      // inside the final trampoline = double terminator, and the last test
      // block was left terminator-less)
      c.fn.jmp(defaultIdx >= 0 ? bodyLabels[defaultIdx] : Lend);
      st.cases.forEach((cs, i) => { if (cs.test) { c.fn.block(bodyT[i]); c.fn.jmp(bodyLabels[i]); } });
      const outerContinue = c.loops.length ? c.loops[c.loops.length - 1].continueTo : null;
      st.cases.forEach((cs, i) => {
        c.fn.block(bodyLabels[i]);
        c.loops.push({ breakTo: Lend, continueTo: outerContinue, labels: takeLabels(c) });
        c.pushScope();
        genBlock(c, cs.consequent);
        c.popScope();
        c.loops.pop();
        if (!c.fn.terminated) c.fn.jmp(i + 1 < st.cases.length ? bodyLabels[i + 1] : Lend);
      });
      c.fn.block(Lend);
      return;
    }
    case 'TryStatement': {
      if (!G.excEnabled) {
        // no throw anywhere in the program: catch is unreachable, finally
        // is plain sequencing (batch 1 behavior)
        genStmt(c, st.block);
        if (st.finalizer) genStmt(c, st.finalizer);
        return;
      }
      const hasCatch = !!st.handler;
      const hasFinally = !!st.finalizer;
      if (hasCatch && st.handler.param && st.handler.param.type !== 'Identifier')
        throw unsupported('CATCH_PATTERN', 'catch parameter pattern');
      const Lunwind = c.newLabel('XU'), Lend = c.newLabel('XE');
      c.tryStack.push({ unwind: Lunwind });
      genStmt(c, st.block);
      c.tryStack.pop();
      if (!c.fn.terminated) {
        if (hasFinally) genStmt(c, st.finalizer);
        if (!c.fn.terminated) c.fn.jmp(Lend);
      }
      c.fn.block(Lunwind);
      if (hasCatch) {
        excSetFlag(c, false);
        const val = rtVarLoad(c, 'exc:value');
        const Lcu = hasFinally ? c.newLabel('XCU') : null;
        if (hasFinally) c.tryStack.push({ unwind: Lcu });
        c.pushScope();
        if (st.handler.param) {
          const info = c.allocVar(st.handler.param.name, NUM, {});
          c.storeVar(info, val);
        } else c.dropV(val);
        genStmt(c, st.handler.body);
        c.popScope();
        if (hasFinally) c.tryStack.pop();
        if (!c.fn.terminated) {
          if (hasFinally) genStmt(c, st.finalizer);
          if (!c.fn.terminated) c.fn.jmp(Lend);
        }
        if (hasFinally) {
          // a throw inside the catch body lands here: finally runs, then
          // the new exception keeps propagating
          c.fn.block(Lcu);
          genFinallyUnwind(c, st.finalizer);
        }
      } else {
        // finally-only: run it under a cleared flag (payload parked),
        // then keep propagating the pending throw
        genFinallyUnwind(c, st.finalizer);
      }
      c.fn.block(Lend);
      return;
    }
    case 'ThrowStatement': {
      const a = st.argument;
      const at = a ? typeOfExpr(c, a) : UNDEF;
      if ((a && a.type === 'NewExpression' && isId(a.callee, 'Error')) || at.k === 'str' || (at.k === 'lit' && at.base.k === 'str'))
        throw new Reject('UNSUPPORTED_ERROR_MESSAGE', 'throw: string-message surface undecided (6-3)');
      if (!a || !(at.k === 'num' || at.k === 'enum' || (at.k === 'lit' && at.base.k === 'num')))
        throw unsupported('THROW_TYPE', 'throw of ' + (a ? at.k : 'nothing') + ' (only number payloads, 6-3)');
      const v = genExpr(c, a);
      rtVarStore(c, 'exc:value', v);
      excSetFlag(c, true);
      const top = c.tryStack[c.tryStack.length - 1];
      if (top) {
        const f = rtVarLoad(c, 'exc:active');
        const Ldead = c.newLabel('XD');
        excBrToUnwind(c, f.reg, top.unwind, Ldead);
      }
      excBail(c);
      return;
    }
    case 'ClassDeclaration': case 'TSEnumDeclaration': case 'TSInterfaceDeclaration':
    case 'TSTypeAliasDeclaration': case 'TSModuleDeclaration': case 'ImportDeclaration':
      return;
    case 'ExportNamedDeclaration':
      if (st.declaration) genStmt(c, st.declaration);
      return;
    case 'ExportDefaultDeclaration':
      if (st.declaration && st.declaration.type !== 'Identifier') genStmt(c, st.declaration);
      return;
    // LabeledStatement is handled earlier in this switch
    default: throw unsupported('STMT_' + st.type, 'statement form ' + st.type);
  }
}
// ---------------- destructuring (batch 2) ----------------
// Patterns bind from an already-evaluated source value. Element/field
// extraction is bounds-aware: a missing element reads as the undefined
// sentinel (which is what triggers AssignmentPattern defaults). Note the
// 6-2 sentinel merges null and undefined, so defaults also fire on null —
// recorded divergence, same family as the sentinel decision itself.
export function elemTyOf(srcTy, i) {
  if (!srcTy) return ANY;
  if (srcTy.k === 'arr') return srcTy.elem;
  if (srcTy.k === 'tup') return srcTy.elems[i] || ANY;
  if (srcTy.k === 'str') return STR;
  return ANY;
}
export function patternLeafTypes(c, pattern, srcTy, out) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier': out.set(pattern, srcTy); return;
    case 'MemberExpression': out.set(pattern, typeOfExpr(c, pattern)); return;
    case 'AssignmentPattern': patternLeafTypes(c, pattern.left, srcTy, out); return;
    case 'ArrayPattern':
      pattern.elements.forEach((el, i) => {
        if (!el) return;
        if (el.type === 'RestElement') { out.set(el.argument, arrT(elemTyOf(srcTy, 0))); return; }
        patternLeafTypes(c, el, elemTyOf(srcTy, i), out);
      });
      return;
    case 'ObjectPattern': {
      const used = new Set();
      for (const p of pattern.properties) {
        if (p.type === 'RestElement') {
          out.set(p.argument, objRestType(c, srcTy, used));
          return;
        }
        const kn = p.computed ? null : (p.key.name || (p.key.type === 'Literal' ? String(p.key.value) : null));
        if (kn != null) used.add(kn);
        patternLeafTypes(c, p.value, fieldTyOf(c, srcTy, kn), out);
      }
      return;
    }
    default: return;
  }
}
export function fieldTyOf(c, srcTy, name) {
  if (!srcTy || name == null) return ANY;
  if (srcTy.k === 'obj') {
    const fi = findField(srcTy.fields, name);
    if (fi < 0) return UNDEF;
    const f = srcTy.fields[fi];
    return f.opt ? optT(f.ty) : f.ty;
  }
  if (srcTy.k === 'cls') {
    const ci = findClass(c.fc, srcTy.name);
    if (!ci) return ANY;
    const lay = classLayout(ci);
    const fi = lay.fields.findIndex(f => f.name === name);
    if (fi < 0) return UNDEF;
    const f = lay.fields[fi];
    return fieldIsOpt(f) ? optT(fieldInner(f)) : f.ty;
  }
  return ANY;
}
export function objRestType(c, srcTy, used) {
  let fields = null;
  if (srcTy && srcTy.k === 'obj') fields = srcTy.fields;
  else if (srcTy && srcTy.k === 'cls') { const ci = findClass(c.fc, srcTy.name); if (ci) fields = classLayout(ci).fields; }
  if (!fields) return ANY;
  const rest = fields.filter(f => f.symId == null && !used.has(f.name)).map(f => ({ name: f.name, ty: fieldInner(f), opt: fieldIsOpt(f) }));
  return objT(rest);
}
export function undefValue(c, ty) {
  if (ty && ty.k === 'opt') return { reg: c.undefSentinel(ty.inner), ty, present: c.constI64(0) };
  return { reg: c.undefSentinel(ty || ANY), ty: ty || ANY };
}
export function extractElem(c, srcVal, i, elemTy) {
  const srcTy = srcVal.ty;
  if (srcTy.k === 'tup') {
    if (i >= srcTy.elems.length) return undefValue(c, elemTy);
    // load with the element's own type (arrIndexRead would load as ptr,
    // which corrupts numeric elements at the LLVM backend)
    const inner = elemTy.k === 'opt' ? elemTy.inner : elemTy;
    const p = c.fresh('r');
    c.ins(p + ' = ptr_add ' + srcVal.reg + ', ' + (i * 8));
    const v = c.fresh('r');
    c.ins(v + ' = load ' + p + '+0 as ' + saTy(inner));
    c.ins('!' + p);
    if (elemTy.k === 'opt') return { reg: v, ty: elemTy, present: c.constI64(1) };
    return { reg: v, ty: elemTy };
  }
  if (srcTy.k === 'arr' || srcTy.k === 'str') {
    const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
    const pslot = elemTy.k === 'opt' ? (() => { const s = c.fresh('s'); c.ins(s + ' = stack_alloc 8'); return s; })() : null;
    const len = c.fresh('r'); c.ins(len + ' = load ' + srcVal.reg + '+0 as u64');
    const ii = c.constI64(i);
    const inb = c.fresh('r'); c.ins(inb + ' = ult ' + ii + ', ' + len);
    c.ins('!' + len);
    const Lr = c.newLabel('DER'), Lm = c.newLabel('DEM'), Lx = c.newLabel('DEX');
    c.fn.br(inb, Lr, Lx);
    c.fn.block(Lr);
    let v;
    if (srcTy.k === 'arr') {
      const idxF = c.fresh('r'); c.ins(idxF + ' = sitofp ' + ii + ' as f64');
      v = arrIndexRead(c, srcVal, srcTy, { reg: idxF, ty: NUM });
    } else {
      const a = c.fresh('r'); c.ins(a + ' = add ' + ii + ', 1');
      const r = c.fresh('r');
      c.ins(r + ' = call @__ts_str_slice(' + srcVal.reg + ', ' + ii + ', ' + a + ')');
      c.ins('!' + a);
      v = { reg: r, ty: STR };
    }
    c.ins('!' + ii);
    c.ins('store ' + slot + '+0, ' + v.reg + ' as ' + saTy(elemTy.k === 'opt' ? elemTy.inner : elemTy));
    c.ins('!' + v.reg);
    if (pslot) { c.ins('store ' + pslot + '+0, ' + (v.present || '1') + ' as i64'); if (v.present) c.ins('!' + v.present); }
    c.fn.jmp(Lm);
    c.fn.block(Lx);
    c.ins('!' + ii);
    const z = undefValue(c, elemTy);
    c.ins('store ' + slot + '+0, ' + z.reg + ' as ' + saTy(elemTy.k === 'opt' ? elemTy.inner : elemTy));
    c.ins('!' + z.reg);
    if (pslot) { c.ins('store ' + pslot + '+0, 0 as i64'); if (z.present) c.ins('!' + z.present); }
    c.fn.jmp(Lm);
    c.fn.block(Lm);
    const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as ' + saTy(elemTy.k === 'opt' ? elemTy.inner : elemTy));
    if (pslot) { const p = c.fresh('r'); c.ins(p + ' = load ' + pslot + '+0 as i64'); return { reg: out, ty: elemTy, present: p }; }
    return { reg: out, ty: elemTy };
  }
  throw unsupported('DESTRUCTURING_SRC', 'destructuring source of type ' + srcTy.k);
}
export function extractField(c, srcVal, name) {
  const srcTy = srcVal.ty;
  let fields = null, baseOff = 0;
  if (srcTy.k === 'obj') { fields = srcTy.fields; baseOff = 0; }
  else if (srcTy.k === 'cls') {
    const ci = findClass(c.fc, srcTy.name);
    if (!ci) throw unsupported('DESTRUCTURING_SRC', 'unknown class ' + srcTy.name);
    fields = classLayout(ci).fields; baseOff = 8;
  } else throw unsupported('DESTRUCTURING_SRC', 'field destructuring on ' + srcTy.k);
  const fi = findField(fields, name);
  if (fi < 0) return undefValue(c, UNDEF);
  const f = fields[fi];
  const off = baseOff + fieldOffset(fields, fi);
  const inner = fieldInner(f);
  const v = c.fresh('r');
  c.ins(v + ' = load ' + srcVal.reg + '+' + off + ' as ' + saTy(inner));
  if (fieldIsOpt(f)) {
    const p = c.fresh('r');
    c.ins(p + ' = load ' + srcVal.reg + '+' + (off + 8) + ' as i64');
    return { reg: v, ty: optT(inner), present: p };
  }
  return { reg: v, ty: f.ty };
}
export function isUndefCond(c, val) {
  // returns an i1 register: 1 iff val is the undefined sentinel of its type
  const t = val.ty;
  if (t.k === 'opt') { const r = c.fresh('r'); c.ins(r + ' = eq ' + (val.present || '1') + ', 0'); return r; }
  if (t.k === 'num' || t.k === 'enum' || (t.k === 'lit' && t.base.k === 'num')) {
    const b = c.fresh('r'); c.ins(b + ' = bitcast ' + val.reg + ' as i64');
    const r = c.fresh('r'); c.ins(r + ' = eq ' + b + ', ' + UNDEF_NUM_BITS); c.ins('!' + b); return r;
  }
  if (t.k === 'bool') { const r = c.fresh('r'); c.ins(r + ' = eq ' + val.reg + ', -1'); return r; }
  if (t.k === 'null' || t.k === 'undef') { const r = c.fresh('r'); c.ins(r + ' = 1'); return r; }
  const r = c.fresh('r'); c.ins(r + ' = eq ' + val.reg + ', 0'); return r;
}
export function applyDefault(c, val, defNode, ty) {
  if (!defNode) return val;
  const cond = isUndefCond(c, val);
  const slot = c.fresh('s'); c.ins(slot + ' = stack_alloc 8');
  const pslot = ty.k === 'opt' ? (() => { const s = c.fresh('s'); c.ins(s + ' = stack_alloc 8'); return s; })() : null;
  const inner = ty.k === 'opt' ? ty.inner : ty;
  const Lt = c.newLabel('DDT'), Lf = c.newLabel('DDF'), Lm = c.newLabel('DDM');
  c.fn.br(cond, Lt, Lf);
  c.fn.block(Lt);
  c.dropV(val);
  let dv = genExpr(c, defNode);
  dv = c.coerce(dv, ty);
  c.ins('store ' + slot + '+0, ' + dv.reg + ' as ' + saTy(inner));
  c.ins('!' + dv.reg);
  if (pslot) { c.ins('store ' + pslot + '+0, ' + (dv.present || '1') + ' as i64'); if (dv.present) c.ins('!' + dv.present); }
  c.fn.jmp(Lm);
  c.fn.block(Lf);
  c.ins('store ' + slot + '+0, ' + val.reg + ' as ' + saTy(inner));
  c.ins('!' + val.reg);
  if (pslot) { c.ins('store ' + pslot + '+0, ' + (val.present || '1') + ' as i64'); if (val.present) c.ins('!' + val.present); }
  c.fn.jmp(Lm);
  c.fn.block(Lm);
  const out = c.fresh('r'); c.ins(out + ' = load ' + slot + '+0 as ' + saTy(inner));
  if (pslot) { const p = c.fresh('r'); c.ins(p + ' = load ' + pslot + '+0 as i64'); return { reg: out, ty, present: p }; }
  return { reg: out, ty };
}
export function arrPushVal(c, arrSlot, val, arrTy) {
  const cur0 = c.fresh('r'); c.ins(cur0 + ' = load ' + arrSlot + '+0 as ptr');
  const len = c.fresh('r'); c.ins(len + ' = load ' + cur0 + '+0 as u64');
  const cap = c.fresh('r'); c.ins(cap + ' = load ' + cur0 + '+8 as u64');
  const full = c.fresh('r'); c.ins(full + ' = eq ' + len + ', ' + cap);
  c.ins('!' + cap);
  const Lg = c.newLabel('PVG'), Lm = c.newLabel('PVM'), Lm0 = c.newLabel('PVM0');
  c.fn.br(full, Lg, Lm0);
  c.fn.block(Lm0);
  c.ins('!' + cur0);
  c.fn.jmp(Lm);
  c.fn.block(Lg);
  const grown = c.fresh('r');
  c.ins(grown + ' = call @__ts_arr_grow(' + cur0 + ')');
  c.ins('!' + cur0);
  c.ins('store ' + arrSlot + '+0, ' + grown + ' as ptr');
  c.ins('!' + grown);
  c.fn.jmp(Lm);
  c.fn.block(Lm);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + arrSlot + '+0 as ptr');
  const lenF = c.fresh('r'); c.ins(lenF + ' = sitofp ' + len + ' as f64');
  c.ins('!' + len);
  arrIndexWrite(c, { reg: cur, ty: arrTy }, arrTy, { reg: lenF, ty: NUM }, val);
  c.ins('!' + cur);
}
export function extractRest(c, srcVal, fromIdx, elemTy) {
  const arrTy = arrT(elemTy);
  const arr = buildArray(c, [], elemTy);
  const arrSlot = c.fresh('s'); c.ins(arrSlot + ' = stack_alloc 8');
  c.ins('store ' + arrSlot + '+0, ' + arr + ' as ptr'); c.ins('!' + arr);
  const srcTy = srcVal.ty;
  const iSlot = c.fresh('s'); c.ins(iSlot + ' = stack_alloc 8');
  c.ins('store ' + iSlot + '+0, ' + fromIdx + ' as u64');
  const Lc = c.newLabel('DRC'), Lb = c.newLabel('DRB'), Le = c.newLabel('DRE');
  c.fn.jmp(Lc);
  c.fn.block(Lc);
  const len = c.fresh('r');
  if (srcTy.k === 'tup') c.ins(len + ' = ' + srcTy.elems.length);
  else c.ins(len + ' = load ' + srcVal.reg + '+0 as u64');
  const i = c.fresh('r'); c.ins(i + ' = load ' + iSlot + '+0 as u64');
  const more = c.fresh('r'); c.ins(more + ' = ult ' + i + ', ' + len);
  c.ins('!' + len);
  c.fn.br(more, Lb, Le);
  c.fn.block(Lb);
  const iF = c.fresh('r'); c.ins(iF + ' = sitofp ' + i + ' as f64');
  let elem;
  if (srcTy.k === 'str') {
    const i2 = c.fresh('r'); c.ins(i2 + ' = load ' + iSlot + '+0 as u64');
    const a = c.fresh('r'); c.ins(a + ' = add ' + i2 + ', 1');
    const r = c.fresh('r');
    c.ins(r + ' = call @__ts_str_slice(' + srcVal.reg + ', ' + i2 + ', ' + a + ')');
    c.ins('!' + i2); c.ins('!' + a); c.ins('!' + iF);
    elem = { reg: r, ty: STR };
  } else if (srcTy.k === 'tup') {
    c.ins('!' + iF);
    elem = tupElemLoad(c, srcVal, i, elemTy);
  } else {
    elem = arrIndexRead(c, srcVal, srcTy, { reg: iF, ty: NUM });
    if (elem.ty !== elemTy && elemTy.k !== 'any') elem = { reg: elem.reg, ty: elemTy, present: elem.present };
  }
  arrPushVal(c, arrSlot, elem, arrTy);
  const cur = c.fresh('r'); c.ins(cur + ' = load ' + iSlot + '+0 as u64');
  const nx = c.fresh('r'); c.ins(nx + ' = add ' + cur + ', 1');
  c.ins('!' + cur);
  c.ins('store ' + iSlot + '+0, ' + nx + ' as u64');
  c.ins('!' + nx);
  c.ins('!' + i);
  c.fn.jmp(Lc);
  c.fn.block(Le);
  c.ins('!' + i);
  const out = c.fresh('r'); c.ins(out + ' = load ' + arrSlot + '+0 as ptr');
  return { reg: out, ty: arrTy };
}
export function tupElemLoad(c, srcVal, iReg, elemTy) {
  // dynamic-index tuple element load with the element's own type
  // (arrIndexRead's tuple path loads as ptr, corrupting numeric elements)
  const inner = elemTy.k === 'opt' ? elemTy.inner : elemTy;
  const eo = c.fresh('r'); c.ins(eo + ' = mul ' + iReg + ', 8');
  const p = c.fresh('r'); c.ins(p + ' = ptr_add ' + srcVal.reg + ', ' + eo);
  c.ins('!' + eo);
  const v = c.fresh('r');
  c.ins(v + ' = load ' + p + '+0 as ' + saTy(inner));
  c.ins('!' + p);
  if (elemTy.k === 'opt') return { reg: v, ty: elemTy, present: c.constI64(1) };
  return { reg: v, ty: elemTy };
}
export function extractObjRest(c, srcVal, used, restTy) {
  const srcTy = srcVal.ty;
  let fields = null, baseOff = 0;
  if (srcTy.k === 'obj') { fields = srcTy.fields; baseOff = 0; }
  else if (srcTy.k === 'cls') { const ci = findClass(c.fc, srcTy.name); if (!ci) throw unsupported('DESTRUCTURING_SRC', 'unknown class'); fields = classLayout(ci).fields; baseOff = 8; }
  else throw unsupported('DESTRUCTURING_SRC', 'object rest on ' + srcTy.k);
  const restFields = fields.filter(f => f.symId == null && !used.has(f.name));
  const outTy = restTy && restTy.k === 'obj' ? restTy : objT(restFields.map(f => ({ name: f.name, ty: fieldInner(f), opt: fieldIsOpt(f) })));
  const blk = c.fresh('r');
  c.ins(blk + ' = alloc ' + Math.max(8, fieldsSize(outTy.fields)));
  restFields.forEach((f, ri) => {
    const srcOff = baseOff + fieldOffset(fields, fields.indexOf(f));
    const dstOff = fieldOffset(outTy.fields, ri);
    const inner = fieldInner(f);
    const v = c.fresh('r');
    c.ins(v + ' = load ' + srcVal.reg + '+' + srcOff + ' as ' + saTy(inner));
    c.ins('store ' + blk + '+' + dstOff + ', ' + v + ' as ' + saTy(inner));
    c.ins('!' + v);
    if (fieldIsOpt(f)) {
      const p = c.fresh('r');
      c.ins(p + ' = load ' + srcVal.reg + '+' + (srcOff + 8) + ' as i64');
      c.ins('store ' + blk + '+' + (dstOff + 8) + ', ' + p + ' as i64');
      c.ins('!' + p);
    }
  });
  return { reg: blk, ty: outTy };
}
export function bindPattern(c, pattern, srcVal, mode) {
  // mode: {kind:'decl'|'rt'|'assign'|'predecl', prefix?, leafTys: Map}
  const leaf = (node, val) => {
    const ty = mode.leafTys.get(node) || val.ty;
    const v = ty && ty.k !== 'any' ? c.coerce(val, ty) : val;
    if (mode.kind === 'decl') {
      const info = c.allocVar(node.name, ty || ANY, { cell: c.capturedNames ? c.capturedNames.has(node.name) : false });
      c.storeVar(info, v);
    } else if (mode.kind === 'predecl') {
      const info = c.lookup(node.name);
      if (!info) throw unsupported('DESTRUCTURING', 'predeclared binding missing for ' + node.name);
      c.storeVar(info, v);
    } else if (mode.kind === 'rt') {
      rtVarStore(c, mode.prefix + node.name, v);
    } else { // assign
      const t = resolveTarget(c, node);
      t.write(v);
      if (t.baseReg) c.ins('!' + t.baseReg);
    }
  };
  const rec = (pat, val) => {
    switch (pat.type) {
      case 'Identifier': case 'MemberExpression': leaf(pat, val); return;
      case 'AssignmentPattern': {
        const ty = mode.leafTys.get(pat.left) || val.ty;
        const dv = applyDefault(c, val, pat.right, ty);
        rec(pat.left, dv);
        return;
      }
      case 'ArrayPattern': {
        pat.elements.forEach((el, i) => {
          if (!el) return;
          if (el.type === 'RestElement') {
            const restTy = mode.leafTys.get(el.argument) || arrT(elemTyOf(val.ty, 0));
            const rv = extractRest(c, val, i, restTy.k === 'arr' ? restTy.elem : ANY);
            rec(el.argument, rv);
            return;
          }
          const ev = extractElem(c, val, i, elemTyOf(val.ty, i));
          rec(el, ev);
        });
        return;
      }
      case 'ObjectPattern': {
        const used = new Set();
        for (const p of pat.properties) {
          if (p.type === 'RestElement') {
            const restTy = mode.leafTys.get(p.argument);
            const rv = extractObjRest(c, val, used, restTy);
            rec(p.argument, rv);
            return;
          }
          if (p.computed) throw unsupported('DESTRUCTURING_COMPUTED', 'computed key in object pattern');
          const kn = p.key.name || (p.key.type === 'Literal' ? String(p.key.value) : null);
          if (kn == null) throw unsupported('DESTRUCTURING_KEY', 'object pattern key');
          used.add(kn);
          const fv = extractField(c, val, kn);
          rec(p.value, fv);
        }
        return;
      }
      default: throw unsupported('DESTRUCTURING', 'pattern form ' + pat.type);
    }
  };
  rec(pattern, srcVal);
}
export function declarePatternOnly(c, pattern, srcTy) {
  const leafTys = new Map();
  patternLeafTypes(c, pattern, srcTy, leafTys);
  const walkP = (pat) => {
    switch (pat.type) {
      case 'Identifier': {
        const ty = leafTys.get(pat) || ANY;
        c.allocVar(pat.name, ty, { cell: c.capturedNames ? c.capturedNames.has(pat.name) : false });
        return;
      }
      case 'AssignmentPattern': walkP(pat.left); return;
      case 'ArrayPattern': for (const el of pat.elements) { if (!el) continue; walkP(el.type === 'RestElement' ? el.argument : el); } return;
      case 'ObjectPattern': for (const p of pat.properties) walkP(p.type === 'RestElement' ? p.argument : p.value); return;
      default: throw unsupported('DESTRUCTURING', 'pattern form ' + pat.type);
    }
  };
  walkP(pattern);
  return leafTys;
}

export function genVarDecl(c, st) {
  for (const d of st.declarations) {
    if (d.id.type === 'ArrayPattern' || d.id.type === 'ObjectPattern') {
      if (!d.init) throw unsupported('DESTRUCTURING_NOINIT', 'destructuring declaration without initializer');
      const srcTy = d.id.typeAnnotation ? resolveTypeNode(d.id.typeAnnotation.typeAnnotation, c.fc, new Set()) : typeOfExpr(c, d.init);
      let v;
      if ((srcTy.k === 'tup' || srcTy.k === 'arr') && d.init.type === 'ArrayExpression') v = genArrayLiteral(c, d.init, srcTy);
      else if (d.init.type === 'ObjectExpression' && srcTy.k === 'obj') v = genObjectLiteral(c, d.init, srcTy);
      else v = genExpr(c, d.init);
      const leafTys = new Map();
      patternLeafTypes(c, d.id, srcTy, leafTys);
      excRouteIfThrown(c, v);
      bindPattern(c, d.id, v, { kind: 'decl', leafTys });
      c.dropV(v);
      continue;
    }
    if (d.id.type !== 'Identifier') throw unsupported('DESTRUCTURING', 'destructuring declaration');
    const name = d.id.name;
    let ty = ANY;
    if (d.id.typeAnnotation) ty = resolveTypeNode(d.id.typeAnnotation.typeAnnotation, c.fc, new Set());
    else if (d.init) ty = typeOfExpr(c, d.init);
    const cell = c.capturedNames ? c.capturedNames.has(name) : false;
    let symId = undefined;
    if (d.init && d.init.type === 'CallExpression' && isId(d.init.callee, 'Symbol')) symId = G.symDecls++;
    const info = c.allocVar(name, ty, { cell, symId });
    if (d.init) {
      let v;
      if ((ty.k === 'tup' || ty.k === 'arr') && d.init.type === 'ArrayExpression') v = genArrayLiteral(c, d.init, ty);
      else if (d.init.type === 'ObjectExpression' && ty.k === 'obj') v = genObjectLiteral(c, d.init, ty);
      else if ((d.init.type === 'ArrowFunctionExpression' || d.init.type === 'FunctionExpression') && ty.k === 'fn') v = genFnValueInternal(c, d.init, ty, null);
      else v = genExpr(c, d.init);
      excRouteIfThrown(c, v);
      c.storeVar(info, v);
    } else {
      const z = zeroValue(c, ty);
      if (z) c.storeVar(info, z);
    }
  }
}

// ---------------- function building ----------------
export function buildFunction(job) {
  let node = null, fnTy = job.fnTy, fnKind = job.kind, ci = job.ci || null, md = job.md || null;
  if (job.kind === 'fn') {
    node = job.fd.impl ? job.fd.impl.node : null;
    if (!node) { // overload-only declaration: emit a stub returning the undefined sentinel
      const fn = new Fn(job.saName, ['rt: ptr', 'env: ptr', 'self: ptr'], 'void');
      fn.block('L_ENTRY');
      fn.ins('!rt'); fn.ins('!env'); fn.ins('!self');
      fn.ins('return');
      return fn.render();
    }
  } else if (job.kind === 'method') {
    node = md.node.value;
    if (md.node.static) fnKind = 'static';
  } else if (job.kind === 'ctor') {
    node = ci.ctor ? ci.ctor.node.value : null;
    fnTy = substFnTy(ctorFnTy(ci, { fc: ci.fc }), job.typeEnv);
    fnKind = 'ctor';
  } else if (job.kind === 'closure') {
    node = job.node;
  }
  // validate params
  const rawParams = node ? (node.params || []) : [];
  for (const p of rawParams) {
    let q = p;
    if (q.type === 'AssignmentPattern') q = q.left;
    if (q.type === 'RestElement') q = q.argument;
    if (q.type === 'TSParameterProperty') q = q.parameter;
    if (q.type !== 'Identifier') throw unsupported('PARAM_PATTERN', 'destructured parameter');
  }
  const saParams = ['rt: ptr', 'env: ptr', 'self: ptr'];
  const argRegs = [];
  fnTy.params.forEach((p, i) => {
    if (p.rest) { const r = 'a' + i; saParams.push(r + ': ptr'); argRegs.push([r]); }
    else if (p.ty.k === 'opt') { const r = 'a' + i; saParams.push(r + ': ' + saTy(p.ty.inner)); saParams.push(r + 'p: i64'); argRegs.push([r, r + 'p']); }
    else { const r = 'a' + i; saParams.push(r + ': ' + saTy(p.ty)); argRegs.push([r]); }
  });
  const retTy = fnKind === 'ctor' ? VOID : fnTy.ret;
  const saRet = retTy.k === 'void' ? 'void' : (retTy.k === 'opt' ? 'ptr' : saTy(retTy));
  const fn = new Fn(job.saName, saParams, saRet);
  fn.block('L_ENTRY');
  const c = new Ctx(job.fc, {
    fn, retTy, fnKind, clsName: job.clsName || (ci ? ci.name : null),
    captures: job.captures || new Map(), typeEnv: job.typeEnv || {},
    superName: ci ? ci.superName : null, isCtor: fnKind === 'ctor',
  });
  c.capturedNames = capturedNamesOf(c, node && node.body && node.body.type === 'BlockStatement' ? node.body.body : [], []);
  // bind params
  fnTy.params.forEach((p, i) => {
    const regs = argRegs[i];
    const info = c.allocVar(p.name, p.ty, { cell: c.capturedNames.has(p.name) });
    if (p.ty.k === 'opt') {
      c.ins('store ' + info.slot + '+0, ' + regs[0] + ' as ' + saTy(p.ty.inner));
      c.ins('!' + regs[0]);
      c.ins('store ' + info.pslot + '+0, ' + regs[1] + ' as i64');
      c.ins('!' + regs[1]);
    } else {
      c.storeVar(info, { reg: regs[0], ty: p.ty });
    }
    if (p.def) {
      // if the incoming value is the undefined sentinel, evaluate the default
      const cur = c.loadVar(info);
      const isU = c.isUndef(cur);
      const Ld = c.newLabel('DEF'), Le = c.newLabel('DEFE'), LeT = c.newLabel('DEFET');
      c.fn.br(isU, Ld, LeT);
      c.fn.block(Ld);
      const dv = genExpr(c, p.def);
      c.storeVar(info, dv);
      c.fn.jmp(Le);
      c.fn.block(LeT);
      c.fn.jmp(Le);
      c.fn.block(Le);
    }
  });
  let ctorState = null;
  if (fnKind === 'ctor') ctorState = genCtorPrologue(c, ci, job);
  // body
  if (node && node.body) {
    if (node.body.type === 'BlockStatement') {
      const stmts = node.body.body;
      if (fnKind === 'ctor' && ctorState && ctorState.firstIsSuper && stmts.length) {
        genStmt(c, stmts[0]);
        c.ctorFieldInit();
        genBlock(c, stmts.slice(1));
      } else {
        genBlock(c, stmts);
      }
    } else {
      const v = genExpr(c, node.body);
      if (fnKind === 'ctor') { c.dropV(v); }
      else genReturnValue(c, v);
    }
  }
  if (!fn.terminated) {
    if (fnKind === 'ctor' || retTy.k === 'void') {
      exitDrops(c, null);
      fn.ret(null);
    } else {
      genReturn(c, { argument: null });
    }
  }
  return fn.render();
}
export function genCtorPrologue(c, ci, job) {
  const lay = classLayout(ci);
  // field initializers run after super() — but super() is the first body
  // statement; to keep ordering simple, initializers are emitted here and a
  // leading super() call in the body is hoisted by genBlock order: we emit
  // initializers first only when there is no explicit super call.
  const bodyStmts = ci.ctor && ci.ctor.node.value && ci.ctor.node.value.body ? ci.ctor.node.value.body.body : [];
  const firstIsSuper = bodyStmts.length && bodyStmts[0].type === 'ExpressionStatement' &&
    bodyStmts[0].expression.type === 'CallExpression' && bodyStmts[0].expression.callee.type === 'Super';
  c.ctorFieldInit = () => {
    // param properties first (they are assigned right after super)
    for (const f of lay.fields) {
      if (!f.paramProp) continue;
      const pv = c.lookup(f.paramName);
      if (pv) {
        const v = c.loadVar(pv);
        storeFieldRaw(c, 'self', lay.fields, f, v);
      }
    }
    for (const chainCi of lay.chain) {
      for (const f of chainCi.ownFields) {
        if (f.paramProp || f.declare) continue;
        const idx = lay.fields.indexOf(f);
        void idx;
        if (f.init) {
          const v = genExpr(c, f.init);
          storeFieldRaw(c, 'self', lay.fields, f, v);
        } else {
          const z = zeroValue(c, f.ty);
          if (z) storeFieldRaw(c, 'self', lay.fields, f, z);
        }
      }
    }
  };
  if (!firstIsSuper) {
    if (ci.superName) {
      const baseCi = findClass(c.fc, ci.superName);
      const info = ensureCtor(baseCi, {});
      emitCall(c, '@' + info.saName, null, '0', 'self', { out: [], extra: [] }, VOID);
    }
    c.ctorFieldInit();
    c.ctorFieldInitDone = true;
  }
  return { firstIsSuper };
}
export function storeFieldRaw(c, baseReg, fields, f, v) {
  const idx = fields.findIndex(x => x === f || (x.name === f.name && x.symId === f.symId));
  const off = 8 + fieldOffset(fields, idx);
  const fty = (c.typeEnv && Object.keys(c.typeEnv).length) ? substType(f.ty, c.typeEnv) : f.ty;
  const cv = c.coerce(v, fieldIsOpt(f) ? optT(fty) : fty);
  c.ins('store ' + baseReg + '+' + off + ', ' + cv.reg + ' as ' + saTy(fty));
  c.ins('!' + cv.reg);
  if (fieldIsOpt(f)) {
    c.ins('store ' + baseReg + '+' + (off + 8) + ', ' + (cv.present || '1') + ' as i64');
    if (cv.present) c.ins('!' + cv.present);
  }
}

// ---------------- file loading ----------------
export function collectNamespaces(fc, stmts, prefix) {
  for (const st of stmts) {
    if (st.type === 'TSModuleDeclaration' && st.id && st.id.type === 'Identifier') {
      const qn = prefix ? prefix + '_' + st.id.name : st.id.name;
      fc.namespaces.add(qn);
      fc.nsRoots.add(st.id.name);
      if (st.body && st.body.type === 'TSModuleBlock') collectNamespaces(fc, st.body.body, qn);
    }
    if (st.type === 'ExportNamedDeclaration' && st.declaration) collectNamespaces(fc, [st.declaration], prefix);
  }
}
export function collectRtVars(fc) {
  const probeFn = new Fn('__probe', [], 'void');
  const probe = new Ctx(fc, { fn: probeFn, retTy: VOID });
  const regVar = (key, name, idNode, initNode, ambient, forcedTy) => {
    let ty = ANY;
    if (forcedTy) ty = forcedTy;
    else if (idNode && idNode.typeAnnotation) ty = resolveTypeNode(idNode.typeAnnotation.typeAnnotation, fc, new Set());
    else if (initNode) ty = typeOfExpr(probe, initNode);
    G.rtVars.set(key, { key, ty, initNode, fc, name, ambient: !!ambient });
    rtSlot(key);
    if (ty.k === 'opt') rtSlot(key + '#p');
  };
  const visitVars = (stmts, keyPrefix, nsQn) => {
    for (const st of stmts) {
      if (st.type === 'VariableDeclaration') {
        for (const d of st.declarations) {
          if (d.id.type === 'Identifier') regVar(keyPrefix + d.id.name, d.id.name, d.id, d.init, st.declare && !d.init);
          else if (d.id.type === 'ArrayPattern' || d.id.type === 'ObjectPattern') {
            // destructured module vars: register each leaf so later reads
            // resolve; leaf types come from the init expression's shape
            const initTy = d.init ? typeOfExpr(probe, d.init) : ANY;
            const leaves = new Map();
            patternLeafTypes(probe, d.id, initTy, leaves);
            for (const [leafNode, lty] of leaves) {
              if (leafNode.type === 'Identifier') regVar(keyPrefix + leafNode.name, leafNode.name, null, null, false, lty);
            }
          }
        }
      } else if (st.type === 'ExportNamedDeclaration' && st.declaration) {
        visitVars([st.declaration], keyPrefix, nsQn);
      } else if (st.type === 'TSModuleDeclaration' && st.body && st.body.type === 'TSModuleBlock') {
        const qn = nsQn ? nsQn + '_' + st.id.name : st.id.name;
        visitVars(st.body.body, 'ns:' + qn + ':', qn);
      }
    }
  };
  visitVars(fc.program.body, 'mod:' + fc.prefix + ':', null);
  // statics
  for (const ci of fc.classes.values()) {
    for (const f of ci.statics.fields) {
      const key = 'static:' + ci.name + ':' + f.name;
      G.rtVars.set(key, { key, ty: fieldIsOpt(f) ? optT(f.ty) : f.ty, initNode: f.init, fc, name: f.name, ci });
      rtSlot(key);
      if (fieldIsOpt(f)) rtSlot(key + '#p');
    }
  }
}
export function resolveImportPath(fc, spec) {
  if (!spec.startsWith('.')) throw unsupported('IMPORT_BARE', 'bare import ' + spec);
  const base = path.resolve(fc.dir, spec);
  for (const cand of [base + '.ts', base + '.tsx', base + '.tsa', base, path.join(base, 'index.ts'), path.join(base, 'index.tsa')]) {
    if (fs.existsSync(cand)) return cand;
  }
  throw new Reject('IMPORT_NOT_FOUND', spec);
}
export function loadFile(absPath) {
  if (G.files.has(absPath)) return G.files.get(absPath);
  const src = fs.readFileSync(absPath, 'utf8');
  const res = absPath.endsWith('.tsa') ? parseSync(absPath, src, { lang: 'ts' }) : parseSync(absPath, src);
  if (res.errors && res.errors.length) throw new Reject('PARSE_ERROR', absPath + ': ' + JSON.stringify(res.errors[0]).slice(0, 200));
  const program = res.program;
  const fc = {
    path: absPath, dir: path.dirname(absPath),
    prefix: sanitize(path.basename(absPath).replace(/\.(tsx?|tsa)$/, '')),
    program, functions: new Map(), classes: new Map(), enums: new Map(),
    ifaces: new Map(), aliases: new Map(), symbols: new Map(),
    imports: new Map(), importedTypes: new Map(), classNames: new Set(),
    namespaces: new Set(), nsRoots: new Set(),
  };
  G.files.set(absPath, fc);
  for (const n of walkAll(program)) if (n.type === 'ClassDeclaration' && n.id) fc.classNames.add(n.id.name);
  collectNamespaces(fc, program.body, '');
  for (const st of program.body) {
    if (st.type !== 'ImportDeclaration') continue;
    const tfc = loadFile(resolveImportPath(fc, st.source.value));
    for (const sp of st.specifiers) {
      if (sp.type === 'ImportSpecifier') {
        const imported = sp.imported.name || sp.imported.value;
        fc.imports.set(sp.local.name, { kind: 'value', fc: tfc, imported });
        fc.importedTypes.set(sp.local.name, { fc: tfc, imported });
      } else if (sp.type === 'ImportNamespaceSpecifier') {
        fc.imports.set(sp.local.name, { kind: 'ns', fc: tfc, imported: '*' });
      } else if (sp.type === 'ImportDefaultSpecifier') {
        fc.imports.set(sp.local.name, { kind: 'value', fc: tfc, imported: 'default' });
        fc.importedTypes.set(sp.local.name, { fc: tfc, imported: 'default' });
      }
    }
  }
  collectFileDecls(fc);
  rejectScan(program, fc);
  collectRtVars(fc);
  G.order.push(absPath);
  return fc;
}
// ---------------- main assembly ----------------
export function fileCtx(fc, fn) {
  const c = new Ctx(fc, { fn, retTy: VOID, fnKind: 'main' });
  c.capturedNames = new Set();
  for (const info of G.rtVars.values()) {
    if (info.fc === fc && info.key.startsWith('mod:')) {
      c.declare(info.name, { name: info.name, ty: info.ty, rtKey: info.key, slot: null, pslot: null, cell: false });
    }
  }
  return c;
}
export function genMain(entryFc) {
  const fn = new Fn('main', [], 'i32');
  fn.block('L_ENTRY');
  const mc = fileCtx(entryFc, fn);
  mc.ins('rt = alloc __RT_SIZE__');
  const sz = mc.fresh('r');
  mc.ins(sz + ' = __RT_SIZE__');
  mc.ins('call @__ts_memzero(rt, ' + sz + ')');
  mc.ins('!' + sz);
  // string literals
  for (const lit of G.strLits) {
    const cname = strConst(lit.bytes);
    const v = mc.fresh('r');
    mc.ins(v + ' = call @__ts_str_const(&' + cname + ', ' + lit.bytes.length + ')');
    mc.ins('store rt+' + (lit.slot * 8) + ', ' + v + ' as ptr');
    mc.ins('!' + v);
  }
  // class vtables + method fv blocks (incl. decorator application)
  for (const [instKey, inst] of G.classInsts) {
    const ci = inst.ci;
    const lay = classLayout(ci);
    const c2 = fileCtx(ci.fc, fn);
    const vb = mc.fresh('r');
    mc.ins(vb + ' = alloc ' + Math.max(8, lay.vt.length * 8));
    mc.rtStore('vt:' + instKey, vb);
    mc.ins('!' + vb);
    lay.vt.forEach((entry, slotIdx) => {
      const md = entry.md;
      const fvKey = 'fv:' + instKey + ':' + entry.key;
      rtSlot(fvKey);
      if (md.abstract) {
        const vbp = mc.rtLoad('vt:' + instKey);
        mc.ins('store ' + vbp + '+' + (slotIdx * 8) + ', 0 as ptr');
        mc.ins('!' + vbp);
        return;
      }
      const ownerCi = findClass(ci.fc, md.owner) || ci;
      const info = ensureMethod(ownerCi, md, inst.tenv);
      let fv = closureValue(mc, info, null);
      // TC39 decorators: applied bottom-up (reverse source order)
      const decs = md.decorators || [];
      for (let di = decs.length - 1; di >= 0; di--) {
        const decVal = genExpr(c2, decs[di]);
        if (decVal.ty.k !== 'fn') throw unsupported('DECORATOR', 'decorator is not a function');
        const ctxObj = buildDecoratorCtx(c2, md);
        let nf = callClosureValues(c2, decVal, '0', [fv, ctxObj]);
        c2.ins('!' + decVal.reg);
        if (nf.ty.k === 'any') {
          const p = c2.fresh('r');
          c2.ins(p + ' = load ' + nf.reg + '+8 as ptr');
          c2.ins('!' + nf.reg);
          nf = { reg: p, ty: info.fnTy };
        }
        fv = nf;
      }
      mc.rtStore(fvKey, fv.reg);
      mc.ins('!' + fv.reg);
      const vbp = mc.rtLoad('vt:' + instKey);
      const fvp = mc.rtLoad(fvKey);
      mc.ins('store ' + vbp + '+' + (slotIdx * 8) + ', ' + fvp + ' as ptr');
      mc.ins('!' + fvp);
      mc.ins('!' + vbp);
    });
  }
  // static field initializers + static blocks
  for (const fc of G.files.values()) {
    for (const ci of fc.classes.values()) {
      if (!ci.statics.fields.length && !(ci.staticBlocks && ci.staticBlocks.length)) continue;
      const c2 = fileCtx(fc, fn);
      for (const f of ci.statics.fields) {
        if (!f.init) continue;
        const v = genExpr(c2, f.init);
        rtVarStore(c2, 'static:' + ci.name + ':' + f.name, v);
      }
      for (const sb of ci.staticBlocks || []) {
        for (const st of sb.body) genStmt(c2, st);
      }
    }
  }
  // per-file top-level segments in load order
  for (const p of G.order) {
    const fc = G.files.get(p);
    const c2 = fileCtx(fc, fn);
    genSegment(c2, fc.program.body, 'mod:' + fc.prefix + ':', null);
  }
  if (G.excEnabled) {
    // uncaught throw at top level: loud exit 1 via the L_TS_UNCAUGHT block
    if (!fn.terminated) fn.jmp('L_TS_OK');
    fn.block('L_TS_UNCAUGHT');
    mc.ins('!rt');
    mc.ins('return 1');
    fn.block('L_TS_OK');
  }
  mc.ins('!rt');
  mc.ins('return 0');
  return fn;
}
export function buildDecoratorCtx(c, md) {
  const kindStr = md.kind === 'get' ? 'getter' : md.kind === 'set' ? 'setter' : 'method';
  const fields = [
    { name: 'kind', ty: STR, opt: false },
    { name: 'name', ty: STR, opt: false },
  ];
  const ty = objT(fields);
  const obj = c.fresh('r');
  c.ins(obj + ' = alloc 16');
  const k = c.litStr(kindStr);
  c.ins('store ' + obj + '+0, ' + k.reg + ' as ptr');
  c.ins('!' + k.reg);
  const n = c.litStr(md.name);
  c.ins('store ' + obj + '+8, ' + n.reg + ' as ptr');
  c.ins('!' + n.reg);
  return { reg: obj, ty };
}
export function genSegment(c, stmts, keyPrefix, nsQn) {
  for (const st of stmts) {
    if (c.fn.terminated) return;
    switch (st.type) {
      case 'VariableDeclaration':
        for (const d of st.declarations) {
          if (d.id.type === 'ArrayPattern' || d.id.type === 'ObjectPattern') {
            if (!d.init) continue;
            const srcTy = d.id.typeAnnotation ? resolveTypeNode(d.id.typeAnnotation.typeAnnotation, c.fc, new Set()) : typeOfExpr(c, d.init);
            let pv;
            if ((srcTy.k === 'tup' || srcTy.k === 'arr') && d.init.type === 'ArrayExpression') pv = genArrayLiteral(c, d.init, srcTy);
            else if (d.init.type === 'ObjectExpression' && srcTy.k === 'obj') pv = genObjectLiteral(c, d.init, srcTy);
            else pv = genExpr(c, d.init);
            const leafTys = new Map();
            patternLeafTypes(c, d.id, srcTy, leafTys);
            excRouteIfThrown(c, pv);
            bindPattern(c, d.id, pv, { kind: 'rt', prefix: keyPrefix, leafTys });
            c.dropV(pv);
            continue;
          }
          if (d.id.type !== 'Identifier') throw unsupported('DESTRUCTURING', 'top-level destructuring');
          const key = keyPrefix + d.id.name;
          const info = G.rtVars.get(key);
          if (!info || !d.init) continue;
          let v;
          if ((info.ty.k === 'tup' || info.ty.k === 'arr') && d.init.type === 'ArrayExpression') v = genArrayLiteral(c, d.init, info.ty);
          else if (d.init.type === 'ObjectExpression' && info.ty.k === 'obj') v = genObjectLiteral(c, d.init, info.ty);
          else if ((d.init.type === 'ArrowFunctionExpression' || d.init.type === 'FunctionExpression') && info.ty.k === 'fn') v = genFnValueInternal(c, d.init, info.ty, null);
          else v = genExpr(c, d.init);
          excRouteIfThrown(c, v);
          rtVarStore(c, key, v);
        }
        break;
      case 'ExportNamedDeclaration':
        if (st.declaration) genSegment(c, [st.declaration], keyPrefix, nsQn);
        break;
      case 'TSModuleDeclaration':
        if (st.body && st.body.type === 'TSModuleBlock') {
          const qn = nsQn ? nsQn + '_' + st.id.name : st.id.name;
          genSegment(c, st.body.body, 'ns:' + qn + ':', qn);
        }
        break;
      case 'FunctionDeclaration': case 'ClassDeclaration': case 'TSEnumDeclaration':
      case 'TSInterfaceDeclaration': case 'TSTypeAliasDeclaration': case 'ImportDeclaration':
        break;
      default:
        genStmt(c, st);
    }
    excCheck(c);
  }
}
export function translate(entryPath) {
  const entryFc = loadFile(path.resolve(entryPath));
  // batch 2: the exception machinery is emitted only when some loaded file
  // can throw — programs without throws keep byte-identical batch-1 output.
  G.excEnabled = false;
  for (const fc of G.files.values()) {
    for (const n of walkAll(fc.program)) {
      if (n.type === 'ThrowStatement') { G.excEnabled = true; break; }
    }
    if (G.excEnabled) break;
  }
  if (G.excEnabled) {
    if (!G.rtVars.has('exc:active')) { G.rtVars.set('exc:active', { key: 'exc:active', ty: BOOL, initNode: null, fc: entryFc, name: 'exc:active' }); rtSlot('exc:active'); }
    if (!G.rtVars.has('exc:value')) { G.rtVars.set('exc:value', { key: 'exc:value', ty: NUM, initNode: null, fc: entryFc, name: 'exc:value' }); rtSlot('exc:value'); }
  }
  let mainFn = null;
  for (let iter = 0; iter < 4; iter++) {
    const litBefore = G.strLits.length;
    const instBefore = G.classInsts.size;
    mainFn = genMain(entryFc);
    while (G.fnQueue.length) {
      const job = G.fnQueue.shift();
      G.funcs.push(buildFunction(job));
    }
    if (G.strLits.length === litBefore && G.classInsts.size === instBefore) break;
  }
  const total = G.rtSlots.length * 8;
  const parts = [];
  parts.push(PRELUDE.trim());
  parts.push(PRELUDE2.trim());
  for (const cn of G.consts) parts.push(cn);
  for (const f of G.funcs) parts.push(f.trim());
  parts.push(mainFn.render().trim().replaceAll('__RT_SIZE__', String(total)));
  return parts.join('\n\n') + '\n';
}
// ---------------- CLI ----------------
const isMain = import.meta.url === 'file://' + process.argv[1];
if (isMain) {
  const [, , entry, out] = process.argv;
  if (!entry) { console.error('usage: translate.mjs <entry.ts|entry.tsa> [out.sa]'); process.exit(2); }
  try {
    const sa = translate(entry);
    if (out) fs.writeFileSync(out, sa);
    else process.stdout.write(sa);
  } catch (err) {
    if (err instanceof Reject) {
      console.error('REJECT ' + err.code + (err.detail ? ' ' + err.detail : ''));
      process.exit(3);
    }
    console.error('ERROR ' + (err && err.stack || err));
    process.exit(1);
  }
}
