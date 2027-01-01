// Vem som får vad: databasens roller med riktiga inloggningar, och en annan persons dealer. Kontots rätt prövas av rutterna.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@scout/grund-databas';
import { bestall } from '@scout/grund-jobb';
import {
  borjaRadera, dealerbevis, draTillbaka, knytPerson, korRadering, kravPerson, lamnaSamtycke, lasFilensPersonlage, lasPersoner, lasRaderingsspel,
  raderingsfoljd, skapaPerson, sparaUnderlag,
} from '../lagring.ts';
import { A, B, databasNej, felkod, gor, JA, KONTO, medDealrar, NU, nyDealer, nyFil, nyttId, personFel, radera, rader } from './hjalp.ts';

const FRI = { dealer: nyttId(325), docka: nyttId(335), dator: nyttId(345) };
const UTAN_RATT = databasNej('42501');

test('webben, spelservern, läsrollen och dealerworkern nekas varje skrivning som är studions', async (t) => {
  const { admin, som, studio } = await medDealrar(t);
  await nyDealer(admin, FRI, null);
  const { kvitto } = await raderingsfoljd(studio, A.id);
  const val = { personId: A.id, kontoId: KONTO, nu: NU };
  const alla: Record<string, (tx: Tx) => Promise<unknown>> = {
    skapaPerson: (tx) => skapaPerson(tx, { ...val, id: nyttId(303), namn: 'Provfigur Cé' }),
    lamnaSamtycke: (tx) => lamnaSamtycke(tx, { ...JA, ...val, textversion: 'text-2', bevisFilId: A.bevis }),
    draTillbaka: (tx) => draTillbaka(tx, val),
    borjaRadera: (tx) => borjaRadera(tx, { ...val, namn: A.namn, kvitto }),
    knytPerson: (tx) => knytPerson(tx, { ...val, dealerIds: [FRI.dealer] }, async (inre, { dealerId, personId }) => {
      await inre.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [personId, dealerId]);
    }),
  };
  const fore = await rader(admin);
  for (const roll of ['webb', 'spelserver', 'lasning', 'dealerworker'] as const) {
    const pool = som(roll);
    for (const [namn, arbete] of Object.entries(alla)) await assert.rejects(gor(pool, arbete), UTAN_RATT, `${roll}: ${namn}`);
  }
  assert.deepEqual(await rader(admin), fore);
  // Samma anrop går igenom för studion, så det är rollen som nekas och inget annat.
  for (const namn of ['skapaPerson', 'lamnaSamtycke', 'draTillbaka', 'knytPerson']) await gor(studio, alla[namn]!);
});

test('bara dealerworkern kör raderingen, och studion bara börjar den', async (t) => {
  const { admin, som, studio } = await medDealrar(t);
  const { jobbId } = await radera(studio, A);
  const fore = await rader(admin);
  for (const roll of ['studio', 'webb', 'spelserver', 'lasning'] as const) {
    await assert.rejects(gor(som(roll), (tx) => korRadering(tx, { personId: A.id, jobbId })), UTAN_RATT, roll);
  }
  assert.deepEqual(await rader(admin), fore);
});

test('dealerworkern får pröva samtycket innan den sparar, men webben når aldrig en person', async (t) => {
  const { som } = await medDealrar(t);
  const krav = (tx: Tx): Promise<unknown> => kravPerson(tx, { personId: A.id, andamal: 'bygga', nu: NU });
  const genomDealern = (tx: Tx): Promise<unknown> => dealerbevis(tx, { dealerId: A.dealer, andamal: 'bygga', nu: NU });
  await gor(som('dealerworker'), krav);
  await gor(som('dealerworker'), genomDealern);
  assert.equal((await raderingsfoljd(som('dealerworker'), A.id)).dealrar, 1);
  for (const roll of ['webb', 'spelserver', 'lasning'] as const) {
    await assert.rejects(gor(som(roll), krav), UTAN_RATT, roll);
    await assert.rejects(gor(som(roll), genomDealern), UTAN_RATT, roll);
    await assert.rejects(raderingsfoljd(som(roll), A.id), UTAN_RATT, roll);
    await assert.rejects(lasPersoner(som(roll), NU), UTAN_RATT, roll);
    await assert.rejects(lasFilensPersonlage(som(roll), A.docka), UTAN_RATT, roll);
  }
  // Samma läsningar går för studion, så det är rollen som nekas.
  assert.equal((await lasPersoner(som('studio'), NU)).length, 2);
  assert.equal(await lasFilensPersonlage(som('studio'), A.docka), 'active');
});

