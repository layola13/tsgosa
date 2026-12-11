import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const translator = process.env.TSA_TRANSLATOR || fileURLToPath(new URL('../../translate.mjs', import.meta.url));
const sa = process.env.SA_BIN || 'sa';
const env = { ...process.env, TZ: 'UTC', LC_ALL: 'C' };

function run(command, args, cwd) {
  const r = spawnSync(command, args, { cwd, env, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });
  assert.ifError(r.error);
  assert.equal(r.signal, null, command + ' received a signal');
  assert.equal(r.status, 0, command + '\n' + r.stdout.toString() + r.stderr.toString());
  return r;
}

for (const [file, purpose] of [
  ['grow-from-alias.ts', 'observe initial and grown arrays through both bindings'],
  ['grow-from-original.ts', 'grow repeatedly in both directions through a transitive alias'],
  ['grow-index-and-insert.ts', 'share growth writeback for index assignment, unshift and splice'],
  ['in-capacity.ts', 'share in-place element writes and appends without growing'],
  ['independent-and-rebound.ts', 'keep distinct arrays distinct and mutable rebinding unaffected'],
  ['field-and-parameter-controls.ts', 'retain the existing field rule and no-growth parameter behavior'],
  ['boolean-grow.ts', 'boolean aliases retain identity and values across repeated growth in either direction'],
  ['boolean-insert.ts', 'boolean aliases share growth from an index write, unshift and splice'],
  ['boolean-controls.ts', 'boolean in-capacity writes, independent arrays and mutable rebinding stay distinct'],
  ['boolean-carrier-controls.ts', 'boolean field and no-growth parameter behavior stay unchanged'],
  ['string-grow.ts', 'string aliases retain identity, empty and UTF-8 values across repeated growth in either direction'],
  ['string-insert.ts', 'string aliases share growth from an index write, unshift and splice'],
  ['string-controls.ts', 'string in-capacity writes, independent arrays and mutable rebinding stay distinct'],
  ['string-carrier-controls.ts', 'string field and no-growth parameter behavior stay unchanged'],
]) {
  test(purpose, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'tssla-array-alias-'));
    try {
      const src = path.join(here, file);
      const expected = run(process.execPath, ['--no-warnings', '--experimental-strip-types', src], dir);
      const ir = path.join(dir, 'test.sa');
      run(process.execPath, [translator, src, ir], dir);
      const binary = path.join(dir, process.platform === 'win32' ? 'case.exe' : 'case');
      run(sa, ['build-exe', ir, '-o', binary], dir);
      const actual = run(binary, [], dir);
      assert.equal(actual.stdout.toString(), expected.stdout.toString(), 'native stdout must match Node');
      assert.deepEqual(actual.stdout, expected.stdout);
      assert.deepEqual(actual.stderr, expected.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
