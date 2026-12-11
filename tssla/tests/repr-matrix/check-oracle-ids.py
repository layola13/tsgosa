#!/usr/bin/env python3
"""Oracle list id-uniqueness check.

remed-full.list has 169 lines but 167 unique ids: m_ds and m_kruskal
each appear twice, once as kind=pushfix and once as kind=f2driver,
with different rundirs and byte-identical entry/golden files.

What actually collides:
- run side: results-<tag>/<id>.result lives under each rundir, and
  (rundir, id) is unique, so nothing is overwritten when running.
- compare side: a dict keyed by id alone silently drops the earlier
  line (pushfix), so compare reported 167 items and a flip in the
  dropped copy would be invisible. compare-oracle.py now keys by
  kind/id.

This check therefore FAILS only on a true collision -- duplicate
(kind, id) or duplicate (rundir, id) -- and merely warns about an id
reused across kinds. Pass --strict-id to fail on that too.
"""
import sys, collections

strict = "--strict-id" in sys.argv
args = [a for a in sys.argv[1:] if not a.startswith("--")]
path = args[0] if args else \
    '/media/vdb/tssla-phase2/work/oracle/remed-full.list'

rows = []
for lineno, line in enumerate(open(path), 1):
    parts = line.split()
    if len(parts) >= 3 and not line.startswith('#'):
        rows.append((lineno, parts[0], parts[1], parts[2]))

ids = [r[2] for r in rows]
kind_id = [(r[1], r[2]) for r in rows]
rundir_id = [(r[3], r[2]) for r in rows]
dup_id = sorted(i for i, n in collections.Counter(ids).items() if n > 1)
dup_kind_id = sorted(k for k, n in collections.Counter(kind_id).items()
                     if n > 1)
dup_rundir_id = sorted(k for k, n in collections.Counter(rundir_id).items()
                       if n > 1)

print(f'lines={len(rows)} unique_ids={len(set(ids))} '
      f'unique_kind_id={len(set(kind_id))} '
      f'duplicate_ids={dup_id} '
      f'duplicate_kind_id={dup_kind_id} '
      f'duplicate_rundir_id={dup_rundir_id}')
for dup in dup_id:
    for lineno, kind, ident, rundir in rows:
        if ident == dup:
            print(f'  dup id {ident}: line {lineno} kind={kind} '
                  f'rundir={rundir}')

if dup_kind_id or dup_rundir_id:
    print('FAIL: true result-path collision (kind/id or rundir/id)')
    sys.exit(1)
if dup_id and strict:
    print('FAIL: duplicate ids across kinds (--strict-id)')
    sys.exit(1)
if dup_id:
    print('WARN: id reused across kinds; safe only because rundirs '
          'differ and compare keys by kind/id')
print('oracle id check OK')
