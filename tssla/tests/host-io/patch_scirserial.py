#!/usr/bin/env python3
"""Regenerate translate.mjs variants from translate-base.mjs (main 673429fa).
v1 (ship, JEV A_cap4_only): walk nw cap for shard count in [256,512): 7->4, -l 5->4.
v2 (measurement only): v1 + par_worker blk malloc(589824) -> mmap NORESERVE anon.
"""
import pathlib, sys
X = pathlib.Path(__file__).parent
s = (X / "translate-base.mjs").read_text()
v = sys.argv[1] if len(sys.argv) > 1 else "v1"
assert v in ("v1", "v2"), v

old = """L_CAP5L:
    !islcap
    store nw_slot+0, 5 as u64
    jmp L_SPAWN
L_CAP7P:
    !islcap
    store nw_slot+0, 7 as u64
    jmp L_SPAWN"""
new = """L_CAP5L:
    !islcap
    store nw_slot+0, 4 as u64
    jmp L_SPAWN
L_CAP7P:
    !islcap
    store nw_slot+0, 4 as u64
    jmp L_SPAWN"""
assert s.count(old) == 1
s = s.replace(old, new)

if v == "v2":
    old2 = """    blk = call @malloc(589824)
    disp = ptr_add blk, 0"""
    new2 = """    blk = call @mmap(0, 589824, 3, 16418, -1, 0)
    disp = ptr_add blk, 0"""
    assert s.count(old2) == 1
    s = s.replace(old2, new2)

out = X / "wt/tssla/translate.mjs" if (X / "wt").exists() else X / f"translate-{v}.mjs"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(s)
print(f"patched {v} ok -> {out} {len(s)}")
