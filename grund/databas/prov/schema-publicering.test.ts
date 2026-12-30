import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { transaktion } from '../transaktion.ts';
import type { Databaspool, Fragare, Rad } from '../typer.ts';

const { a, b, scout } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const { scen1, scen2 } = ID.scener;
const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

async function medFixtur(t: TestContext): Promise<Databaspool> {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  return pool;
}
async function laggIn(fragare: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await fragare.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

/** En ny version av A:s öppna spel. Provet ändrar det som ska vara fel. */
const publicera = (fragare: Fragare, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'publish.game_versions', {
    game_id: oppet,
    version: 3,
    operator_id: a,
    scene_id: scen1,
    scene_version: 1,
    language: 'sv',
    limit_preset: 'casual',
    min_minor: 100,
    max_minor: 50_000,
    side_max_minor: 5_000,
    refill_minor: 50_000,
    chips_minor: [100, 500],
    bet_ms: 20_000,
    action_ms: 15_000,
    lead_ms: 0,
    card_ms: 1_500,
    request_id: nyttId(921),
    published_by: ID.konton.aAdmin,
    ...andrat,
  });
const skapa = (fragare: Fragare, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'publish.games', { operator_id: a, kind: 'blackjack', name: 'Nytt spel', currency: 'SEK', create_request_id: nyttId(922), ...andrat });
const andraSpel = (fragare: Fragare, id: string, sats: string): Promise<unknown> =>
  fragare.query(`UPDATE publish.games SET ${sats} WHERE id = $1`, [id]);

test('en spelversion ändras aldrig, och samma version skrivs en gång', async (t) => {
  const pool = await medFixtur(t);
  const fore = (await pool.query('SELECT * FROM publish.game_versions ORDER BY game_id, version')).rows;
  assert.ok(fore.length >= 5);
  for (const sats of ['max_minor = 1000000', 'scene_version = 2', "language = 'en'", 'lead_ms = 0']) {
    await assert.rejects(pool.query(`UPDATE publish.game_versions SET ${sats}`), nekas('append_only'), sats);
  }
  await assert.rejects(pool.query('DELETE FROM publish.game_versions'), nekas('append_only'));
  await assert.rejects(publicera(pool, { version: 2 }), nekas('game_versions_pkey', '23505'));
  assert.deepEqual((await pool.query('SELECT * FROM publish.game_versions ORDER BY game_id, version')).rows, fore);
});

test('en scen som bolaget inte har fått går inte att publicera', async (t) => {
  const pool = await medFixtur(t);
  await assert.rejects(publicera(pool, { scene_id: scen2 }), nekas('game_versions_operator_scene', '23503'));
  await assert.rejects(publicera(pool, { game_id: bOppet, operator_id: b }), nekas('game_versions_operator_scene', '23503'));
  await assert.rejects(publicera(pool, { scene_version: 9 }), nekas('game_versions_scene_version', '23503'));
  await laggIn(pool, 'publish.operator_scenes', { operator_id: a, scene_id: scen2, granted_by: ID.konton.scout });
  await publicera(pool, { scene_id: scen2 });
});

test('två klick på Skapa ger ett spel, och två klick på Publicera ger en version', async (t) => {
  const pool = await medFixtur(t);
  await skapa(pool);
  await assert.rejects(skapa(pool, { name: 'Nytt spel igen' }), nekas('games_create_request', '23505'));
  await skapa(pool, { create_request_id: nyttId(923) });
  await publicera(pool);
  await assert.rejects(publicera(pool, { version: 4 }), nekas('game_versions_request', '23505'));
});

test('ett gammalt namn är reserverat, och ett spel har ett namn i taget', async (t) => {
  const pool = await medFixtur(t);
  const adress = (address: string, game_id: string, state: string, operator_id = a): Promise<void> =>
    laggIn(pool, 'publish.game_addresses', { operator_id, address, game_id, state });
  const satt = (address: string, state: string): Promise<unknown> =>
    pool.query('UPDATE publish.game_addresses SET state = $3 WHERE operator_id = $1 AND address = $2', [a, address, state]);

  await assert.rejects(adress('spel-a1-ny', oppet, 'current'), nekas('game_addresses_one_current', '23505'));
  await satt('spel-a1', 'previous');
  await adress('spel-a1-ny', oppet, 'current');
  await assert.rejects(adress('spel-a1', pausat, 'previous'), nekas('game_addresses_pkey', '23505'), 'Det gamla namnet är upptaget.');
  await assert.rejects(adress('spel-a3', oppet, 'previous'), nekas('game_addresses_pkey', '23505'), 'Också ett borttaget spels namn.');
  // Samma spel får ta tillbaka sitt namn, och ett annat bolag får använda samma namn.
  await satt('spel-a1-ny', 'previous');
  await satt('spel-a1', 'current');
  await adress('spel-a1', bOppet, 'previous', b);
  for (const namn of ['x', 'Spel', 'spel--x', '-spel', 'x'.repeat(49)]) {
    await assert.rejects(adress(namn, oppet, 'previous'), nekas('game_addresses_address_check'), namn);
  }
});

test('ett bolag når aldrig ett annat bolags spel', async (t) => {
  const pool = await medFixtur(t);
  const fel = nekas('game_versions_game', '23503');
  await assert.rejects(publicera(pool, { game_id: bOppet }), fel);
  await assert.rejects(publicera(pool, { operator_id: scout }), fel);
  await assert.rejects(
    laggIn(pool, 'publish.game_addresses', { operator_id: b, address: 'lanat', game_id: oppet, state: 'previous' }),
    nekas('game_addresses_game', '23503'),
  );
  for (const sats of [`operator_id = '${b}'`, "kind = 'roulette'", `create_request_id = '${nyttId(924)}'`]) {
    await assert.rejects(andraSpel(pool, oppet, sats), nekas('game_identity_fixed'), sats);
  }
});

test('spelets valuta är fast, och ett borttaget spel kommer inte tillbaka', async (t) => {
  const pool = await medFixtur(t);
  await assert.rejects(andraSpel(pool, oppet, "currency = 'EUR'"), nekas('game_currency_fixed'));
  for (const sats of ["status = 'live', removed_at = NULL", "status = 'draft', removed_at = NULL"]) {
    await assert.rejects(andraSpel(pool, borttaget, sats), nekas('game_removed_is_final'), sats);
  }
  await assert.rejects(andraSpel(pool, oppet, "status = 'removed'"), nekas('games_removed_at_when_removed'));
  await andraSpel(pool, oppet, "status = 'removed', removed_at = now()");
});

test('ett pausat spel säger vem som pausade, och ett öppet spel har en version som finns', async (t) => {
  const pool = await medFixtur(t);
  await assert.rejects(andraSpel(pool, oppet, "status = 'paused'"), nekas('games_paused_by_when_paused'));
  await assert.rejects(andraSpel(pool, pausat, "status = 'live'"), nekas('games_paused_by_when_paused'));
  for (const vem of ['scout', 'operator', 'erasure']) await andraSpel(pool, oppet, `status = 'paused', paused_by = '${vem}'`);
  await assert.rejects(andraSpel(pool, oppet, "paused_by = 'spelare'"), nekas('games_paused_by_check'));

  await assert.rejects(skapa(pool, { status: 'live' }), nekas('games_playable_has_version'));
  await assert.rejects(andraSpel(pool, oppet, 'current_version = 9'), nekas('games_current_version', '23503'));
  // Spelet och dess första version skrivs i samma transaktion, i valfri ordning.
  await transaktion(pool, async (tx) => {
    await andraSpel(tx, oppet, 'current_version = 3, revision = revision + 1');
    await publicera(tx);
  });
});

test('gränser, marker och tider i en spelversion är rimliga', async (t) => {
  const pool = await medFixtur(t);
  const fel: [Rad, string][] = [
    [{ max_minor: 99 }, 'game_versions_limits'],
    [{ min_minor: 0 }, 'game_versions_min_minor_check'],
    [{ side_max_minor: -1 }, 'game_versions_side_max_minor_check'],
    [{ chips_minor: [] }, 'game_versions_chips_minor_check'],
    [{ chips_minor: [100, 0] }, 'game_versions_chips_minor_check'],
    [{ chips_minor: [100, null] }, 'game_versions_chips_minor_check'],
    [{ card_ms: 0 }, 'game_versions_card_ms_check'],
    [{ bet_ms: 0 }, 'game_versions_bet_ms_check'],
    [{ language: 'de' }, 'game_versions_language_check'],
  ];
  for (const [andrat, regel] of fel) await assert.rejects(publicera(pool, andrat), nekas(regel), JSON.stringify(andrat));
  await publicera(pool);
});

test('varje belopp i en spelversion är hela kronor, och ingen marker är mindre än minsta insatsen', async (t) => {
  const pool = await medFixtur(t);
  const fel: [Rad, string][] = [
    [{ min_minor: 50 }, 'game_versions_whole'],
    [{ max_minor: 50_050 }, 'game_versions_whole'],
    [{ side_max_minor: 5_001 }, 'game_versions_whole'],
    [{ refill_minor: 50_010 }, 'game_versions_whole'],
    [{ chips_minor: [150] }, 'game_versions_whole'],
    [{ chips_minor: [100, 500, 1_050] }, 'game_versions_whole'],
    [{ chips_minor: [100, 1_050, 500] }, 'game_versions_whole'],
    [{ min_minor: 200 }, 'game_versions_smallest_chip'],
    [{ min_minor: 500, chips_minor: [500, 1_000, 100] }, 'game_versions_smallest_chip'],
  ];
  for (const [andrat, regel] of fel) await assert.rejects(publicera(pool, andrat), nekas(regel), JSON.stringify(andrat));
  await publicera(pool, { min_minor: 500, side_max_minor: 0, refill_minor: 0, chips_minor: [500, 10_000] });
});

test('spelets version går bara framåt, för varje roll och också för ett borttaget spel', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  const fel = nekas('game_version_forward');
  const pekaren = async (id: string): Promise<unknown> =>
    (await pool.query('SELECT current_version FROM publish.games WHERE id = $1', [id])).rows[0]?.current_version;
  for (const [vem, fragare] of [['ägaren', som('migrator')], ['webb', som('webb')], ['studio', som('studio')]] as const) {
    await assert.rejects(andraSpel(fragare, oppet, 'current_version = 1'), fel, `${vem} bakåt`);
    // Ett borttaget spel får sakna version, så där stoppar bara den här spärren.
    await assert.rejects(andraSpel(fragare, borttaget, 'current_version = NULL'), fel, `${vem} tömmer`);
    await andraSpel(fragare, oppet, 'current_version = 2');
  }
  assert.equal(await pekaren(oppet), 2);
  assert.equal(await pekaren(borttaget), 1);
  await publicera(pool);
  await andraSpel(som('webb'), oppet, 'current_version = 3');
  // Den första versionen sätts på ett utkast som inte har någon.
  await skapa(pool, { id: nyttId(925) });
  await andraSpel(pool, nyttId(925), "name = 'Annat namn'");
  await publicera(pool, { game_id: nyttId(925), version: 1, request_id: nyttId(926) });
  await andraSpel(pool, nyttId(925), 'current_version = 1');
});

