// Borttagningen av ett spel och av ett bolag med dess spel: följden först, kvittot, namnet och det som står kvar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORTTAGNING_BEHALLER, type ScoutAktor } from '@scout/grund-bolag';
import { ID } from '@scout/prov-fixtur';
import { bytAdress, bytNamn } from '../lagring/adressbyte.ts';
import { provaBolagsborttagning, provaBorttagning, taBortBolagMedSpel, taBortSpel } from '../lagring/borttagning.ts';
import type { Forkontroll } from '../typer.ts';
import { avtryck, journalen, laser, skriver, utfall, type Varld, varld } from './hjalp.ts';

const { a: A, b: B, avstangt, scout: HUS } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const requestId = '00000000-0000-4000-8000-0000000000be';
const OKANT = '00000000-0000-4000-8000-0000000000ff';

const chefen = async (v: Varld): Promise<ScoutAktor> => (await v.aktor('scout')) as ScoutAktor;
type Bekraftat = { namn: string; kvitto: string };

const provaSpel = async (v: Varld, gameId: string, operatorId: string = A): Promise<Forkontroll> => {
  const chef = await chefen(v);
  return skriver(v, (tx) => provaBorttagning(tx, chef, { operatorId, gameId }));
};
const taSpel = async (v: Varld, gameId: string, val: Bekraftat, operatorId: string = A): Promise<string> => {
  const chef = await chefen(v);
  return utfall(() => skriver(v, (tx) => taBortSpel(tx, chef, { operatorId, gameId, ...val, requestId })));
};
const provaBolag = async (v: Varld, operatorId: string = A): Promise<Forkontroll> => {
  const chef = await chefen(v);
  return skriver(v, (tx) => provaBolagsborttagning(tx, chef, operatorId));
};
const taBolag = async (v: Varld, val: Bekraftat, operatorId: string = A): Promise<string> => {
  const chef = await chefen(v);
  return utfall(() => skriver(v, (tx) => taBortBolagMedSpel(tx, chef, { operatorId, ...val, requestId })));
};

/** Varje försök nekas med koden och skriver inget. */
async function nekas(v: Varld, fall: Readonly<Record<string, readonly [kod: string, gor: () => Promise<string>]>>): Promise<void> {
  const fore = await avtryck(v);
  for (const [vad, [kod, gor]] of Object.entries(fall)) assert.equal(await gor(), kod, vad);
  assert.deepEqual(await avtryck(v), fore, 'inget är skrivet');
}

const lagen = async (v: Varld, operatorId: string): Promise<unknown> => Object.fromEntries((await v.admin.query<{ id: string; status: string }>(
  'SELECT id, status FROM publish.games WHERE operator_id = $1', [operatorId])).rows.map(({ id, status }) => [id, status]));
const bolagslage = async (v: Varld, id: string): Promise<unknown> =>
  (await v.admin.query<{ status: string }>('SELECT status FROM identity.operators WHERE id = $1', [id])).rows[0]?.status;

/** Allt i publish som aldrig ändras av en borttagning. */
const bestaende = async (v: Varld): Promise<unknown> => {
  const { tilldelningar, adresser, versioner } = (await avtryck(v)) as Record<string, unknown>;
  return { tilldelningar, adresser, versioner };
};
const nyaRader = async (v: Varld, antal: number): Promise<unknown[]> => (await journalen(v)).slice(antal).map((rad) =>
  [rad.actor_id, rad.action, rad.subject_kind, rad.subject_id, rad.revision_before, rad.revision_after, rad.detail, rad.request_id]);
const AV = { slag: 'scout', roll: 'admin', vy: 'chef' };

// Ett spel -------------------------------------------------------------------------------------------------------

test('förkontrollen av ett spel visar följden, ger samma kvitto varje gång och skriver inget', async (t) => {
  const v = await varld(t);
  const fore = await avtryck(v);
  const { kvitto, ...svar } = await provaSpel(v, oppet);
  assert.deepEqual(svar, {
    namn: 'Spel A1', tillaten: true, kraver: [], paverkar: ['oppet'], tarBort: ['spel'],
    behaller: ['journal', 'ledger', 'publiceringar'],
  });
  assert.equal(svar.behaller, BORTTAGNING_BEHALLER);
  assert.match(kvitto, /^[0-9a-f]{64}$/);
  assert.equal((await provaSpel(v, oppet.toUpperCase(), A.toUpperCase())).kvitto, kvitto);
  assert.notEqual((await provaSpel(v, pausat)).kvitto, kvitto);
  assert.equal(await utfall(() => provaSpel(v, borttaget)), 'borttaget');
  for (const gameId of [bOppet, OKANT, 'x']) assert.equal(await utfall(() => provaSpel(v, gameId)), 'saknas', gameId);
  assert.deepEqual(await avtryck(v), fore);

  // Utan låset kan kvittot vara gammalt redan när det visas.
  const chef = await chefen(v);
  assert.equal(await utfall(() => laser(v, (tx) => provaBorttagning(tx, chef, { operatorId: A, gameId: oppet }))), 'lagring');
  assert.equal(await utfall(() => laser(v, (tx) => provaBolagsborttagning(tx, chef, A))), 'lagring');
});

