// Labbets verktyg: råa strömmar för externa sviter, självtestet och dess statistik.
// Självtestet körs med frö här, så att utfallet går att upprepa. Provnamnen är de gamla.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs, { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { createRng } from '../generator.ts';
import { RNG_VERSION } from '../kvitto.ts';
import type { GameRng } from '../kvitto.ts';
import { ALPHA, chiSquareP, erfc, runSelfTest, upperGamma, writeSample } from '../stickprov.ts';

const root = resolve(import.meta.dirname, '../../..');
const tool = resolve(import.meta.dirname, '../stickprov.ts');
const near = (actual: number, expected: number, tolerance = 1e-9): void =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
const run = (args: string[]): SpawnSyncReturns<string> => spawnSync(process.execPath, [tool, ...args], { cwd: root, encoding: 'utf8' });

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
  const biased: GameRng = {
    ...real,
    int: (min, max) => min + real.fillUint32(new Uint32Array(1))[0]! % (max - min),
  };
  const failed = runSelfTest(biased, { scale: 0.25 }).filter((result) => !result.pass).map((result) => result.name);
  assert.ok(failed.includes('int(0, 3*2^30) share below 2^30'), failed.join(', '));
});

test('the sample tool writes the raw stream, its bits, scaled ints and metadata', () => {
  const directory = mkdtempSync(join(tmpdir(), 'stickprov-'));
  try {
    const out = join(directory, 'stream.bin');
    const bits = join(directory, 'stream.txt');
    const ints = join(directory, 'ints.txt');
    const result = run(['--count', '5000', '--out', out, '--bits', bits, '--ints', ints, '--range', '0:37']);
    assert.equal(result.status, 0, result.stderr);
    const stream = readFileSync(out);
    assert.equal(stream.length, 20000);
    const text = readFileSync(bits, 'ascii');
    assert.equal(text.length, 160000);
    assert.equal(text, Array.from(stream, (byte) => byte.toString(2).padStart(8, '0')).join(''));
    const values = readFileSync(ints, 'ascii').trim().split('\n').map(Number);
    assert.equal(values.length, 5000);
    assert.ok(values.every((value) => Number.isInteger(value) && value >= 0 && value < 37));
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
    assert.notDeepEqual(readFileSync(again), stream, 'två säkra stickprov är olika');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('ett stickprov som avbryts stänger sina filer och lämnar inget halvt underlag', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'stickprov-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const oppna = new Set<number>();
  const { openSync, closeSync, writeSync } = fs;
  let skrivningar = Infinity;
  t.mock.method(fs, 'openSync', ((...val: Parameters<typeof openSync>) => {
    const fd = openSync(...val);
    oppna.add(fd);
    return fd;
  }) as typeof openSync);
  t.mock.method(fs, 'closeSync', ((fd: number) => { closeSync(fd); oppna.delete(fd); }) as typeof closeSync);
  t.mock.method(fs, 'writeSync', ((fd: number, data: Uint8Array) => {
    if (skrivningar-- <= 0) throw Object.assign(new Error('disken är full'), { code: 'ENOSPC' });
    return writeSync(fd, data);
  }) as typeof writeSync);
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  const i = (...delar: string[]): string => join(directory, ...delar);
  const orent = (): [number, string[]] => [oppna.size, readdirSync(directory)];
  const range = [0, 37] as const;
  assert.throws(() => writeSample({ count: 10, out: i('a.bin'), bits: i('finns-inte', 'b.txt') }), { code: 'ENOENT' });
  assert.deepEqual(orent(), [0, []], 'bitfilen går inte att öppna');
  assert.throws(() => writeSample({ count: 10, out: i('a.bin'), bits: i('b.txt'), ints: i('finns-inte', 'c.txt'), range }), { code: 'ENOENT' });
  assert.deepEqual(orent(), [0, []], 'filen med heltal går inte att öppna');
  for (const antal of [0, 1, 2]) {
    skrivningar = antal;
    assert.throws(() => writeSample({ count: 10, out: i('a.bin'), bits: i('b.txt'), ints: i('c.txt'), range }), { code: 'ENOSPC' });
    assert.deepEqual(orent(), [0, []], `disken blir full efter ${antal} skrivningar`);
  }
  skrivningar = Infinity;
  writeSample({ count: 10, out: i('a.bin'), bits: i('b.txt'), ints: i('c.txt'), range });
  assert.deepEqual(orent(), [0, ['a.bin', 'a.bin.json', 'b.txt', 'c.txt']]);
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
