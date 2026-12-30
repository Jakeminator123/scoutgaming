// Portarnas egna prov: samma frö ger samma ström, varje dragning förbrukar exakt sina ord,
// och ett förutsägbart utfall ser aldrig ut som ett säkert.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { journaledDraw, RandomPortError } from '@scout/grund-slump/kvitto';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { deterministicRandom, REPLAY_WINDOW, replayRandom, seededRandom, streamRng, uuidOf } from './slump.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const lek = Array.from({ length: 416 }, (_, kort) => kort);
/** Två blandningar med kvitto, nonce och id: allt en port lämnar ut. */
const allt = (port: RandomPort) => [1, 2].map(() => ({
  ...journaledDraw(port, (rng) => rng.shuffle(lek)), nonce: port.nonce(), uuid: port.uuid(),
}));
const ord = (fro: string, antal: number): number[] => {
  const block = Array.from({ length: Math.ceil(antal / 8) }, (_, n) => createHash('sha256').update(`${fro}:${n}`).digest());
  const strom = Buffer.concat(block);
  return Array.from({ length: antal }, (_, i) => strom.readUInt32BE(4 * i));
};

test('samma frö ger samma ström, ett annat frö en annan', () => {
  for (const ny of [seededRandom, deterministicRandom]) {
    const [forsta, andra] = allt(ny('lab'));
    assert.deepEqual(allt(ny('lab')), [forsta, andra]);
    assert.notDeepEqual(andra!.result, forsta!.result, 'två generatorer ur samma port upprepar inte varandra');
    const [annan] = allt(ny('lab-2'));
    assert.notDeepEqual(annan!.result, forsta!.result);
    assert.notEqual(annan!.nonce, forsta!.nonce);
    for (const rad of [forsta!, andra!, annan!]) {
      assert.match(rad.nonce, /^[0-9a-f]{64}$/);
      assert.match(rad.uuid, UUID);
    }
  }
});

test('generator n ur seededRandom har fröet "<frö>/<n>"', () => {
  const [forsta, andra] = allt(seededRandom('lab'));
  assert.equal(forsta!.entry.seedHash, createHash('sha256').update('lab/1').digest('hex'));
  assert.equal(andra!.entry.seedHash, createHash('sha256').update('lab/2').digest('hex'));
});

test('varje kvitto säger seeded eller replay, aldrig secure', () => {
  const laget = (port: RandomPort): string => journaledDraw(port, (rng) => rng.int(0, 37)).entry.mode;
  assert.equal(laget(seededRandom('lab')), 'seeded');
  assert.equal(laget(deterministicRandom('lab')), 'replay');
  assert.equal(laget(replayRandom(() => [4])), 'replay');
});

test('replayRandom drar exakt orden den får, och ett ord för lite nekas', () => {
  const { result, entry } = journaledDraw(replayRandom(() => [0xffffffff, 41, 7]), (rng) => rng.int(0, 37));
  assert.equal(result, 4);
  assert.deepEqual(entry.samples, [0xffffffff, 41], 'det kastade ordet räknas, det sista rörs inte');
  assert.throws(() => journaledDraw(replayRandom(() => [0xffffffff]), (rng) => rng.int(0, 37)), RandomPortError);
  let gang = 0;
  const port = replayRandom(() => [[8], [9]][gang++]!);
  assert.deepEqual([port.rng().int(0, 37), port.rng().int(0, 37)], [8, 9], 'varje generator hämtar egna ord');
});

test('streamRng förbrukar det dragningen drog och lämnar resten i strömmen', () => {
  const strom = [0xffffffff, 41, 7, 9];
  const fonster: number[] = [];
  const rng = streamRng((antal) => { fonster.push(antal); return strom.slice(0, antal); }, (antal) => { strom.splice(0, antal); });
  assert.equal(rng().int(0, 37), 4);
  assert.deepEqual(strom, [7, 9]);
  const poster: number[] = [];
  assert.equal(rng({ journal: (entry) => { poster.push(entry.words); } }).int(0, 37), 7);
  assert.deepEqual(strom, [9]);
  assert.deepEqual(poster, [1], 'anroparens journal får också posten');
  assert.deepEqual(fonster, [REPLAY_WINDOW, REPLAY_WINDOW]);
});

test('deterministicRandom är strömmen sha256("<frö>:<n>"), och ord, nonce och id tas ur samma ström', () => {
  const vantat = ord('lab', 512);
  const port = deterministicRandom('lab');
  const { entry } = journaledDraw(port, (rng) => rng.shuffle(lek));
  assert.deepEqual(entry.samples, vantat.slice(0, entry.words));
  let vid = entry.words;
  const hex = (antal: number): string => vantat.slice(vid, vid += antal).map((tal) => tal.toString(16).padStart(8, '0')).join('');
  assert.equal(port.uint32(), vantat[vid++]);
  assert.equal(port.nonce(), hex(8));
  const id = port.uuid().replaceAll('-', '');
  const ratt = hex(4);
  assert.equal(id.slice(0, 12), ratt.slice(0, 12));
  assert.equal(id.slice(17), ratt.slice(17));
});

test('varje färdig port är märkt som förutsägbar, och streamRng är det inte', () => {
  for (const port of [seededRandom('lab'), replayRandom(() => [4]), deterministicRandom('lab')]) assert.equal(port.allowDeterministic, true);
  const egen: RandomPort = { rng: streamRng(() => [4], () => {}), nonce: () => '', uuid: () => '' };
  assert.throws(() => journaledDraw(egen, (rng) => rng.int(0, 37)), RandomPortError, 'den som bygger en egen port märker den själv');
  assert.equal(journaledDraw({ ...egen, allowDeterministic: true }, (rng) => rng.int(0, 37)).result, 4);
});

test('uuidOf gör ett giltigt id av 32 hextecken', () => {
  assert.equal(uuidOf('0123456789abcdef0123456789abcdef'), '01234567-89ab-4def-8123-456789abcdef');
  assert.match(uuidOf('f'.repeat(64)), UUID);
});
