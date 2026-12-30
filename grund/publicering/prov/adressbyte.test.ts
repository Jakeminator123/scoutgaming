// Spelets adress och namn: unik per bolag, gamla namn följer spelet, revisionen, taket, journalen och kapplöpningen.
// Rad N i en kommentar är det gamla fallet i test/operators/operator-portal-postgres.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { bytAdress, bytNamn } from '../lagring/adressbyte.ts';
import { SPELBART } from '../lagring/spelbart.ts';
import { MAX_GAMLA_NAMN } from '../tak.ts';
import type { Spel } from '../typer.ts';
import { avtryck, iFoljd, journalen, provaJournalfel, provaRader, skriver, utfall, type Varld, varld } from './hjalp.ts';
import { RADER } from './rader/namn-och-borttagning.ts';

const { a: A, b: B } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const requestId = '00000000-0000-4000-8000-0000000000be';
const OKANT = '00000000-0000-4000-8000-0000000000ff';

/** Byter adress som bolagets administratör. */
const byt = async (v: Varld, gameId: string, adress: string, expectedRevision: number, operatorId: string = A): Promise<Spel> => {
  const aktor = await v.aktor(operatorId === B ? 'bAdmin' : 'aAdmin');
  return skriver(v, (tx) => bytAdress(tx, aktor, { operatorId, gameId, adress, expectedRevision, requestId }));
};
const nej = (v: Varld, ...val: [gameId: string, adress: string, expectedRevision: number, operatorId?: string]): Promise<string> =>
  utfall(() => byt(v, ...val));

/** Spelets alla adresser, den nuvarande först. */
const adresser = async (v: Varld, gameId: string): Promise<unknown[]> => (await v.admin.query<{ address: string; state: string }>(
  'SELECT address, state FROM publish.game_addresses WHERE game_id = $1 ORDER BY state, address', [gameId],
)).rows.map(({ address, state }) => [address, state]);

/** Spelet som ett namn leder till, med samma villkor som uppslaget läser. */
const leder = async (v: Varld, operatorId: string, adress: string): Promise<string | null> => (await v.admin.query<{ id: string }>(
  `SELECT g.id FROM publish.game_addresses a JOIN publish.games g ON g.id = a.game_id JOIN identity.operators o ON o.id = g.operator_id
   WHERE a.operator_id = $1 AND a.address = $2 AND ${SPELBART}`, [operatorId, adress],
)).rows[0]?.id ?? null;

const nyaRader = async (v: Varld, antal: number): Promise<unknown[]> => (await journalen(v)).slice(antal).map((rad) =>
  [rad.operator_id, rad.actor_id, rad.action, rad.subject_kind, rad.subject_id, rad.revision_before, rad.revision_after, rad.detail]);

// Rad 115
test('en adress är unik i bolaget, ett gammalt namn förblir spelets, och revisionen prövas', async (t) => {
  const v = await varld(t);
  const forst = await byt(v, oppet, 'maud-skogen', 1);
  assert.deepEqual([forst.id, forst.adress, forst.revision, forst.namn, forst.lage, forst.version],
    [oppet, 'maud-skogen', 2, 'Spel A1', 'live', 2]);
  assert.equal(await nej(v, oppet, 'maud-annan', 1), 'inaktuell');
  assert.equal(await nej(v, pausat, 'maud-skogen', 1), 'adress_upptagen', 'ett annat spels nuvarande namn');
  assert.deepEqual(await byt(v, oppet, 'maud-skogen', 2), forst, 'samma adress ändrar inget');
  assert.equal(await nej(v, oppet, 'maud-skogen', 1), 'inaktuell', 'revisionen prövas också för samma adress');

  assert.equal((await byt(v, oppet, 'maud-dalen', 2)).revision, 3);
  assert.deepEqual(await adresser(v, oppet), [['maud-dalen', 'current'], ['maud-skogen', 'previous'], ['spel-a1', 'previous']]);
  for (const gammalt of ['maud-skogen', 'spel-a1']) {
    assert.equal(await nej(v, pausat, gammalt, 1), 'adress_upptagen', `${gammalt} är ett annat spels gamla namn`);
  }

  // Spelet tar tillbaka sitt eget namn: det gamla och det nuvarande byter plats.
  assert.deepEqual([(await byt(v, oppet, 'maud-skogen', 3)).adress, await adresser(v, oppet)],
    ['maud-skogen', [['maud-skogen', 'current'], ['maud-dalen', 'previous'], ['spel-a1', 'previous']]]);
  assert.deepEqual(await adresser(v, pausat), [['spel-a2', 'current']]);
  assert.equal(await nej(v, OKANT, 'ny-adress', 1), 'saknas');
  assert.equal(await nej(v, oppet, 'ny-adress', 4, OKANT), 'saknas');
});