test('bolagets val av bakgrund och bord finns på riktigt, får vara tomt och är fast', async (t) => {
  const pool = await medFixtur(t);
  const [scen] = (await pool.query<{ bakgrund: string; bord: string }>(
    'SELECT background_id AS bakgrund, table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 AND version = 2', [scen1])).rows;
  assert.ok(scen);
  await assert.rejects(publicera(pool, { background_id: nyttId(927) }), nekas('game_versions_background_id_fkey', '23503'));
  await assert.rejects(publicera(pool, { table_design_id: nyttId(927) }), nekas('game_versions_table_design_id_fkey', '23503'));
  // En bakgrund är inget bord.
  await assert.rejects(publicera(pool, { table_design_id: scen.bakgrund }), nekas('game_versions_table_design_id_fkey', '23503'));

  await publicera(pool);
  await publicera(pool, { version: 4, request_id: nyttId(928), background_id: scen.bakgrund, table_design_id: scen.bord });
  const valen = async (): Promise<unknown> => (await pool.query(
    'SELECT version, background_id, table_design_id FROM publish.game_versions WHERE game_id = $1 AND version > 2 ORDER BY version', [oppet])).rows;
  const facit = [
    { version: 3, background_id: null, table_design_id: null },
    { version: 4, background_id: scen.bakgrund, table_design_id: scen.bord },
  ];
  assert.deepEqual(await valen(), facit);
  for (const sats of ['background_id = NULL', 'table_design_id = NULL', `background_id = '${scen.bakgrund}'`]) {
    await assert.rejects(pool.query(`UPDATE publish.game_versions SET ${sats} WHERE game_id = $1 AND version > 2`, [oppet]), nekas('append_only'), sats);
  }
  assert.deepEqual(await valen(), facit);
});

