// publish.older_versions_in_use i schema/064-klippval.sql: vilka äldre spelversioner ett bord eller en oavgjord runda använder.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, laggInRunda } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { kopiera } from './hjalp-film.ts';

const { oppet, pausat, borttaget, bOppet } = ID.spel;
const ALLA = [oppet, pausat, borttaget, bOppet];
const FRAGA = 'SELECT * FROM publish.older_versions_in_use($1::uuid[])';

/** Svaret som spel:version, sorterat. */
const ibruk = async (fragare: Fragare, spel: readonly string[] = ALLA): Promise<string[]> =>
  (await fragare.query<{ game_id: string; game_version: number }>(FRAGA, [spel])).rows
    .map(({ game_id, game_version }) => `${game_id}:${game_version}`).sort();

async function medSpel(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  return {
    pool,
    som,
    /** En ny version av spelet, som blir den aktuella. Bordet står kvar i sin. */
    async publicera(spel: string, version: number): Promise<void> {
      await kopiera(pool, 'publish.game_versions', `r.game_id = '${spel}' AND r.version = 1`, { version, request_id: randomUUID() });
      await pool.query('UPDATE publish.games SET current_version = $2 WHERE id = $1', [spel, version]);
    },
    bytBord: (bord: string, version: number) => pool.query('UPDATE play.tables SET game_version = $2 WHERE id = $1', [bord, version]),
    /** En runda i bordets version. */
    async runda(bord: string, avgjord = false): Promise<string> {
      const id = randomUUID();
      await laggInRunda(pool, { bord, id, avgjord });
      return id;
    },
    avgor: (runda: string) => pool.query('UPDATE play.rounds SET settled_at = now() WHERE id = $1', [runda]),
  };
}

test('ett bord i en äldre version är med, men inte i den aktuella och inte hos ett borttaget spel', async (t) => {
  const { pool, publicera, bytBord } = await medSpel(t);
  assert.deepEqual(await ibruk(pool), [], 'Alla bord har den aktuella versionen.');
  for (const spel of [pausat, borttaget, bOppet]) await publicera(spel, 2);
  assert.deepEqual(await ibruk(pool), [`${pausat}:1`, `${bOppet}:1`]);
  await bytBord(ID.bord.pausat, 2);
  assert.deepEqual(await ibruk(pool), [`${bOppet}:1`]);
});

test('en oavgjord runda i en äldre version är med också när bordet har gått vidare', async (t) => {
  const { pool, publicera, bytBord, runda, avgor } = await medSpel(t);
  await bytBord(ID.bord.oppet, 1);
  await runda(ID.bord.oppet, true);
  await bytBord(ID.bord.oppet, 2);
  const oavgjord = await runda(ID.bord.oppet);
  assert.deepEqual(await ibruk(pool), [], 'Version 1 har bara en avgjord runda, och version 2 är aktuell.');
  await publicera(oppet, 3);
  assert.deepEqual(await ibruk(pool), [`${oppet}:2`], 'Bordet och rundan ger en rad tillsammans.');
  await bytBord(ID.bord.oppet, 3);
  assert.deepEqual(await ibruk(pool), [`${oppet}:2`], 'Bara rundan är kvar i version 2.');
  await avgor(oavgjord);
  assert.deepEqual(await ibruk(pool), []);
});

test('hos ett borttaget spel är varje oavgjord runda med, också i den aktuella versionen', async (t) => {
  const { pool, runda, avgor } = await medSpel(t);
  await runda(ID.bord.borttaget, true);
  assert.deepEqual(await ibruk(pool), []);
  const oavgjord = await runda(ID.bord.borttaget);
  assert.deepEqual(await ibruk(pool), [`${borttaget}:1`]);
  await avgor(oavgjord);
  assert.deepEqual(await ibruk(pool), []);
});

test('svaret är bara spel och version, och bara för spelen i frågan', async (t) => {
  const { som, publicera } = await medSpel(t);
  for (const spel of [pausat, bOppet]) await publicera(spel, 2);
  const studio = som('studio');
  const { rows } = await studio.query<Rad>(FRAGA, [[bOppet]]);
  assert.deepEqual(rows, [{ game_id: bOppet, game_version: 1 }], 'Inget om bolaget, bordet, spelare eller pengar.');
  assert.deepEqual(await ibruk(studio, [pausat, pausat]), [`${pausat}:1`]);
  for (const ingen of [[], [randomUUID()], [oppet]]) assert.deepEqual(await ibruk(studio, ingen), []);
});

test('bara studion kör funktionen, och studion når fortfarande inte play', async (t) => {
  const { som } = await medSpel(t);
  const nekad = { code: '42501' };
  for (const roll of ['webb', 'spelserver', 'dealerworker', 'lasning'] as const) {
    await assert.rejects(som(roll).query(FRAGA, [ALLA]), nekad, roll);
  }
  assert.deepEqual(await ibruk(som('studio')), []);
  for (const tabell of ['play.tables', 'play.rounds']) {
    await assert.rejects(som('studio').query(`SELECT game_id, game_version FROM ${tabell}`), nekad, tabell);
  }
});