// Rad 141
test('högst tio gamla namn: det elfte bytet nekas och ändrar inget', async (t) => {
  const v = await varld(t);
  let revision = 1;
  for (let nr = 1; nr <= MAX_GAMLA_NAMN; nr++) ({ revision } = await byt(v, oppet, `bord-${nr}`, revision));
  assert.equal(MAX_GAMLA_NAMN, 10);
  assert.equal((await adresser(v, oppet)).length, 11);
  const fore = await avtryck(v);
  assert.equal(await nej(v, oppet, 'bord-ny', revision), 'for_manga_namn');
  assert.equal(await nej(v, oppet, 'spel-a2', revision), 'adress_upptagen', 'ett upptaget namn är upptaget också vid taket');
  assert.deepEqual(await avtryck(v), fore);
  // Ett eget gammalt namn gör inte historiken längre.
  assert.equal((await byt(v, oppet, 'spel-a1', revision)).adress, 'spel-a1');
  assert.equal((await adresser(v, oppet)).length, 11);
});

// Rad 154
test('inget bolag tar eller ser ett annat bolags adresser', async (t) => {
  const v = await varld(t);
  await byt(v, oppet, 'maud-skogen', 1);
  // Samma namn är ledigt i ett annat bolag.
  assert.equal((await byt(v, bOppet, 'maud-skogen', 1, B)).adress, 'maud-skogen');
  assert.deepEqual([await leder(v, A, 'maud-skogen'), await leder(v, B, 'maud-skogen')], [oppet, bOppet]);

  const fore = await avtryck(v);
  assert.equal(await nej(v, bOppet, 'kapad', 2), 'saknas', 'ett annat bolags spel i det egna bolaget');
  assert.equal(await nej(v, oppet, 'kapad', 2, B), 'saknas');
  const aAdmin = await v.aktor('aAdmin');
  assert.equal(await utfall(() => skriver(v, (tx) =>
    bytAdress(tx, aAdmin, { operatorId: B, gameId: bOppet, adress: 'kapad', expectedRevision: 2, requestId }))), 'saknas');
  assert.deepEqual(await avtryck(v), fore);
});

// Rad 172
test('varje byte är en rad i journalen, i samma transaktion', async (t) => {
  const v = await varld(t);
  const antal = (await journalen(v)).length;
  await byt(v, oppet, 'maud-skogen', 1);
  await byt(v, oppet, 'maud-dalen', 2);
  await byt(v, oppet, 'maud-dalen', 3);
  assert.equal(await nej(v, pausat, 'maud-skogen', 1), 'adress_upptagen');
  const rad = (fore: number, fran: string, till: string): unknown[] =>
    [A, ID.konton.aAdmin, 'game.address', 'game', oppet, fore, fore + 1, { adress: { fran, till }, av: { slag: 'operator' } }];
  assert.deepEqual(await nyaRader(v, antal), [rad(1, 'spel-a1', 'maud-skogen'), rad(2, 'maud-skogen', 'maud-dalen')]);
});

// Rad 236
test('handlingen och den som handlar väljs aldrig av begäran', async (t) => {
  const v = await varld(t);
  const antal = (await journalen(v)).length;
  const aktor = await v.aktor('aAdmin');
  const pahittat = { handling: 'game.published', aktorId: ID.konton.scout, slag: 'scene', detalj: { pahittat: true } };
  const val = { ...pahittat, operatorId: A, gameId: oppet, requestId };
  await skriver(v, (tx) => bytAdress(tx, aktor, { ...val, adress: 'maud-skogen', expectedRevision: 1 }));
  await skriver(v, (tx) => bytNamn(tx, aktor, { ...val, namn: 'Maud', expectedRevision: 2 }));
  const av = { slag: 'operator' };
  assert.deepEqual(await nyaRader(v, antal), [
    [A, ID.konton.aAdmin, 'game.address', 'game', oppet, 1, 2, { adress: { fran: 'spel-a1', till: 'maud-skogen' }, av }],
    [A, ID.konton.aAdmin, 'game.renamed', 'game', oppet, 2, 3, { namn: { fran: 'Spel A1', till: 'Maud' }, av }],
  ]);
});

