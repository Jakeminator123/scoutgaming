// Scouts lista över alla bolag och spel, och bolagets egen lista.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { lasBolagetsSpel, lasChefensSpel } from '../lagring/chef.ts';
import { lasBolagslista, lasBolagslobby } from '../lagring/lobby.ts';
import type { Spel } from '../typer.ts';
import { avtryck, egenScen, laser, provaRader, skriver, sparatBord, utfall, varld, type Varld } from './hjalp.ts';
import { RADER } from './rader/lasningarna.ts';

const { scout: SCOUT, a: A, b: B, avstangt: C } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;

// Proven som ändrar något får en egen värld. Den här delas av dem som bara läser.
const v = await varld({ after } as unknown as TestContext);

const SPEL_A1: Spel = {
  id: oppet, operatorId: A, spel: 'blackjack', namn: 'Spel A1', adress: 'spel-a1', valuta: 'SEK', lage: 'live', pausadAv: null, version: 2, revision: 1,
};
const SPEL_A2: Spel = { ...SPEL_A1, id: pausat, namn: 'Spel A2', adress: 'spel-a2', lage: 'paused', pausadAv: 'operator', version: 1 };
const SPEL_B1: Spel = { ...SPEL_A1, id: bOppet, operatorId: B, namn: 'Spel B1', adress: 'spel-b1', valuta: 'EUR', version: 1 };

const chefens = async (varlden: Varld) => {
  const chef = await varlden.aktor('scout');
  return laser(varlden, (tx) => lasChefensSpel(tx, chef));
};
const nyttSpel = async (varlden: Varld, bolag: string, namn: string): Promise<string> => (await varlden.admin.query<{ id: string }>(
  `WITH nytt AS (INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id)
     VALUES ($1::uuid, 'blackjack', $2::text, 'SEK', gen_random_uuid()) RETURNING id, operator_id),
   adress AS (INSERT INTO publish.game_addresses (operator_id, address, game_id, state) SELECT operator_id, lower($2::text), id, 'current' FROM nytt)
   SELECT id FROM nytt`, [bolag, namn])).rows[0]!.id;

test('behörighetsraderna för chefens och bolagets lista', async () => {
  const fore = await avtryck(v);
  await provaRader(v, RADER);
  assert.deepEqual(await avtryck(v), fore);
});

test('chefens lista: varje bolag som inte är borttaget, också avstängda och utan spel, och inga borttagna spel', async () => {
  const lista = await chefens(v);
  assert.deepEqual(lista.map(({ bolag }) => [bolag.id, bolag.slug]), [[SCOUT, 'scout'], [A, 'bolag-a'], [B, 'bolag-b'], [C, 'bolag-c']]);
  assert.deepEqual(lista[1], {
    bolag: { id: A, slug: 'bolag-a', namn: 'Bolag A' }, spel: [{ ...SPEL_A1, spelbart: true }, { ...SPEL_A2, spelbart: false }],
  });
  assert.deepEqual(lista.map(({ spel }) => spel.map(({ id }) => id)), [[], [oppet, pausat], [bOppet], []]);
  assert.ok(!JSON.stringify(lista).includes(borttaget));
  // Samma svar i den andra vyn, som rollen studio.
  const utvecklare = await v.aktor('scout', 'utvecklare');
  assert.deepEqual(await transaktion(v.som('studio'), (tx) => lasChefensSpel(tx, utvecklare), { lage: 'las' }), lista);
});

test('spelbart är samma svar som lobbyn för varje spel, vad som än stängs', async (t) => {
  const egen = await varld(t);
  const { admin, webb } = egen;
  const utkast = await nyttSpel(egen, A, 'Utkast');
  const jamfor = async (vad: string, vantade: readonly string[]) => {
    const iLobbyn: string[] = [];
    for (const { slug } of await lasBolagslista(webb)) iLobbyn.push(...(await lasBolagslobby(webb, slug)).spel.map(({ id }) => id));
    const lista = (await chefens(egen)).flatMap(({ spel }) => spel);
    assert.deepEqual(lista.filter(({ spelbart }) => spelbart).map(({ id }) => id), iLobbyn, vad);
    assert.deepEqual(iLobbyn, vantade, vad);
    return lista;
  };
  const alla = await jamfor('fixturen', [oppet, bOppet]);
  assert.deepEqual(alla.map(({ id }) => id), [oppet, pausat, utkast, bOppet]);
  await admin.query("UPDATE publish.games SET status = 'live', paused_by = NULL WHERE id = $1", [pausat]);
  await jamfor('båda öppna', [oppet, pausat, bOppet]);
  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'scout' WHERE id = $1", [oppet]);
  await jamfor('ett pausat', [pausat, bOppet]);
  await admin.query("UPDATE publish.games SET status = 'removed', paused_by = NULL, removed_at = now() WHERE id = $1", [oppet]);
  assert.ok(!(await jamfor('ett borttaget', [pausat, bOppet])).some(({ id }) => id === oppet));

  // Ett öppet spel i ett avstängt bolag syns men är inte spelbart. Ett borttaget bolag syns inte alls.
  await admin.query("UPDATE identity.operators SET status = 'suspended' WHERE id = $1", [B]);
  const avstangt = await jamfor('avstängt bolag', [pausat]);
  assert.deepEqual(avstangt.find(({ id }) => id === bOppet), { ...SPEL_B1, spelbart: false });
  await admin.query("UPDATE identity.operators SET status = 'removed' WHERE id = $1", [B]);
  await jamfor('borttaget bolag', [pausat]);
  assert.deepEqual((await chefens(egen)).map(({ bolag }) => bolag.id), [SCOUT, A, C]);
});