test('förkontrollen säger om spelet är öppet för spelare, och kvittot gäller bara den följden', async (t) => {
  const v = await varld(t);
  const { rows } = await v.admin.query<{ id: string }>(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Utkast', 'SEK', $2) RETURNING id`,
    [A, OKANT]);
  assert.deepEqual((await provaSpel(v, pausat)).paverkar, [], 'pausat');
  assert.deepEqual((await provaSpel(v, rows[0]!.id)).paverkar, [], 'utkast');

  // Bolagets läge ändrar följden men inte spelets revision, så ett kvitto från det andra läget gäller inte.
  const satt = (status: string) => v.admin.query('UPDATE identity.operators SET status = $2 WHERE id = $1', [B, status]);
  const oppna = await provaSpel(v, bOppet, B);
  assert.deepEqual(oppna.paverkar, ['oppet']);
  await satt('suspended');
  const stangt = await provaSpel(v, bOppet, B);
  assert.deepEqual(stangt.paverkar, [], 'ett öppet spel i ett avstängt bolag');
  await satt('active');
  await nekas(v, { 'bolaget öppnat efter förkontrollen': ['inaktuell', () => taSpel(v, bOppet, stangt, B)] });
  assert.equal(await taSpel(v, bOppet, oppna, B), 'ja');
});

test('ett spel tas bara bort med rätt kvitto och rätt namn', async (t) => {
  const v = await varld(t);
  const namn = 'Spel A1';
  // Samma namn, samma revision och båda öppna: bara id:t skiljer de två kvittona.
  await v.admin.query("UPDATE publish.games SET name = $2, status = 'live', paused_by = NULL WHERE id = $1", [pausat, namn]);
  const { kvitto } = await provaSpel(v, oppet);
  const andras = await provaSpel(v, pausat);
  const ta = (val: Partial<Record<keyof Bekraftat, unknown>>) => () => taSpel(v, oppet, { namn, kvitto, ...val } as Bekraftat);
  await nekas(v, {
    'utan kvitto': ['inaktuell', ta({ kvitto: undefined })],
    'tomt kvitto': ['inaktuell', ta({ kvitto: '' })],
    'ett annat spels kvitto': ['inaktuell', ta({ kvitto: andras.kvitto })],
    'kvittot prövas före namnet': ['inaktuell', ta({ kvitto: '', namn: 'Fel' })],
    'fel namn': ['fel_namn', ta({ namn: 'Spel A2' })],
    'namnet med gemener': ['fel_namn', ta({ namn: 'spel a1' })],
    'namnet med blanksteg': ['fel_namn', ta({ namn: 'Spel A1 ' })],
    'utan namn': ['fel_namn', ta({ namn: undefined })],
    'i ett annat bolag': ['saknas', () => taSpel(v, oppet, { namn, kvitto }, B)],
    'redan borttaget': ['borttaget', () => taSpel(v, borttaget, { namn: 'Spel A3', kvitto })],
  });
  const chef = await chefen(v);
  assert.equal(await utfall(() => skriver(v, (tx) =>
    taBortSpel(tx, chef, { operatorId: A, gameId: oppet, namn, kvitto, requestId: 'x' }))), 'ogiltigt');

  // Ändrat efter förkontrollen: också när ändringen har tagits tillbaka.
  const utvecklare = await v.aktor('scout', 'utvecklare');
  for (const [nr, nytt] of ['Annat namn', namn].entries()) {
    await skriver(v, (tx) => bytNamn(tx, utvecklare, { operatorId: A, gameId: oppet, namn: nytt, expectedRevision: nr + 1, requestId }));
  }
  await nekas(v, { 'ändrat namn': ['inaktuell', ta({})] });
  const farskt = await provaSpel(v, oppet);
  await skriver(v, (tx) => bytAdress(tx, utvecklare, { operatorId: A, gameId: oppet, adress: 'ny-adress', expectedRevision: 3, requestId }));
  await nekas(v, { 'ändrad adress': ['inaktuell', ta(farskt)] });
  assert.equal(await taSpel(v, oppet, await provaSpel(v, oppet)), 'ja');
});

