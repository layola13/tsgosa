// tssla/repr.mjs -- representation table for slot absent/null encodings.
// Machine-readable form of MATRIX-GAPS.md section 1. Consumers converge
// on isAbsent/materializeAbsent instead of open-coding sentinel tests
// per slot kind (repr-matrix segment, JEV table_driven 1.0/1.0,
// scalar second_sentinel 0.83/0.85, date d31 NaN sentinel).
//
// Encoding summary:
//   num/enum : f64, absent = quiet NaN payload 1, null = payload 2
//   bool     : i64, absent = -1, null = -2 (0 false, 1 true)
//   str      : ptr, absent = 0, null = 1 (like ptr kinds)
//   ptr kinds: ptr, absent = 0, null = 1
//   date     : ptr to a mutable f64 millisecond cell; 0/1 mark absence
//              as for other reference types. NaN in a cell is still present.
//   opt      : 16B [payload, present i64 @+8], present 1/0/2 =
//              value / undefined-absent / null-absent
//   any      : ptr to [tag i64 @+0, payload], tag 3 = null, 4 = undefined,
//              reg 0 = legacy absent sentinel
//   union    : ptr to [member tag i64 @+0, payload]; absent/null without
//              a matching member is a payload sentinel under a member tag

export const PTR_KINDS = ['arr', 'obj', 'cls', 'fn', 'dict', 'set', 'tup', 'sym', 'date'];

// quiet NaN payloads (decimal u64 bit patterns, as emitted in SA text).
// Use payload 0 when explicitly emitting a present JavaScript NaN.
// Reserve payloads 1 and 2 for materializing absence.
export const PRESENT_NAN_BITS = '9221120237041090560'; // payload 0
export const UNDEF_NUM_BITS = '9221120237041090561'; // payload 1
export const NULL_NUM_BITS = '9221120237041090562'; // payload 2

export const REPR = {
  num:  { width: 8, absent: 'undef-nan', absentBits: UNDEF_NUM_BITS, null: 'null-nan', nullBits: NULL_NUM_BITS, present: null },
  enum: { width: 8, absent: 'undef-nan', absentBits: UNDEF_NUM_BITS, null: 'null-nan', nullBits: NULL_NUM_BITS, present: null },
  bool: { width: 8, absent: -1, null: -2, present: null },
  str:  { width: 8, absent: 0, null: 1, present: null },
  ptr:  { width: 8, absent: 0, null: 1, present: null },
  opt:  { width: 16, absent: 'present=0', null: 'present=2', present: { offset: 8, width: 8, tristate: [1, 0, 2] } },
  any:  { width: 8, absent: 'tag4|reg0', null: 'tag3', present: { offset: 0, width: 8, field: 'tag' } },
  union:{ width: 8, absent: 'payload-sentinel', null: 'payload-sentinel', present: { offset: 0, width: 8, field: 'member-tag' } },
};

export function slotClass(kind) {
  if (PTR_KINDS.includes(kind)) return 'ptr';
  return REPR[kind] ? kind : null;
}

// isAbsent(kind, probe) -> 'undefined' | 'null' | null (present).
// probe is the already-loaded discriminator for the slot:
//   num/enum: f64 value; bool/str/ptr: i64 register value;
//   opt: present word; any: tag (or 0 for legacy reg-0 sentinel,
//   pass tag=null with regZero=true); union: not decidable
//   from the discriminator alone -> returns undefined (unknown cell).
export function isAbsent(kind, probe, opts = {}) {
  const cls = slotClass(kind);
  switch (cls) {
    case 'num': case 'enum': {
      if (!Number.isNaN(probe)) return null;
      const bits = new DataView(new ArrayBuffer(8));
      bits.setFloat64(0, probe);
      const b = bits.getBigUint64(0);
      if (b === BigInt(UNDEF_NUM_BITS)) return 'undefined';
      if (b === BigInt(NULL_NUM_BITS)) return 'null';
      return null;
    }
    case 'bool':
      if (probe === REPR.bool.absent) return 'undefined';
      if (probe === REPR.bool.null) return 'null';
      return null;
    case 'str': case 'ptr':
      if (probe === REPR[cls].absent) return 'undefined';
      if (probe === REPR[cls].null) return 'null';
      return null;
    case 'opt':
      if (probe === 0) return 'undefined';
      if (probe === 2) return 'null';
      return null;
    case 'any':
      if (opts.regZero) return 'undefined';
      if (probe === 4) return 'undefined';
      if (probe === 3) return 'null';
      return null;
    default:
      return undefined; // union: unknown
  }
}

// materializeAbsent(kind, absentKind) -> descriptor of what a producer
// must emit for an absent value entering a slot of this kind. The
// translator maps the descriptor to its own emission helpers.
export function materializeAbsent(kind, absentKind) {
  const cls = slotClass(kind);
  const undef = absentKind === 'undefined';
  switch (cls) {
    case 'num': case 'enum':
      return { emit: 'nan-bits', bits: undef ? UNDEF_NUM_BITS : NULL_NUM_BITS };
    case 'bool':
      return { emit: 'const-i64', value: undef ? REPR.bool.absent : REPR.bool.null };
    case 'str': case 'ptr':
      return { emit: 'const-i64', value: undef ? REPR[cls].absent : REPR[cls].null };
    case 'opt':
      return { emit: 'present-store', present: undef ? 0 : 2, payload: 'inner-sentinel' };
    case 'any':
      return { emit: 'boxAny', tag: undef ? 4 : 3 };
    default:
      return { emit: 'unknown' }; // union pending member dispatch
  }
}
