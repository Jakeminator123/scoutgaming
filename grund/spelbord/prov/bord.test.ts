// Bordets rad: databasen skapar den när spelet får sin första version, och ytorna hittar den med uppslagen.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { lasBord, lasBordForSpel } from '../bord.ts';
import { lagret, rigga, uuid } from './hjalp.ts';

const SPEL = uuid(1);

/** Ett utkast utan version och utan bord, som när en administratör har skapat ett nytt spel. */
async function nyttSpel(t: TestContext): Promise<{ admin: Databaspool; webb: Databaspool; spelserver: Databaspool }> {
  const { admin, som } = await rigga(t);
  await admin.query(
    `INSERT INTO publish.games (id, operator_id, kind, name, currency, create_request_id) VALUES ($1, $2, 'blackjack', 'Nytt spel', 'SEK', $1)`,
    [SPEL, ID.bolag.a],
  );
  return { admin, webb: som('webb'), spelserver: som('spelserver') };
}

/** Som publiceringen: raden med versionen före pekaren. Nyckeln från bordet till versionen skjuts inte upp. */
async function publicera(tx: Tx, version: number): Promise<void> {
  await tx.query(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
       side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by)
     SELECT $1, $2, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
       side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, $4, published_by
     FROM publish.game_versions WHERE game_id = $3 AND version = 1`,
    [SPEL, version, ID.spel.oppet, uuid(100 + version)],
  );
  await tx.query('UPDATE publish.games SET current_version = $2 WHERE id = $1', [SPEL, version]);
}

const borden = async (admin: Databaspool) =>
  (await admin.query('SELECT id, operator_id, table_no, game_version, phase, version, state::text, open_round_id FROM play.tables WHERE game_id = $1', [SPEL]))
    .rows;

test('den första versionen ger bord 1, tomt och med spelets bolag, och bordet går att spela på', async (t) => {
  const { admin, webb, spelserver } = await nyttSpel(t);
  assert.equal(await lasBordForSpel(webb, SPEL), null);
  await transaktion(webb, (tx) => publicera(tx, 1));
  const [bord, ...fler] = await borden(admin);
  assert.deepEqual(fler, []);
  const { id, ...rad } = bord as { id: string };
  assert.deepEqual(rad, {
    operator_id: ID.bolag.a, table_no: 1, game_version: 1, phase: 'open', version: 0, state: 'null', open_round_id: null,
  });
  assert.deepEqual(await lasBordForSpel(webb, SPEL), { bordId: id });
  const oppnat = await lagret(spelserver).runLocked({ rooms: [id], players: [] }, 'klocka', (enhet) => enhet.rooms.read(id));
  assert.deepEqual(oppnat, { tillstand: null, fas: 'open', oppenRundaId: null, version: 0, spelversion: 1, presentationVer: 0 });
});

test('version 2 och en upprepning ger inget nytt bord och rör inte det som finns', async (t) => {
  const { admin, webb } = await nyttSpel(t);
  await transaktion(webb, (tx) => publicera(tx, 1));
  const fore = await borden(admin);
  await transaktion(webb, (tx) => publicera(tx, 2));
  await webb.query('UPDATE publish.games SET current_version = current_version WHERE id = $1', [SPEL]);
  // Databasfil 030 nekar en pekare som töms. Bordet håller också utan den spärren, som här tas bort i provets egen databas.
  await assert.rejects(admin.query('UPDATE publish.games SET current_version = NULL WHERE id = $1', [SPEL]), { constraint: 'game_version_forward' });
  await admin.query('ALTER TABLE publish.games DISABLE TRIGGER game_version_forward');
  await admin.query('UPDATE publish.games SET current_version = NULL WHERE id = $1', [SPEL]);
  await admin.query('UPDATE publish.games SET current_version = 2 WHERE id = $1', [SPEL]);
  assert.deepEqual(await borden(admin), fore);
  assert.equal(fore.length, 1);
});

test('en publicering som avbryts lämnar inget bord', async (t) => {
  const { admin, webb } = await nyttSpel(t);
  const avbrott = new Error('något senare i publiceringen föll');
  await assert.rejects(
    transaktion(webb, async (tx) => {
      await publicera(tx, 1);
      assert.equal((await lasBordForSpel(tx, SPEL)) === null, false);
      throw avbrott;
    }),
    (fel) => fel === avbrott,
  );
  assert.deepEqual(await borden(admin), []);
  await transaktion(webb, (tx) => publicera(tx, 1));
  assert.equal((await borden(admin)).length, 1);
});

test('ingen roll skapar ett bord själv, och ingen får köra funktionen', async (t) => {
  const { admin, som } = await rigga(t);
  for (const roll of ['webb', 'spelserver', 'studio', 'dealerworker', 'lasning'] as const) {
    const pool = som(roll);
    await assert.rejects(pool.query('SELECT play.create_first_table()'), { code: '42501' }, roll);
    await assert.rejects(
      pool.query(
        `INSERT INTO play.tables (operator_id, game_id, table_no, game_version, state) VALUES ($1, $2, 2, 1, 'null')`,
        [ID.bolag.a, ID.spel.oppet],
      ),
      { code: '42501' },
      roll,
    );
  }
  const { rows } = await admin.query('SELECT count(*) AS antal FROM play.tables');
  assert.deepEqual(rows, [{ antal: 4 }]);
});

test('uppslagen går åt båda hållen för webben, och ett ogiltigt id finns inte', async (t) => {
  const webb = (await rigga(t)).som('webb');
  assert.deepEqual(await lasBord(webb, ID.bord.bOppet), { bordId: ID.bord.bOppet, spelId: ID.spel.bOppet, bolagId: ID.bolag.b });
  assert.deepEqual(await lasBordForSpel(webb, ID.spel.oppet), { bordId: ID.bord.oppet });
  assert.deepEqual(await lasBordForSpel(webb, ID.spel.oppet, 1), { bordId: ID.bord.oppet });
  assert.equal(await lasBordForSpel(webb, ID.spel.oppet, 2), null);
  for (const id of [uuid(99), 'bord-1', '', ID.bord.oppet.toUpperCase().replace('4000', '4ABC')]) {
    assert.equal(await lasBord(webb, id), null, id);
    assert.equal(await lasBordForSpel(webb, id), null, id);
  }
  // I en transaktion hade ett ogiltigt id annars fällt allt.
  assert.deepEqual(await transaktion(webb, async (tx) => [await lasBord(tx, 'bord-1'), (await lasBord(tx, ID.bord.oppet))?.spelId]), [null, ID.spel.oppet]);
});
