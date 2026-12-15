#!/usr/bin/env python3
import os
os.makedirs("corpus", exist_ok=True)
hit = b"needle-xyz " + b"lorem ipsum " * 6 + b"\n"          # 84B
miss = b"haystackzz " + b"lorem ipsum " * 6 + b"\n"         # 84B
pair = hit + miss                                            # 168B, 50% hit bytes
def make(name, size, nul_at=None):
    data = bytearray(pair * (size // len(pair) + 1))
    data = data[:size]
    if nul_at is not None:
        data[nul_at] = 0
    open(f"corpus/{name}", "wb").write(data)
    print(name, size, "nul", nul_at)
make("high.txt", 100_000_000)
make("high16.txt", 16_000_000)
for off in (100, 98303, 98304, 150000, 1_000_000, 8_000_000, 15_900_000):
    make(f"bin16-{off}.bin", 16_000_000, off)
make("bin100-50m.bin", 100_000_000, 50_000_000)
make("bin100-100.bin", 100_000_000, 100)
# long-line edge: single 300KB hit line crossing many chunks, NUL after
long_line = b"needle-xyz " + b"x" * 300000 + b"\n"
data = bytearray(pair * 30000)          # ~5MB
data += long_line
data += pair * 30000
data = bytearray(data)
data[5_040_000 + 300_012 + 5000] = 0    # NUL after long line
open("corpus/bin-longline.bin", "wb").write(data)
print("bin-longline.bin", len(data))
# walk tree
os.makedirs("corpus/tree/sub", exist_ok=True)
open("corpus/tree/a.txt", "wb").write(pair * 1000)
open("corpus/tree/sub/b.txt", "wb").write(pair * 1000)
d = bytearray(pair * (8_000_000 // len(pair) + 1))[:8_000_000]
d[2_000_000] = 0
open("corpus/tree/big.bin", "wb").write(d)
print("tree done")
# giant-line window-stall regression: 5MB single hit line spans >24
# nominal shards (alignment collapse), then normal text; bin variant
# has NUL after the giant line (chunk < giant line end: suppressed).
giant = b"y" * (5 * 1024 * 1024) + b"needle-xyz\n"
open("corpus/giant.txt", "wb").write(giant + pair * 30000)
print("giant.txt", len(giant) + len(pair) * 30000)
gdata = bytearray(giant + pair * 30000)
gdata[len(giant) + 5000] = 0
open("corpus/giantbin.bin", "wb").write(gdata)
print("giantbin.bin", len(gdata))
