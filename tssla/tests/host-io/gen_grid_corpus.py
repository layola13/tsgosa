#!/usr/bin/env python3
# Grid corpus regenerated 2026-12-15 (cleanup deleted prior copy):
# high.txt = gen_corpus.py 100MB 50% hit; low.txt 100MB sparse
# (1 hit line per 1024 miss lines, 84B lines); tree5000 = 50 dirs
# x 100 files, each 40 lines alternating hit/miss (~3.4KB).
import os
hit = b"needle-xyz " + b"lorem ipsum " * 6 + b"\n"
miss = b"haystackzz " + b"lorem ipsum " * 6 + b"\n"
block = miss * 1023 + hit
data = (block * (100_000_000 // len(block) + 1))[:100_000_000]
open("low.txt", "wb").write(data)
print("low.txt", len(data))
for d in range(50):
    os.makedirs(f"tree5000/d{d:02d}", exist_ok=True)
    for f in range(100):
        open(f"tree5000/d{d:02d}/f{f:03d}.txt", "wb").write((hit + miss) * 20)
print("tree5000 done")
