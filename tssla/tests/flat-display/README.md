# Scoped composite display

```sh
TSSLA_TOOLS=/absolute/path/to/parser-tools SA_BIN=/absolute/path/to/sa \
  node --test tssla/tests/flat-display/run.mjs
```

Use Node 24, the repository's type bridge, oxc-parser (tested with
0.162.0), and a compatible native SCI toolchain. The tests run Node on
each input directly and compare the native program's output and error
streams, without editing goldens. `TSA_IR_ONLY=1` skips native execution.

The any box ABI remains two words. Display information is known at
the compiler site of a direct conversion to any, or when it has
retained that information for an uncaptured local const. It does not
cross arbitrary any arguments, returns, captures or mutable bindings.
An unproven composite box cannot be inspected by looking only at its
array/object tag.

The exact scope is dense flat numeric or boolean arrays of up to four
entries, plus plain record literals of up to two short unquoted keys
and scalar numeric/boolean fields. Records must have proven insertion
order and no special conversion keys. Numeric text supports safe
integers, signed zero, NaN and infinities. Unproven/nested layouts,
fractional or out-of-range finite numbers and arrays outside the
bounded layout are not a full Node inspector; the scoped path
diagnoses them (source rejection or runtime display error 77056).
Typed arrays' existing treatment of sparse/undefined entries does
not prove a Node inspect result for sparse arrays.

Console inspection and known composite %s rendering include brackets
or braces; String(array) joins elements with unspaced commas and
String(plainRecord) uses the standard object coercion. Date behavior,
other any operations, prototype hooks and array growth/alias semantics
are outside this change.
