import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const translator = process.env.TSA_TRANSLATOR || fileURLToPath(new URL('../../translate.mjs', import.meta.url));

test('repeated translations emit the same SA as the cold CLI', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'tssla-repeat-'));
  const fixture = (file, source) => {
    const dest = path.join(workspace, file);
    writeFileSync(dest, source);
    return dest;
  };
  try {
    const first = fixture('first.ts', 'console.log("first-marker");\n');
    const second = fixture('second.ts', 'function main(): void { console.log("second-marker"); }\nmain();\n');
    const rejected = fixture('rejected.ts', 'console.log("third-marker");\nconsole.log(1n);\n');
    const cold = spawnSync(process.execPath, [translator, second], { maxBuffer: 8 * 1024 * 1024, timeout: 180_000 });
    assert.ifError(cold.error);
    assert.equal(cold.status, 0, cold.stderr.toString());
    const expected = cold.stdout;
    assert.ok(expected.includes('second-marker'));
    assert.ok(!expected.includes('first-marker'));

    const { translate } = await import(pathToFileURL(translator));
    assert.ok(translate(first).includes('first-marker'));
    const compare = (phase) => {
      const actual = Buffer.from(translate(second));
      assert.ok(actual.equals(expected), phase + ' changed the SA emitted for the second input');
    };
    compare('first → second');
    compare('second → second');
    assert.throws(() => translate(rejected), (err) => err.code === 'UNSUPPORTED_BIGINT');
    compare('rejected → second');
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
