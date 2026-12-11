# Value presence regression tests

From the repository root, run with Node 24, the checkout's
`tssla_bridge.node`, and a compatible native SCI toolchain on PATH:

```sh
TSSLA_TOOLS=/absolute/path/to/parser-tools SA_BIN=/absolute/path/to/sa \
  node --test tssla/tests/value-presence/run.mjs
```

`TSSLA_TOOLS` is a directory with `oxc-parser` under its `node_modules`
(verified with version **0.162.0**). `SA_BIN` may be omitted if `sa`
is on PATH. Configure the toolchain's normal standard library and
linker dependencies before running. The tests use the public TSA CLI,
compile the resulting SA with `sa build-exe`, and compare both output
streams with a direct Node execution (no hand-written golden text).
Each case builds in its own temporary directory.

Set `TSA_IR_ONLY=1` on machines without a compatible SCI backend. This
still runs the Node oracle and the translator and inspects the emitted
SA, but does not validate runtime parity. Set `TSA_TRANSLATOR` to an
absolute path to another checkout's `tssla/translate.mjs` to compare a
known baseline with the same cases.

Coverage: parsing results and Date getters that return ordinary NaN,
present zero and finite numbers, distinct null and undefined values at
the typed-slot boundary, and Date truthiness for epoch, ordinary and
invalid timestamps. The identity test also compares distinct Dates
with equal timestamps, checks self/alias equality even for invalid
Dates, and observes mutations through typed fields, array slots, and
function arguments. Numeric Date construction and `setTime()` apply
TimeClip for finite range and fractional values.

## Date ABI and timezone scope

Typed Date values hold a pointer to a mutable timestamp cell; two
separate `new Date` calls own separate cells. The millisecond payload
and the identity handle are different values. Recompile units together
when upgrading from the prior raw-timestamp Date ABI. Host clock hooks
and numeric methods such as `Date.parse` and `getTime` still use numbers.
Date values do not have an `any` tag yet: unsupported outward boxing is
rejected at translation instead of returning a mislabelled payload.

`toISOString()` and JSON do not need a timezone setting. For
`String(date)`, Date interpolation and `date.toString()`, set
`TSSLA_DATE_TZ=UTC` while translating to opt into the fixed UTC forms.
These forms are byte-exact against the Node reference with `TZ=UTC`.
Without the opt-in, the translator diagnoses local Date string
conversion rather than silently rendering a different format.
Host-local timezone/DST formatting and arbitrary Date conversions
are not implemented by this change.