test('bolagets sparade bord: webb och studio skriver det, spelserver och lasning läser det, och det är fast', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  const [scen] = (await pool.query<{ bakgrund: string; bord: string }>(
    'SELECT background_id AS bakgrund, table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 AND version = 2', [scen1])).rows;
  assert.ok(scen);
  const okant = nekas('game_versions_own_table_design_id_fkey', '23503');
  await assert.rejects(publicera(som('webb'), { own_table_design_id: nyttId(927) }), okant);
  await assert.rejects(publicera(som('webb'), { own_table_design_id: scen.bakgrund }), okant, 'en bakgrund är inget bord');
  await assert.rejects(publicera(som('webb'), { own_table_design_id: scen.bord, table_design_id: scen.bord }), nekas('game_versions_own_table'));

  await publicera(som('webb'), { own_table_design_id: scen.bord });
  await publicera(som('studio'), { version: 4, request_id: nyttId(928), own_table_design_id: scen.bord });
  await publicera(som('webb'), { version: 5, request_id: nyttId(929), table_design_id: scen.bord });
  const facit = [
    { version: 3, bord: null, eget: scen.bord }, { version: 4, bord: null, eget: scen.bord }, { version: 5, bord: scen.bord, eget: null },
  ];
  for (const roll of ['webb', 'studio', 'spelserver', 'lasning'] as const) {
    const { rows } = await som(roll).query(
      `SELECT version, table_design_id AS bord, own_table_design_id AS eget FROM publish.game_versions
       WHERE game_id = $1 AND version > 2 ORDER BY version`, [oppet]);
    assert.deepEqual(rows, facit, roll);
  }
  for (const roll of ['webb', 'studio', 'spelserver', 'lasning', 'dealerworker'] as const) {
    await assert.rejects(som(roll).query('UPDATE publish.game_versions SET own_table_design_id = NULL WHERE game_id = $1', [oppet]), { code: '42501' }, roll);
  }
  await assert.rejects(pool.query('UPDATE publish.game_versions SET own_table_design_id = NULL WHERE game_id = $1', [oppet]), nekas('append_only'));
});
