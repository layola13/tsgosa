#!/usr/bin/env python3
"""Oracle compare, keyed by kind/id.

The previous version keyed results by id alone. remed-full.list has
169 lines / 167 unique ids (m_ds, m_kruskal duplicated across
pushfix/f2driver), so the pushfix copies were silently dropped and
compare reported items=167. Keying by kind/id compares all 169.

Usage: compare-oracle.py <base-tag> <new-tag> [--fail-on-flip]
Env: ORACLE_DIR overrides the harness dir.
Exit: 1 on missing results or NEW FAILURES (and on verdict flips
with --fail-on-flip), else 0.
"""
import os, sys

oracle = os.environ.get("ORACLE_DIR",
                        "/media/vdb/tssla-phase2/work/oracle")
lst = os.path.join(oracle, "remed-full.list")
FAIL = {"REJECT", "SILENT", "TRAP", "CRASH", "TR-ERROR"}
args = [a for a in sys.argv[1:] if not a.startswith("--")]
fail_on_flip = "--fail-on-flip" in sys.argv
BASE_TAG = args[0] if len(args) > 0 else "ptrslot-fix"
NEW_TAG = args[1] if len(args) > 1 else "rehearsal"


def load(tag):
    res = {}
    with open(lst) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            kind, ident, rundir = parts[0], parts[1], parts[2]
            key = f"{kind}/{ident}"
            assert key not in res, f"duplicate kind/id in list: {key}"
            p = os.path.join(rundir, "results-" + tag, ident + ".result")
            if not os.path.exists(p):
                res[key] = None
                continue
            with open(p) as rf:
                fields = rf.read().strip().split("\t")
            assert fields[0] == ident and fields[1] == kind, \
                f"result identity mismatch at {p}: {fields[:2]}"
            res[key] = {"kind": fields[1], "tr": fields[2],
                        "code": fields[3], "sha": fields[4],
                        "brc": fields[5], "rrc": fields[6],
                        "verdict": fields[7], "elapsed": fields[8]}
    return res


base = load(BASE_TAG)
new = load(NEW_TAG)
assert set(base) == set(new), "item key sets differ"
missing = [i for i in new if new[i] is None]
missing_base = [i for i in base if base[i] is None]
print("items:", len(new), " missing-" + NEW_TAG + ":", missing,
      " missing-" + BASE_TAG + ":", missing_base)


def counts(d):
    c = {}
    for v in d.values():
        if v is None:
            continue
        c[v["verdict"]] = c.get(v["verdict"], 0) + 1
    return c


print("verdict counts " + BASE_TAG + ":", counts(base))
print("verdict counts " + NEW_TAG + ":", counts(new))
changed = [(i, base[i]["verdict"], new[i]["verdict"])
           for i in sorted(new)
           if new[i] and base[i]
           and base[i]["verdict"] != new[i]["verdict"]]
print("verdict changes:", len(changed))
for i, b, n in changed:
    print("  ", i, b, "->", n, " code:",
          base[i]["code"], "->", new[i]["code"])
sha_changed = [i for i in sorted(new)
               if new[i] and base[i]
               and base[i]["sha"] != new[i]["sha"]
               and new[i]["sha"] != "-" and base[i]["sha"] != "-"]
print("sha changes (both have sha):", len(sha_changed))
for i in sha_changed:
    print("  ", i, base[i]["sha"][:12], "->", new[i]["sha"][:12],
          " verdict:", base[i]["verdict"], "->", new[i]["verdict"])
newfail = [i for i in sorted(new)
           if new[i] and base[i] and new[i]["verdict"] in FAIL
           and base[i]["verdict"] not in FAIL]
print("NEW FAILURES (was OK/TRANSLATED, now fail):", newfail)

rc = 0
if missing or missing_base or newfail:
    rc = 1
if fail_on_flip and changed:
    rc = 1
sys.exit(rc)
