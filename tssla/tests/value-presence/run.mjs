import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isAbsent, materializeAbsent } from '../../repr.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const translator = process.env.TSA_TRANSLATOR || fileURLToPath(new URL('../../translate.mjs', import.meta.url));
const sa = process.env.SA_BIN || 'sa';
const irOnly = process.env.TSA_IR_ONLY === '1';
const env = { ...process.env, TZ: 'UTC', LC_ALL: 'C' };

function invoke(command, args, cwd, config = {}) {
  const res = spawnSync(command, args, { cwd, env: { ...env, ...config }, maxBuffer: 8 * 1024 * 1024, timeout: 180_000 });
  assert.ifError(res.error);
  assert.equal(res.signal, null, `${command} ${args.join(' ')} received a signal`);
  return res;
}

function run(command, args, cwd, config) {
  const res = invoke(command, args, cwd, config);
  assert.equal(res.status, 0, `${command} ${args.join(' ')} failed:\n${res.stdout}${res.stderr}`);
  return res;
}

function compare(stem, inspect, config) {
  const temp = mkdtempSync(path.join(tmpdir(), 'tssla-value-presence-'));
  try {
    const input = path.join(here, `${stem}.ts`);
    const output = path.join(temp, `${stem}.sa`);
    const oracle = run(process.execPath, ['--no-warnings', '--experimental-strip-types', input], temp);
    run(process.execPath, [translator, input, output], temp, config);
    if (!irOnly) {
      const native = path.join(temp, process.platform === 'win32' ? 'case.exe' : 'case');
      run(sa, ['build-exe', output, '-o', native], temp);
      const actual = run(native, [], temp);
      assert.equal(actual.stdout.toString(), oracle.stdout.toString(), 'native stdout must match the Node reference');
      assert.deepEqual(actual.stdout, oracle.stdout, 'stdout differs at the byte level');
      assert.deepEqual(actual.stderr, oracle.stderr, 'stderr differs at the byte level');
    }
    inspect(readFileSync(output, 'utf8'));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function saFunction(source, name) {
  const start = source.indexOf(`\n@${name}(`);
  assert.ok(start >= 0, `missing SA function: ${name}`);
  const end = source.indexOf('\n@', start + 1);
  return source.slice(start + 1, end < 0 ? undefined : end);
}

test('a parse failure is a present NaN, not a numeric absence sentinel', () => {
  compare('nan-presence', (source) => {
    for (const name of ['__ts_parse_int', '__ts_parse_float', '__ts_date_parse', '__ts_to_number']) {
      const ownBody = saFunction(source, name);
      const bits = /^L_NAN:\n(?:    ![^\n]*\n)*    nan = bitcast (\d+) as f64\n    return nan$/m.exec(ownBody)?.[1];
      assert.ok(bits, `missing explicit NaN return in ${name}`);
      const bytes = new DataView(new ArrayBuffer(8));
      bytes.setBigUint64(0, BigInt(bits));
      const num = bytes.getFloat64(0);
      assert.ok(Number.isNaN(num), `${name} must return NaN on parse failure`);
      assert.equal(isAbsent('num', num), null, `${name} emitted a reserved numeric absence value`);
    }
  });
});

test('Date truthiness distinguishes object presence from the millisecond value', () => {
  compare('date-truthiness', (source) => {
    const report = saFunction(source, 'f_date_truthiness_report');
    for (const kind of ['undefined', 'null']) {
      const { value } = materializeAbsent('date', kind);
      assert.match(report, new RegExp(`\\b(?:eq|ne) r\\d+, ${value}\\b`), `did not test the ${kind} discriminator`);
    }
  });
});

test('Date identity and mutation survive arguments, results, fields, and array slots', () => {
  compare('date-identity', (source) => {
    const same = saFunction(source, 'f_date_identity_same');
    assert.match(same, /a1: ptr, a2: ptr/);
    assert.doesNotMatch(same, /fcmp_/, 'Date equality must never compare millisecond values');
  });
});

test('union and optional slots keep Date identity and nullish equality', () => {
  compare('date-union', (source) => {
    assert.match(saFunction(source, 'f_date_union_compareUnion'), /a0: ptr, a1: ptr/);
    assert.match(saFunction(source, 'f_date_union_compareOptional'), /a0: ptr/);
  }, { TSSLA_DATE_TZ: '' });
});

test('UTC Date string conversion and ISO and JSON forms are distinct', () => {
  compare('date-strings', (source) => {
    assert.match(saFunction(source, '__ts_date_utc_string'), /call @sa_time_format_utc/);
    assert.match(source, /call @__ts_date_iso/);
  }, { TSSLA_DATE_TZ: 'UTC' });
});

test('unconfigured Date local-time string conversion rejects explicitly', () => {
  const temp = mkdtempSync(path.join(tmpdir(), 'tssla-date-locale-'));
  try {
    const result = invoke(process.execPath, [translator, path.join(here, 'date-strings.ts'), path.join(temp, 'out.sa')], temp, { TSSLA_DATE_TZ: '' });
    assert.equal(result.status, 3, result.stderr.toString());
    assert.match(result.stderr.toString(), /^REJECT UNSUPPORTED_DATE_LOCAL_TIME\b/m);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
