// Spelets adress: formen, sökvägen och valet av speltyp. Formen jämförs med databasens spärr.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UPPTAGNA } from '@scout/grund-bolag/slug';
import { ID } from '@scout/prov-fixtur';
import { arSpeladress, lasSpeladress, lasSpeltyp, speladress, SPELTYPER, type Speltyp } from '../adress.ts';
import { varld } from './hjalp.ts';

const GILTIGA = ['skogen-1', 'b2', '22', 'bord-1', 'x'.repeat(48)];
const OGILTIGA = [
  '', 'a', 'x'.repeat(49), 'Skogen', 'skogen--1', '-skogen', 'skogen-', 'skogen_1', 'höst', 'skogen 1', ' skogen', 'skogen\n', 'skogen%2D1',
  'skogen/1', 'skogen.1',
];
const RESERVERADE = ['original', 'constructor', 'prototype'];

// apps/web/test/table-address.mjs:18
test('adressen är exakt bolag, spel och spelbord', () => {
  for (const namn of GILTIGA) assert.equal(arSpeladress(namn), true, namn);
  for (const varde of [...OGILTIGA, null, undefined, 7, ['b2']]) assert.equal(arSpeladress(varde), false, String(varde));
  assert.deepEqual(lasSpeladress('/bolag-a/blackjack/skogen-1'), { bolag: 'bolag-a', spel: 'blackjack', bord: 'skogen-1' });
  const nekade = [
    '/bolag-a', '/bolag-a/blackjack', '/bolag-a/blackjack/skogen-1/', '/bolag-a/blackjack/skogen-1/x', '/bolag-a/poker/skogen-1',
    '/bolag-a/roulette/skogen-1', '/Bolag-a/blackjack/skogen-1', '/bolag-a/Blackjack/skogen-1', '/bolag-a/blackjack/Skogen',
    '//bolag-a/blackjack/skogen-1', 'bolag-a/blackjack/skogen-1', '/bolag-a//skogen-1', '/bolag-a/blackjack/s',
    `/${'a'.repeat(64)}/blackjack/skogen-1`, '/bolag-a/blackjack/skogen-1\n', '/bolag-a/blackjack/skogen-1?x=1', '',
  ];
  for (const sokvag of nekade) assert.equal(lasSpeladress(sokvag), null, sokvag);
  assert.equal(lasSpeladress(null as unknown as string), null);
  for (const slug of UPPTAGNA) assert.equal(lasSpeladress(`/${slug}/blackjack/skogen-1`), null, slug);

  const del = { bolag: 'bolag-a', spel: 'blackjack' as Speltyp, bord: 'skogen-1' };
  assert.equal(speladress(del), '/bolag-a/blackjack/skogen-1');
  for (const fel of [{ bolag: 'studio' }, { spel: 'poker' as Speltyp }, { bord: 'Skogen' }, { bord: 'original' }]) {
    assert.throws(() => speladress({ ...del, ...fel }), RangeError, JSON.stringify(fel));
  }
});

test('de reserverade namnen nekas, men bara hela namnet', () => {
  for (const namn of RESERVERADE) {
    assert.equal(arSpeladress(namn), false, namn);
    assert.equal(lasSpeladress(`/bolag-a/blackjack/${namn}`), null, namn);
    assert.equal(arSpeladress(`${namn}-1`), true, namn);
  }
});

test('sökvägen läses ordagrant: ingen avkodning, och den längsta går igenom', () => {
  for (const sokvag of ['/bolag-a/blackjack/skogen%2D1', '/bolag%2Da/blackjack/skogen-1', '/bolag-a/black%6Aack/skogen-1', '/bolag-a%2Fblackjack/skogen-1']) {
    assert.equal(lasSpeladress(sokvag), null, sokvag);
  }
  // Taket på 200 tecken syns aldrig i svaret: den längsta giltiga sökvägen är 123. Den ska gå igenom.
  const langst = { bolag: 'a'.repeat(63), spel: 'blackjack' as Speltyp, bord: 'b'.repeat(48) };
  assert.deepEqual(lasSpeladress(speladress(langst)), langst);
});

test('inget valt spel är blackjack, och ett okänt eller dubbelt är inget', () => {
  assert.deepEqual(SPELTYPER, ['blackjack']);
  assert.ok(Object.isFrozen(SPELTYPER));
  assert.equal(lasSpeltyp([]), 'blackjack');
  assert.equal(lasSpeltyp(['blackjack']), 'blackjack');
  for (const varden of [['blackjack', 'blackjack'], ['roulette'], ['Blackjack'], [''], ['toString'], ['poker', 'blackjack']]) {
    assert.equal(lasSpeltyp(varden), null, varden.join(','));
  }
});

test('koden och databasens spärr ger samma svar, och bara koden känner de reserverade namnen', async (t) => {
  const { admin } = await varld(t);
  const databasen = async (namn: string): Promise<boolean> => {
    try {
      await admin.query("INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, $2, $3, 'previous')", [
        ID.bolag.a, namn, ID.spel.oppet,
      ]);
      return true;
    } catch (fel) {
      assert.equal((fel as { constraint?: string }).constraint, 'game_addresses_address_check', namn);
      return false;
    }
  };
  for (const namn of [...GILTIGA, ...OGILTIGA]) assert.equal(await databasen(namn), arSpeladress(namn), JSON.stringify(namn));
  for (const namn of RESERVERADE) assert.equal(await databasen(namn), true, namn);
});
