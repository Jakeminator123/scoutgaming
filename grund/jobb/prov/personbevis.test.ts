// Personbeviset: bara dörren ./utfarda ger det, och det gäller en person, ett ändamål och en transaktion.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import * as utfardandet from '@scout/grund-jobb/utfarda';
import { JobbFel } from '../fel.ts';
import { type Andamal, kravPersonbevis, type Personbevis } from '../personbevis.ts';
import { bevis, medHallen, medKod, PERSON } from './hjalp.ts';

/** Beviset prövas utan databas. */
function provpool(): Databaspool {
  const query = async (sql: string) => ({ rows: [], rowCount: 0, command: sql });
  return { query, connect: async () => ({ query, release: () => {} }), end: async () => {} };
}
const iTx = (arbete: (tx: Tx) => void): Promise<void> => transaktion(provpool(), async (tx) => arbete(tx));

const felPerson = (fel: unknown): boolean => {
  assert.ok(fel instanceof JobbFel);
  assert.deepEqual([fel.kod, fel.status], ['fel_person', 403]);
  assert.ok(!String(fel.stack).includes(PERSON.a) && !JSON.stringify(fel).includes(PERSON.a));
  return true;
};

test('beviset ger personen det gavs för, och null är ett uttalat val', () =>
  iTx((tx) => {
    for (const andamal of ['bygga', 'leverantor', 'radera'] as const) {
      assert.equal(kravPersonbevis(tx, bevis(tx, PERSON.a, andamal), andamal), PERSON.a);
      assert.equal(kravPersonbevis(tx, bevis(tx, PERSON.b, andamal), andamal), PERSON.b);
    }
    assert.equal(kravPersonbevis(tx, null, 'bygga'), null);
    assert.equal(kravPersonbevis(tx, null, 'leverantor'), null);
    // En radering utan person är alltid ett misstag.
    assert.throws(() => kravPersonbevis(tx, null, 'radera'), felPerson);
  }));

test('ett påhittat, ett kopierat och ett glömt bevis nekas', () =>
  iTx((tx) => {
    const akta = bevis(tx);
    // @ts-expect-error ett tomt objekt är inget bevis
    assert.throws(() => kravPersonbevis(tx, {}, 'bygga'), felPerson);
    // @ts-expect-error ett glömt bevis
    assert.throws(() => kravPersonbevis(tx, undefined, 'bygga'), felPerson);
    // @ts-expect-error ett id är inget bevis
    assert.throws(() => kravPersonbevis(tx, PERSON.a, 'bygga'), felPerson);
    // Med as går det förbi typerna, men inte förbi registret.
    for (const falskt of [{ tx, personId: PERSON.a, andamal: 'bygga' }, { ...akta }, structuredClone(akta), Object.create(akta), 0, false]) {
      assert.throws(() => kravPersonbevis(tx, falskt as Personbevis, 'bygga'), felPerson);
    }
  }));

test('ett bevis ur en annan transaktion nekas, både en som är slut och en som pågår', async () => {
  let gammalt: Personbevis | undefined;
  await iTx((yttre) => {
    gammalt = bevis(yttre);
  });
  await iTx((tx) => assert.throws(() => kravPersonbevis(tx, gammalt!, 'bygga'), felPerson));

  await medHallen(provpool(), async (tx) => ({ tx, pagaende: bevis(tx) }), async (forsta) => {
    await iTx((andra) => {
      assert.throws(() => kravPersonbevis(andra, forsta.pagaende, 'bygga'), felPerson);
      // Den andra transaktionens eget bevis gäller fortfarande, men bara i den.
      assert.equal(kravPersonbevis(andra, bevis(andra, PERSON.b), 'bygga'), PERSON.b);
    });
    assert.equal(kravPersonbevis(forsta.tx, forsta.pagaende, 'bygga'), PERSON.a);
  });
});

test('ett bevis för ett ändamål duger inte till ett annat', () =>
  iTx((tx) => {
    const alla: Andamal[] = ['bygga', 'leverantor', 'radera'];
    for (const gavs of alla) {
      for (const kravs of alla.filter((ett) => ett !== gavs)) {
        assert.throws(() => kravPersonbevis(tx, bevis(tx, PERSON.a, gavs), kravs), felPerson, `${gavs} till ${kravs}`);
      }
    }
  }));

test('innehållet går inte att byta efteråt, och ett id med fel form ger inget bevis', () =>
  iTx((tx) => {
    const val = { personId: PERSON.a, andamal: 'bygga' as Andamal };
    const ett = utfardandet.utfardaPersonbevis(tx, val);
    val.personId = PERSON.b;
    val.andamal = 'radera';
    assert.equal(kravPersonbevis(tx, ett, 'bygga'), PERSON.a);
    assert.throws(() => Object.assign(ett, { personId: PERSON.b }), TypeError);
    for (const personId of ['person-a', '', PERSON.a.toUpperCase().replace('8', 'X')]) assert.throws(() => bevis(tx, personId), medKod('felformad'));
  }));

test('bara den egna dörren utfärdar bevis, och huvuddörren släpper varken ut det eller registret', async () => {
  assert.deepEqual(Object.keys(utfardandet), ['utfardaPersonbevis']);
  const dorren = await import('@scout/grund-jobb');
  assert.ok('koa' in dorren);
  for (const namn of ['utfardaPersonbevis', 'UTFARDADE', 'kravPersonbevis']) assert.ok(!(namn in dorren), namn);
});