test('dealerworkern lägger en bild i underlaget en gång, och bara en privat bild som bär personens märke', async (t) => {
  const { admin, som, arbetare } = await medDealrar(t);
  const bild = await nyFil(admin, nyttId(351), 'personer', A.id);
  const spara = (personId: string, filId: string) => (tx: Tx): Promise<void> => sparaUnderlag(tx, { personId, filId, slag: 'image' });
  for (let gang = 0; gang < 2; gang++) await gor(arbetare, spara(A.id, bild));
  await assert.rejects(gor(arbetare, spara(B.id, bild)), personFel('annan_person', 'filId'));
  await assert.rejects(gor(arbetare, spara(A.id, nyttId(352))), felkod('saknas'));
  for (const roll of ['webb', 'spelserver', 'lasning'] as const) await assert.rejects(gor(som(roll), spara(A.id, bild)), UTAN_RATT, roll);
  const { rows } = await admin.query('SELECT person_id, kind, asset_id FROM studio.person_inputs');
  assert.deepEqual(rows, [{ person_id: A.id, kind: 'image', asset_id: bild }]);
});

test('studion lägger en inlämnad docka i underlaget, omärkt eller med personens märke, och aldrig en annan persons', async (t) => {
  const { admin, som, studio } = await medDealrar(t);
  const [omarkt, markt, bild] = [
    await nyFil(admin, nyttId(353), 'dockor', null), await nyFil(admin, nyttId(354), 'dockor', A.id), await nyFil(admin, nyttId(355), 'personer', A.id),
  ];
  const spara = (personId: string, filId: string) => (tx: Tx): Promise<void> => sparaUnderlag(tx, { personId, filId, slag: 'scan' });
  await assert.rejects(gor(studio, spara(B.id, markt)), personFel('annan_person', 'filId'));
  await assert.rejects(gor(studio, spara(A.id, bild)), felkod('saknas'));
  for (const roll of ['webb', 'spelserver', 'lasning'] as const) await assert.rejects(gor(som(roll), spara(A.id, omarkt)), UTAN_RATT, roll);
  for (const filId of [omarkt, markt, omarkt]) await gor(studio, spara(A.id, filId));
  const { rows } = await admin.query('SELECT person_id, kind, asset_id FROM studio.person_inputs ORDER BY asset_id');
  assert.deepEqual(rows, [omarkt, markt].map((asset_id) => ({ person_id: A.id, kind: 'scan', asset_id })));
  // En film till en filmdealer följer samma regel, och slagen blandas aldrig ihop.
  const [film, annans] = [await nyFil(admin, nyttId(356), 'filmklipp', null), await nyFil(admin, nyttId(357), 'filmklipp', A.id)];
  const sparaFilm = (personId: string, filId: string) => (tx: Tx): Promise<void> => sparaUnderlag(tx, { personId, filId, slag: 'film' });
  await assert.rejects(gor(studio, sparaFilm(B.id, annans)), personFel('annan_person', 'filId'));
  await assert.rejects(gor(studio, sparaFilm(A.id, omarkt)), felkod('saknas'));
  for (let gang = 0; gang < 2; gang++) await gor(studio, sparaFilm(A.id, film));
  assert.deepEqual((await admin.query("SELECT asset_id FROM studio.person_inputs WHERE kind = 'film'")).rows, [{ asset_id: film }]);
  // Raderingen läser vyn, och den ser dem nu som personens.
  const { rows: personens } = await admin.query('SELECT FROM studio.person_files WHERE person_id = $1 AND asset_id = $2', [A.id, omarkt]);
  assert.equal(personens.length, 1);
});

test('bara studion läser namnen på spelen som en radering byter', async (t) => {
  const { som } = await medDealrar(t);
  // Dealerworkern läser personen men inte spelen. Den får bara byta namnen, genom erase_person.
  for (const roll of ['webb', 'spelserver', 'lasning', 'dealerworker'] as const) {
    await assert.rejects(lasRaderingsspel(som(roll), A.id), UTAN_RATT, roll);
  }
  assert.deepEqual(await lasRaderingsspel(som('studio'), A.id), { pausas: 0, bolag: [] });
});

test('en persons bevis duger inte till en annan persons dealer', async (t) => {
  const { admin, studio } = await medDealrar(t);
  const bestallTill = (dealerId: string, nyckel: string): Promise<unknown> => gor(studio, async (tx) =>
    bestall(tx, {
      nyckel, dealerId, metod: 'gor-klar', recept: {}, notering: null, person: await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu: NU }), skapadAv: KONTO, nu: NU,
    }));
  await assert.rejects(bestallTill(B.dealer, nyttId(361)), felkod('fel_person'));
  assert.equal((await admin.query('SELECT FROM studio.orders')).rows.length, 0);
  await bestallTill(A.dealer, nyttId(362));
});