test('ett borttaget spel lämnar versioner, adresser och journal kvar', async (t) => {
  const v = await varld(t);
  const fore = await bestaende(v);
  const journal = await journalen(v);
  assert.equal(await taSpel(v, oppet, await provaSpel(v, oppet)), 'ja');
  assert.deepEqual(await lagen(v, A), { [oppet]: 'removed', [pausat]: 'paused', [borttaget]: 'removed' });
  const { rows } = await v.admin.query(
    'SELECT name, paused_by, current_version, revision, removed_at IS NOT NULL AS satt FROM publish.games WHERE id = $1', [oppet]);
  assert.deepEqual(rows, [{ name: 'Spel A1', paused_by: null, current_version: 2, revision: 2, satt: true }]);
  assert.deepEqual(await bestaende(v), fore);
  assert.deepEqual((await journalen(v)).slice(0, journal.length), journal);
  assert.deepEqual(await nyaRader(v, journal.length), [
    [ID.konton.scout, 'game.removed', 'game', oppet, 1, 2, { namn: 'Spel A1', adress: 'spel-a1', av: AV }, requestId],
  ]);
  assert.equal(await utfall(() => provaSpel(v, oppet)), 'borttaget');
  // Namnet är upptaget för alltid.
  const utvecklare = await v.aktor('scout', 'utvecklare');
  assert.equal(await utfall(() => skriver(v, (tx) =>
    bytAdress(tx, utvecklare, { operatorId: A, gameId: pausat, adress: 'spel-a1', expectedRevision: 1, requestId }))), 'adress_upptagen');
});

test('ett utkast, ett spel pausat med erasure och ett spel i ett avstängt bolag går att ta bort', async (t) => {
  const v = await varld(t);
  const { rows } = await v.admin.query<{ id: string }>(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Utkast', 'SEK', $2) RETURNING id`,
    [A, OKANT]);
  await v.admin.query("UPDATE publish.games SET paused_by = 'erasure' WHERE id = $1", [pausat]);
  await v.admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [B]);
  for (const [gameId, bolag] of [[rows[0]!.id, A], [pausat, A], [bOppet, B]] as const) {
    assert.equal(await taSpel(v, gameId, await provaSpel(v, gameId, bolag), bolag), 'ja', gameId);
  }
  assert.deepEqual(await lagen(v, B), { [bOppet]: 'removed' });
});

// Ett bolag ------------------------------------------------------------------------------------------------------

test('förkontrollen av ett bolag räknar upp spelen som försvinner och skriver inget', async (t) => {
  const v = await varld(t);
  // I namnordning, oavsett id. Det borttagna spelet står inte med.
  await v.admin.query("UPDATE publish.games SET name = 'Österbordet' WHERE id = $1", [oppet]);
  const fore = await avtryck(v);
  const { kvitto, ...svar } = await provaBolag(v);
  assert.deepEqual(svar, {
    namn: 'Bolag A', tillaten: true, kraver: [], paverkar: ['Spel A2', 'Österbordet'], tarBort: ['bolag', 'spel'],
    behaller: ['journal', 'ledger', 'publiceringar'],
  });
  assert.match(kvitto, /^[0-9a-f]{64}$/);
  assert.equal((await provaBolag(v, A.toUpperCase())).kvitto, kvitto);
  assert.deepEqual((await provaBolag(v, avstangt)).paverkar, [], 'ett avstängt bolag utan spel');
  for (const id of [OKANT, 'x']) assert.equal(await utfall(() => provaBolag(v, id)), 'saknas', id);
  assert.deepEqual(await avtryck(v), fore);
});

test('ett bolag tas bara bort med rätt kvitto och rätt namn', async (t) => {
  const v = await varld(t);
  const namn = 'Bolag A';
  const { kvitto } = await provaBolag(v);
  const andras = await provaBolag(v, B);
  const ta = (val: Partial<Record<keyof Bekraftat, unknown>> = {}) => () => taBolag(v, { namn, kvitto, ...val } as Bekraftat);
  await nekas(v, {
    'utan kvitto': ['inaktuell', ta({ kvitto: undefined })],
    'tomt kvitto': ['inaktuell', ta({ kvitto: '' })],
    'ett annat bolags kvitto': ['inaktuell', ta({ kvitto: andras.kvitto })],
    'kvittot prövas före namnet': ['inaktuell', ta({ kvitto: '', namn: 'Fel' })],
    'fel namn': ['fel_namn', ta({ namn: 'Bolag B' })],
    'namnet med blanksteg': ['fel_namn', ta({ namn: 'Bolag A ' })],
    'okänt bolag': ['saknas', () => taBolag(v, { namn, kvitto }, OKANT)],
  });
  const chef = await chefen(v);
  assert.equal(await utfall(() => skriver(v, (tx) =>
    taBortBolagMedSpel(tx, chef, { operatorId: A, namn, kvitto, requestId: 'x' }))), 'ogiltigt');
});

