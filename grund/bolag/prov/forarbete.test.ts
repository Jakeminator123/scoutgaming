// Ett förarbete i en rutt som gäller ett bolag. skyddad() prövar bara sessionen, så redan prövar rätten i bolaget först.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Rutt, skyddad, svar } from '@scout/grund-konton';
import { ID } from '@scout/prov-fixtur';
import { bolagBakom } from '../index.ts';
import { anropa, varld } from './hjalp.ts';

const { a: A, b: B } = ID.bolag;

test('bara den som har rätten i bolaget startar förarbetet eller får det sparade svaret', async (t) => {
  const v = await varld(t);
  await v.admin.query(`CREATE SCHEMA provet;
    CREATE TABLE provet.sparat (bolag uuid, konto uuid, nyckel text, adress text NOT NULL, PRIMARY KEY (bolag, konto, nyckel));
    GRANT USAGE ON SCHEMA provet TO webb;
    GRANT SELECT, INSERT ON provet.sparat TO webb`);
  const lager = new Set<string>();
  let nr = 0;
  let under: () => Promise<unknown> = async () => {};
  const rutt: Rutt = skyddad(v.app, {
    slag: 'skriv',
    yta: 'operator',
    indata: (ra) => ra as { nyckel: string },
    async redan({ tx, aktor, delar, indata }) {
      const { bolag } = await bolagBakom(tx, aktor, delar.bolag!, 'spel.publicera');
      const { rows } = await tx.query<{ adress: string }>(
        'SELECT adress FROM provet.sparat WHERE bolag = $1 AND konto = $2 AND nyckel = $3',
        [bolag.id, aktor.kontoId, indata.nyckel],
      );
      return rows[0] ? svar(200, rows[0]) : null;
    },
    async forarbete() {
      const adress = `fil-${(nr += 1)}`;
      lager.add(adress);
      await under();
      return { varde: adress, stada: async () => void lager.delete(adress) };
    },
  }, async ({ tx, aktor, delar, indata, forarbetat }) => {
    const { bolag } = await bolagBakom(tx, aktor, delar.bolag!, 'spel.publicera');
    await tx.query('INSERT INTO provet.sparat (bolag, konto, nyckel, adress) VALUES ($1, $2, $3, $4)', [
      bolag.id, aktor.kontoId, indata.nyckel, forarbetat,
    ]);
    return svar(200, { adress: forarbetat });
  });
  const skicka = async (huvuden: Headers, bolag: string, nyckel = 'n1'): Promise<unknown[]> => {
    const ut = await anropa(rutt, { kropp: { nyckel }, huvuden, delar: { bolag } });
    return [ut.status, ut.kod ?? (ut.kropp as { adress: string }).adress];
  };
  const medlemskap = (lage: string) =>
    v.admin.query('UPDATE identity.operator_memberships SET status = $1 WHERE operator_id = $2 AND account_id = $3', [lage, A, ID.konton.aAdmin]);

  const { huvuden: admin } = await v.aktor('aAdmin');
  const { huvuden: lasare } = await v.aktor('aLasare');
  const { huvuden: annan } = await v.aktor('bAdmin');
  assert.deepEqual(await skicka(lasare, 'bolag-a'), [403, 'nekad'], 'läsaren saknar rätten');
  assert.deepEqual(await skicka(annan, 'bolag-a'), [404, 'saknas'], 'ett annat bolags administratör');
  assert.equal(nr, 0, 'ingen nekad har startat förarbetet');

  assert.deepEqual(await skicka(admin, 'bolag-a'), [200, 'fil-1']);
  assert.deepEqual(await skicka(admin, 'bolag-a'), [200, 'fil-1'], 'samma nyckel igen');
  assert.deepEqual(await skicka(annan, 'bolag-a'), [404, 'saknas'], 'samma nyckel från ett annat bolag');
  assert.equal(nr, 1);

  // Ett konto i två bolag: samma nyckel i bolag B ger aldrig svaret från bolag A.
  await v.admin.query(
    "INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')",
    [B, ID.konton.aAdmin],
  );
  assert.deepEqual(await skicka(admin, 'bolag-b'), [200, 'fil-2']);
  assert.deepEqual(await skicka(admin, 'bolag-a'), [200, 'fil-1']);

  await medlemskap('suspended');
  assert.deepEqual(await skicka(admin, 'bolag-a'), [404, 'saknas'], 'den avstängda får inte det sparade svaret');
  assert.deepEqual(await skicka(admin, 'bolag-a', 'n2'), [404, 'saknas'], 'och startar inget nytt');
  assert.equal(nr, 2);
  await medlemskap('active');

  // Medlemskapet försvinner medan förarbetet körs: gor nekar, och filen städas.
  under = () => medlemskap('suspended');
  assert.deepEqual(await skicka(admin, 'bolag-a', 'n3'), [404, 'saknas']);
  assert.deepEqual([nr, [...lager].sort()], [3, ['fil-1', 'fil-2']]);
});
