import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const translator = process.env.TSA_TRANSLATOR || fileURLToPath(new URL('../../translate.mjs', import.meta.url));
const sa = process.env.SA_BIN || 'sa';
const irOnly = process.env.TSA_IR_ONLY === '1';
const env = { ...process.env, TZ: 'UTC', LC_ALL: 'C' };

function run(command, args, cwd, allowError = false) {
  const result = spawnSync(command, args, { cwd, env, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });
  assert.ifError(result.error);
  assert.equal(result.signal, null, command + ' received a signal');
  if (!allowError) assert.equal(result.status, 0, result.stdout.toString() + result.stderr.toString());
  return result;
}

function inScratch(f) {
  const dir = mkdtempSync(path.join(tmpdir(), 'tssla-flat-display-'));
  try { f(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

function lower(src, dir) {
  const out = path.join(dir, 'test.sa');
  run(process.execPath, [translator, src, out], dir);
  return out;
}

function build(src, dir) {
  const binary = path.join(dir, process.platform === 'win32' ? 'case.exe' : 'case');
  run(sa, ['build-exe', src, '-o', binary], dir);
  return binary;
}

function matchReference(src) {
  inScratch((dir) => {
    const expected = run(process.execPath, ['--no-warnings', '--experimental-strip-types', src], dir);
    const out = lower(src, dir);
    assert.ok(readFileSync(out, 'utf8').includes('@__ts_flat_num_text('), 'scoped numeric display helper was not emitted');
    if (irOnly) return;
    const native = run(build(out, dir), [], dir);
    assert.equal(native.stdout.toString(), expected.stdout.toString(), 'native stdout must match Node');
    assert.deepEqual(native.stdout, expected.stdout);
    assert.deepEqual(native.stderr, expected.stderr);
  });
}

test('published rm-ptr-asany matches Node including nullish controls', () => {
  matchReference(path.join(here, '../repr-matrix/probes/rm-ptr-asany.ts'));
});

test('short composite inspect, %s and String have separate outputs', () => {
  matchReference(path.join(here, 'known.ts'));
});

test('a static nested array is rejected instead of receiving flat display', () => {
  inScratch((dir) => {
    const src = path.join(here, 'nested.ts');
    run(process.execPath, ['--no-warnings', '--experimental-strip-types', src], dir);
    const got = run(process.execPath, [translator, src, path.join(dir, 'test.sa')], dir, true);
    assert.equal(got.status, 3, got.stderr.toString());
    assert.match(got.stderr.toString(), /^REJECT UNSUPPORTED_INSPECT_ARRAY\b/m);
  });
});

test('an array beyond the bounded display scope fails explicitly', { skip: irOnly }, () => {
  inScratch((dir) => {
    const src = path.join(here, 'length-limit.ts');
    run(process.execPath, ['--no-warnings', '--experimental-strip-types', src], dir);
    const got = run(build(lower(src, dir), dir), [], dir, true);
    assert.notEqual(got.status, 0);
    assert.equal(got.stdout.length, 0);
    assert.match(got.stderr.toString(), /77056/);
  });
});