test('chefens och bolagets lista står i namnordning, oberoende av stora och små bokstäver', async (t) => {
  const egen = await varld(t);
  const utkast = await nyttSpel(egen, A, 'Utkast');
  const nyaNamn = async (tabell: 'publish.games' | 'identity.operators', namn: Readonly<Record<string, string>>) => {
    for (const [id, nytt] of Object.entries(namn)) await egen.admin.query(`UPDATE ${tabell} SET name = $2 WHERE id = $1`, [id, nytt]);
  };
  // Det öppna spelet har lägre id än det pausade och får stor bokstav. Då ger varken id eller en rå jämförelse samma ordning.
  await nyaNamn('publish.games', { [oppet]: 'Spel Z', [utkast]: 'spel y', [pausat]: 'spel x' });
  await nyaNamn('identity.operators', { [A]: 'Bolag Z', [B]: 'bolag y', [C]: 'bolag x' });
  const iOrdning = [pausat, utkast, oppet];
  assert.deepEqual((await chefens(egen)).map(({ bolag, spel }) => [bolag.id, spel.map(({ id }) => id)]), [
    [SCOUT, []], [C, []], [B, [bOppet]], [A, iOrdning],
  ]);
  const admin = await egen.aktor('aAdmin');
  assert.deepEqual((await laser(egen, (tx) => lasBolagetsSpel(tx, admin, A))).map(({ id }) => id), iOrdning);
});

test('chefens och bolagets lista står i svensk namnordning, med tal som tal', async (t) => {
  const egen = await varld(t);
  // I teckenkodernas ordning står ä före å och 10 före 2. Spelen läggs in i en annan ordning än den väntade.
  for (const [nr, namn] of ['Öl', 'Bord 10', 'Äpple', 'Zebra', 'Bord 2', 'Åker'].entries()) {
    await egen.admin.query('UPDATE publish.games SET name = $2 WHERE id = $1', [await nyttSpel(egen, A, `ordning-${nr}`), namn]);
  }
  const iOrdning = ['Bord 2', 'Bord 10', 'Spel A1', 'Spel A2', 'Zebra', 'Åker', 'Äpple', 'Öl'];
  const namnen = (rader: readonly { namn: string }[] = []) => rader.map(({ namn }) => namn);
  assert.deepEqual(namnen((await chefens(egen)).find(({ bolag }) => bolag.id === A)?.spel), iOrdning);
  const admin = await egen.aktor('aAdmin');
  assert.deepEqual(namnen(await laser(egen, (tx) => lasBolagetsSpel(tx, admin, A))), iOrdning);
});