test('bolagets kvitto gäller inte när bolaget eller något av dess spel har ändrats', async (t) => {
  const v = await varld(t);
  const andringar: Readonly<Record<string, readonly [sql: string, varden: readonly unknown[]]>> = {
    'bolagets revision': ['UPDATE identity.operators SET revision = revision + 1 WHERE id = $1', [A]],
    'ett spels revision': ['UPDATE publish.games SET revision = revision + 1 WHERE id = $1', [pausat]],
    'ett nytt spel': [
      `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Nytt', 'SEK', $2)`, [A, OKANT]],
    'ett spel är borta': ["UPDATE publish.games SET status = 'removed', paused_by = NULL, removed_at = now() WHERE id = $1", [pausat]],
    // Lika många spel med samma revisioner som förut.
    'ett spel är bytt mot ett annat': [
      `WITH bort AS (UPDATE publish.games SET status = 'removed', removed_at = now() WHERE operator_id = $1 AND status = 'draft')
       INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Nytt', 'SEK', $2)`, [A, bOppet]],
  };
  for (const [vad, [sql, varden]] of Object.entries(andringar)) {
    const gammalt = await provaBolag(v);
    await v.admin.query(sql, varden);
    await nekas(v, { [vad]: ['inaktuell', () => taBolag(v, gammalt)] });
  }
  // Ett annat bolags spel rör inte kvittot.
  const farskt = await provaBolag(v);
  await v.admin.query('UPDATE publish.games SET revision = revision + 1 WHERE id = $1', [bOppet]);
  assert.equal(await taBolag(v, farskt), 'ja');
});

test('ett borttaget bolag tar med sig alla sina spel, med en rad i journalen var', async (t) => {
  const v = await varld(t);
  const fore = await bestaende(v);
  const journal = await journalen(v);
  assert.equal(await taBolag(v, await provaBolag(v)), 'ja');
  assert.deepEqual(await lagen(v, A), { [oppet]: 'removed', [pausat]: 'removed', [borttaget]: 'removed' });
  assert.deepEqual([await bolagslage(v, A), await bolagslage(v, B)], ['removed', 'active']);
  assert.deepEqual(await lagen(v, B), { [bOppet]: 'live' }, 'ett annat bolags spel är orört');
  assert.deepEqual(await bestaende(v), fore);
  assert.deepEqual((await journalen(v)).slice(0, journal.length), journal);
  const rad = (gameId: string, namn: string, adress: string): unknown[] =>
    [ID.konton.scout, 'game.removed', 'game', gameId, 1, 2, { namn, adress, av: AV }, requestId];
  assert.deepEqual(await nyaRader(v, journal.length), [
    rad(oppet, 'Spel A1', 'spel-a1'), rad(pausat, 'Spel A2', 'spel-a2'),
    [ID.konton.scout, 'operator.removed', 'operator', A, 1, 2, { slug: 'bolag-a', namn: 'Bolag A', av: AV }, requestId],
  ]);
  assert.equal(await utfall(() => provaBolag(v)), 'saknas');
  // Ett avstängt bolag går också, även utan spel.
  assert.equal(await taBolag(v, await provaBolag(v, avstangt), avstangt), 'ja');
});

test('ett fel i sista steget lämnar bolaget och spelen orörda', async (t) => {
  const v = await varld(t);
  const kvitto = await provaBolag(v);
  // Bolagets rad går inte att ändra. Satsen lyckas ändå, så det är koden och inte databasen som måste fälla allt.
  await v.admin.query(`CREATE FUNCTION public.prov_stopp() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END'`);
  await v.admin.query('CREATE TRIGGER prov_stopp BEFORE UPDATE ON identity.operators FOR EACH ROW EXECUTE FUNCTION public.prov_stopp()');
  await nekas(v, { 'bolagets rad': ['inaktuell', () => taBolag(v, kvitto)] });
  await v.admin.query('DROP TRIGGER prov_stopp ON identity.operators');
  assert.equal(await taBolag(v, kvitto), 'ja', 'samma kvitto går när felet är borta');
});

test('Scouts eget bolag kan inte tas bort, och dess spel rörs inte', async (t) => {
  const v = await varld(t);
  await v.admin.query(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Scouts bord', 'SEK', $2)`,
    [HUS, OKANT]);
  const svar = await provaBolag(v, HUS);
  assert.deepEqual([svar.tillaten, svar.kraver, svar.paverkar], [false, ['eget-bolag'], ['Scouts bord']]);
  await nekas(v, {
    'med rätt kvitto': ['nekad', () => taBolag(v, svar, HUS)],
    'utan kvitto': ['nekad', () => taBolag(v, { namn: svar.namn, kvitto: '' }, HUS)],
  });
});
