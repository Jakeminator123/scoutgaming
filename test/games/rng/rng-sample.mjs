// tools/rng-sample.mjs: raw stream files for external suites, the built-in self-test
// and its statistics. The self-test runs seeded here so the result is reproducible.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRng, RNG_VERSION } from '../../../packages/game-rng/index.mjs';
import { ALPHA, chiSquareP, erfc, runSelfTest, upperGamma } from '../../../tools/rng-sample.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tool = join(root, 'tools/rng-sample.mjs');
const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const run = args => spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: 'utf8' });

test('p-values match known chi-square and normal tail values', () => {
  near(chiSquareP(3.841458820694124, 1), 0.05);
  near(chiSquareP(18.307038053275146, 10), 0.05);
  near(chiSquareP(6.634896601021214, 1), 0.01);
  near(chiSquareP(124.3421134, 100), 0.05, 1e-7);
  for (const x of [0.5, 3, 40]) near(chiSquareP(x, 2), Math.exp(-x / 2), 1e-12);
  near(erfc(1), 0.15729920705028513, 1e-12);
  near(erfc(-1), 2 - 0.15729920705028513, 1e-12);
  assert.equal(upperGamma(3, 0), 1);
  assert.throws(() => upperGamma(0, 1), RangeError);
});

test('the seeded self-test passes every test with the documented threshold', () => {
  const results = runSelfTest(createRng({ mode: 'seeded', seed: 'self-test', allowDeterministic: true }), { scale: 0.25 });
  assert.equal(results.length, 10);
  for (const result of results) {
    assert.equal(result.threshold, ALPHA);
    assert.ok(result.pass, `${result.name}: p = ${result.p}`);
  }
});

test('the self-test fails a generator that reduces words with plain modulo', () => {
  const real = createRng({ mode: 'seeded', seed: 'modulo', allowDeterministic: true });
  const biased = {
    ...real,
    int(min, max) { return min + real.fillUint32(new Uint32Array(1))[0] % (max - min); },
  };
  const failed = runSelfTest(biased, { scale: 0.25 }).filter(result => !result.pass).map(result => result.name);
  assert.ok(failed.includes('int(0, 3*2^30) share below 2^30'), failed.join(', '));
});

test('the sample tool writes the raw stream, its bits, scaled ints and metadata', () => {
  const directory = mkdtempSync(join(tmpdir(), 'rng-sample-'));
  try {
    const out = join(directory, 'stream.bin'), bits = join(directory, 'stream.txt'), ints = join(directory, 'ints.txt');
    const result = run(['--count', '5000', '--out', out, '--bits', bits, '--ints', ints, '--range', '0:37']);
    assert.equal(result.status, 0, result.stderr);
    const stream = readFileSync(out);
    assert.equal(stream.length, 20000);
    const text = readFileSync(bits, 'ascii');
    assert.equal(text.length, 160000);
    assert.equal(text, Array.from(stream, byte => byte.toString(2).padStart(8, '0')).join(''));
    const values = readFileSync(ints, 'ascii').trim().split('\n').map(Number);
    assert.equal(values.length, 5000);
    assert.ok(values.every(value => Number.isInteger(value) && value >= 0 && value < 37));
    const metadata = JSON.parse(readFileSync(`${out}.json`, 'utf8'));
    assert.equal(metadata.rngVersion, RNG_VERSION);
    assert.equal(metadata.mode, 'secure');
    assert.equal(metadata.words, 5000);
    assert.equal(metadata.files.stream.sha256, createHash('sha256').update(stream).digest('hex'));
    assert.equal(metadata.files.bits.bytes, 160000);
    assert.equal(metadata.files.ints.maxExclusive, 37);
    assert.equal(metadata.node, process.versions.node);
    assert.ok('packageTree' in metadata && 'packageClean' in metadata);
    const again = join(directory, 'again.bin');
    assert.equal(run(['--count', '5000', '--out', again]).status, 0);
    assert.notDeepEqual(readFileSync(again), stream, 'two secure samples differ');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the tool refuses incomplete or unknown arguments', () => {
  assert.equal(run(['--count', '0', '--out', 'x.bin']).status, 2);
  assert.equal(run(['--count', '10']).status, 2);
  assert.equal(run(['--count', '10', '--out', 'x.bin', '--range', '0:3']).status, 2);
  assert.equal(run(['--seed']).status, 2);
  assert.equal(run(['--fast']).status, 2);
  const selfTest = run(['--self-test', '--seed', 'cli', '--scale', '0.05']);
  assert.equal(selfTest.status, 0, selfTest.stdout + selfTest.stderr);
  assert.match(selfTest.stdout, /seeded \(deterministic, never a production source\)/);
  assert.match(selfTest.stdout, /All 10 tests passed/);
});