// Rad 245. Förr lämnade spelet bolagets paket, nu är det borttaget.
test('ett borttaget spels namn leder ingenstans men är upptaget', async (t) => {
  const v = await varld(t);
  await byt(v, oppet, 'maud-skogen', 1);
  assert.deepEqual([await leder(v, A, 'spel-a1'), await leder(v, A, 'maud-skogen')], [oppet, oppet]);
  await v.admin.query("UPDATE publish.games SET status = 'removed', removed_at = now() WHERE id = $1", [oppet]);
  for (const namn of ['spel-a1', 'maud-skogen', 'spel-a3']) {
    assert.equal(await leder(v, A, namn), null, namn);
    assert.equal(await nej(v, pausat, namn, 1), 'adress_upptagen', namn);
  }
  for (const gameId of [oppet, borttaget]) assert.equal(await nej(v, gameId, 'ny-adress', 2), 'borttaget');
});

// Rad 263
test('ett id med fel form ger saknas, och en adress, ett namn eller en nyckel med fel form ogiltigt', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const fore = await avtryck(v);
  for (const id of ['Room-1', '', `${oppet}\n`]) {
    assert.equal(await nej(v, id, 'maud-skogen', 1), 'saknas', id);
    assert.equal(await nej(v, oppet, 'maud-skogen', 1, id), 'saknas', id);
  }
  for (const adress of ['Maud', 'a', 'x'.repeat(49), 'maud--skogen', '-maud', 'maud skogen', 'original', '', null as unknown as string]) {
    assert.equal(await nej(v, oppet, adress, 1), 'ogiltigt', String(adress));
  }
  const val = { operatorId: A, gameId: oppet, expectedRevision: 1, requestId };
  for (const namn of ['', '   ', 'x'.repeat(101), 'Bord\n1']) {
    assert.equal(await utfall(() => skriver(v, (tx) => bytNamn(tx, aktor, { ...val, namn }))), 'ogiltigt', namn);
  }
  const trasig = { ...val, requestId: 'inget-id' };
  assert.equal(await utfall(() => skriver(v, (tx) => bytAdress(tx, aktor, { ...trasig, adress: 'ny-adress' }))), 'ogiltigt');
  assert.equal(await utfall(() => skriver(v, (tx) => bytNamn(tx, aktor, { ...trasig, namn: 'Nytt' }))), 'ogiltigt');
  assert.deepEqual(await avtryck(v), fore);
});

test('ett nytt namn lämnar adressen, och samma namn ger ingen rad i journalen', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const antal = (await journalen(v)).length;
  const dop = (namn: string, expectedRevision: number): Promise<Spel> =>
    skriver(v, (tx) => bytNamn(tx, aktor, { operatorId: A, gameId: pausat, namn, expectedRevision, requestId }));
  const spel = await dop('  Kvällsbordet ', 1);
  assert.deepEqual([spel.namn, spel.adress, spel.revision, spel.lage, spel.pausadAv], ['Kvällsbordet', 'spel-a2', 2, 'paused', 'operator']);
  assert.deepEqual(await dop('Kvällsbordet', 2), spel);
  assert.equal(await utfall(() => dop('Kvällsbordet', 1)), 'inaktuell');
  assert.deepEqual(await adresser(v, pausat), [['spel-a2', 'current']]);
  assert.deepEqual(await nyaRader(v, antal), [
    [A, ID.konton.aAdmin, 'game.renamed', 'game', pausat, 1, 2, { namn: { fran: 'Spel A2', till: 'Kvällsbordet' }, av: { slag: 'operator' } }],
  ]);
});

test('två spel som samtidigt byter till samma namn: ett får det', async (t) => {
  const v = await varld(t, { riktig: true });
  const aktor = await v.aktor('aAdmin');
  const antal = (await journalen(v)).length;
  // Utan bolagets lås ser det andra bytet ett ledigt namn.
  const tar = (gameId: string) => (tx: Tx) =>
    bytAdress(tx, aktor, { operatorId: A, gameId, adress: 'maud-skogen', expectedRevision: 1, requestId });
  const svaren = await iFoljd(v, tar(oppet), tar(pausat));
  assert.deepEqual(svaren.map(({ kod }) => kod), ['ja', 'adress_upptagen']);
  assert.deepEqual(await adresser(v, oppet), [['maud-skogen', 'current'], ['spel-a1', 'previous']]);
  assert.deepEqual(await adresser(v, pausat), [['spel-a2', 'current']]);
  assert.equal((await journalen(v)).length, antal + 1);
});

// Alla sex funktionerna i den här delen, också borttagningens.
test('varje funktion mot varje person', async (t) => {
  await provaRader(await varld(t), RADER);
});

test('utan raden i journalen är inget skrivet', async (t) => {
  await provaJournalfel(await varld(t), RADER);
});
