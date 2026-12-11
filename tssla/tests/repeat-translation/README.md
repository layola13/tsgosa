# Repeat-translation regression

With Node 24, the checkout's type bridge, and `oxc-parser` installed in
the tool directory used by the translator:

```sh
TSSLA_TOOLS=/absolute/path/to/parser-tools node --test tssla/tests/repeat-translation/run.mjs
```

The fixture compares the public `translate()` API's generated SA with
a fresh CLI process on the same second input. It checks a different
input followed by the second input, repetition of the same input,
and a rejected input followed by the second input. The checker
compares the whole SA byte-for-byte; it does not require native SCI.