test('chefens lista har ett tak på 2 MB, räknat i byte, och kapas aldrig', async (t) => { // design-preview-catalog.mjs rad 141
  const egen = await varld(t);
  const antal = 4_500;
  await egen.admin.query(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id)
     SELECT $1::uuid, 'blackjack', 'fyll ' || n, 'SEK', gen_random_uuid() FROM generate_series(1, $2::int) n`, [B, antal]);
  const namnge = (tecken: string) => egen.admin.query("UPDATE publish.games SET name = repeat($1::text, 100) WHERE status = 'draft'", [tecken]);
  await namnge('x');
  const lista = await chefens(egen);
  assert.equal(lista.find(({ bolag }) => bolag.id === B)?.spel.length, antal + 1);
  // Lika många tecken, men tre byte var. Räknat i tecken hade listan fortfarande rymts.
  assert.ok(JSON.stringify(lista).length < 2 * 1024 * 1024);
  await namnge('ࠀ');
  assert.equal(await utfall(() => chefens(egen)), 'lagring');
});

test('fler än 1000 bolag är ett fel, aldrig en kortare lista', async (t) => {
  const egen = await varld(t);
  const fler = (namn: string, antal: number) => egen.admin.query(
    "INSERT INTO identity.operators (slug, name, default_currency) SELECT $1::text || '-' || n, $1::text || ' ' || n, 'SEK' FROM generate_series(1, $2::int) n",
    [namn, antal]);
  await fler('extra', 996);
  assert.equal((await chefens(egen)).length, 1_000);
  await fler('till', 1);
  assert.equal(await utfall(() => chefens(egen)), 'lagring');
});

test('bolagets lista: utkast och pausade med, borttagna inte, och det som är publicerat med bolagets val', async (t) => {
  const egen = await varld(t);
  const { admin } = egen;
  const utkast = await nyttSpel(egen, A, 'Utkast');
  const { backgroundId, tableDesignId } = await egenScen(egen, { bolag: [A] });
  await admin.query(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
       side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by, published_at,
       background_id, table_design_id)
     SELECT game_id, 2, operator_id, scene_id, 2, 'en', limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor,
       bet_ms, action_ms, lead_ms, card_ms, gen_random_uuid(), published_by, '2026-11-02T03:04:05Z', $2, $3
     FROM publish.game_versions WHERE game_id = $1 AND version = 1`,
    [pausat, backgroundId, tableDesignId],
  );
  await admin.query('UPDATE publish.games SET current_version = 2 WHERE id = $1', [pausat]);
  const { rows } = await admin.query<{ vid: Date }>('SELECT published_at AS vid FROM publish.game_versions WHERE game_id = $1 AND version = 2', [oppet]);

  const casual = {
    forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000,
    markerMinor: [100, 500, 1_000, 2_500, 5_000, 10_000],
  };
  const prive = {
    forval: 'prive', minMinor: 500, maxMinor: 200_000, sidoMaxMinor: 20_000, pafyllningMinor: 100_000,
    markerMinor: [500, 1_000, 2_500, 5_000, 10_000, 50_000],
  };
  const scen = { sceneId: ID.scener.scen1, sceneVersion: 2 };
  const vantat = [
    { ...SPEL_A1, publicerat: { ...scen, backgroundId: null, tableDesignId: null, ownTableDesignId: null, sprak: 'sv', granser: prive, vid: rows[0]!.vid } },
    {
      ...SPEL_A2, version: 2,
      publicerat: { ...scen, backgroundId, tableDesignId, ownTableDesignId: null, sprak: 'en', granser: casual, vid: new Date('2026-11-02T03:04:05Z') },
    },
    { ...SPEL_A1, id: utkast, namn: 'Utkast', adress: 'utkast', lage: 'draft', version: null, publicerat: null },
  ];
  for (const vem of ['aAdmin', 'aLasare', 'scout'] as const) {
    const aktor = await egen.aktor(vem);
    assert.deepEqual(await laser(egen, (tx) => lasBolagetsSpel(tx, aktor, A)), vantat, vem);
  }
  // Samma svar under låset i en skrivande transaktion, och med id:t i versaler.
  const admin1 = await egen.aktor('aAdmin');
  assert.deepEqual(await skriver(egen, (tx) => lasBolagetsSpel(tx, admin1, A.toUpperCase())), vantat);

  // När scenens bord används i stället står bolagets eget för sig.
  await sparatBord(egen, pausat, tableDesignId);
  const { publicerat } = (await laser(egen, (tx) => lasBolagetsSpel(tx, admin1, A))).find(({ id }) => id === pausat)!;
  assert.deepEqual([publicerat?.tableDesignId, publicerat?.ownTableDesignId, publicerat?.backgroundId], [null, tableDesignId, backgroundId]);
});

test('ett annat bolags lista, en okänd och en avstängd ger samma saknas, men Scout läser ett avstängt bolag', async () => {
  const svar = async (vem: 'aAdmin' | 'scout', bolag: string) => {
    const aktor = await v.aktor(vem);
    return utfall(() => laser(v, (tx) => lasBolagetsSpel(tx, aktor, bolag)));
  };
  for (const bolag of [B, C, '00000000-0000-4000-8000-0000000000ff', 'x']) assert.equal(await svar('aAdmin', bolag), 'saknas', bolag);
  assert.equal(await svar('scout', C), 'ja');
  const chef = await v.aktor('scout');
  assert.deepEqual((await laser(v, (tx) => lasBolagetsSpel(tx, chef, B))).map(({ id }) => id), [bOppet]);
});
