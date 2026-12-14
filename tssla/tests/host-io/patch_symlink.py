#!/usr/bin/env python3
# sagrep symlink-root fix (muse 53474): __ts_host_is_dir stat-follow.
# Base: sagrep-count translate.mjs sha dc788c1b (tsgosa main 4451cb57).
# sa_std_fs_metadata is lstat-like: symlinked root dir reported not-dir,
# sagrep fell into grepFile on a directory (0 lines rc1). GNU -r follows
# command-line symlink root, internal symlinks skipped (walk_rec/collect
# dt=10 skip unchanged). fstatat(AT_FDCWD=-100, path, buf, 0) follows.
import hashlib, sys

OLD = """@__ts_host_is_dir(path: ptr) -> i64:
L_ENTRY:
    plen = load path+0 as u64
    body = ptr_add path, 8
    hslot = stack_alloc 8
    st = call @sa_std_fs_metadata(&body, plen, &hslot)
    !body
    !plen
    ok = eq st, 0
    !st
    br ok -> L_META, L_NO
L_META:
    !ok
    meta = load hslot+0 as u64
    isd = call @sa_fs_metadata_is_directory(meta)
    r = zext isd as i64
    !isd
    !path
    return r
L_NO:
    !ok
    !path
    return 0
"""

NEW = """@__ts_host_is_dir(path: ptr) -> i64:
L_ENTRY:
    plen = load path+0 as u64
    csz = add plen, 1
    cpath = alloc csz
    !csz
    body = ptr_add path, 8
    cp = call @memcpy(&cpath, &body, plen)
    !cp
    !body
    endp = ptr_add cpath, plen
    z8 = trunc 0 as u8
    store endp+0, z8 as u8
    !z8
    !endp
    !plen
    statbuf = stack_alloc 144
    st = call @fstatat(-100, &cpath, &statbuf, 0)
    !cpath
    ok = eq st, 0
    !st
    br ok -> L_META, L_NO
L_META:
    !ok
    mode32 = load statbuf+24 as u32
    modev = zext mode32 as u64
    !mode32
    fmt = and modev, 61440
    !modev
    isd = eq fmt, 16384
    !fmt
    br isd -> L_YES, L_NOTDIR
L_YES:
    !isd
    !path
    return 1
L_NOTDIR:
    !isd
    !path
    return 0
L_NO:
    !ok
    !path
    return 0
"""

src = open(sys.argv[1]).read()
assert src.count(OLD) == 1, src.count(OLD)
out = src.replace(OLD, NEW)
open(sys.argv[2], "w").write(out)
print("patched", hashlib.sha256(out.encode()).hexdigest())
