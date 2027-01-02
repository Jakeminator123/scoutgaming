// Vem som får läsa bordets tabeller. PostgreSQL prövar själv varje rätt. Bordets hemligheter når aldrig webben.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Databaspool, Roll } from '@scout/grund-databas';
import { lasSkounderlag } from '../skounderlag.ts';
import { BORD, borjaRunda, lagret, PLAN, rigga, uuid } from './hjalp.ts';

const OPPNA = 'id, operator_id, game_id, table_no, game_version, phase, updated_at';
const HEMLIGA = ['state', 'open_round_id', 'version', 'presentation', 'presentation_ver', 'due_at'];
const TABELLER = [
  'tables', 'rounds', 'shoes', 'table_members', 'table_presence', 'table_receipts', 'table_ticks', 'table_audit', 'player_breaks',
  'wallet_reservations', 'wallet_hands', 'presentation_outbox', 'presentation_delivery', 'presentation_receiver', 'forget_requests',
];
const nekas = (pool: Databaspool, sql: string): Promise<void> => assert.rejects(pool.query(sql), { code: '42501' }, sql);

/** Ett bord med en pågående runda och en öppen sko. */
async function medRunda(t: TestContext): Promise<(roll: Roll) => Databaspool> {
  const { som } = await rigga(t);
  await lagret(som('spelserver')).runLocked(PLAN, 'klocka', (enhet) =>
    borjaRunda(enhet, { rundaId: uuid(10), skoId: uuid(20), vid: Date.now(), namnrymd: 'tick' }),
  );
  return som;
}

test('webben läser bordets öppna kolumner', async (t) => {
  const webb = (await medRunda(t))('webb');
  const { rows } = await webb.query(`SELECT ${OPPNA} FROM play.tables WHERE id = $1`, [BORD]);
  assert.equal(rows[0]?.phase, 'running');
});

test('webben nekas bordets tillstånd, där den oöppnade skon ligger, och de andra kolumnerna', async (t) => {
  const webb = (await medRunda(t))('webb');
  for (const kolumn of HEMLIGA) await nekas(webb, `SELECT ${kolumn} FROM play.tables`);
  await nekas(webb, 'SELECT * FROM play.tables');
  await nekas(webb, 'SELECT t FROM play.tables t');
  await assert.rejects(lagret(webb).read.room(BORD), { code: '42501' });
});

test('webben nekas skor, rundor, kedja, kvitton och allt annat kring bordet', async (t) => {
  const webb = (await medRunda(t))('webb');
  for (const tabell of TABELLER.slice(1)) await nekas(webb, `SELECT 1 FROM play.${tabell}`);
  await assert.rejects(lasSkounderlag(webb, BORD), { code: '42501' });
});

test('webben ändrar inget i bordets tabeller och tar inga av dess lås', async (t) => {
  const webb = (await medRunda(t))('webb');
  await nekas(webb, `UPDATE play.tables SET phase = 'open'`);
  await nekas(webb, 'SELECT id FROM play.tables FOR NO KEY UPDATE');
  for (const tabell of TABELLER) await nekas(webb, `DELETE FROM play.${tabell}`);
  await assert.rejects(lagret(webb).runLocked(PLAN, 'klocka', async () => assert.fail('ska inte nås')), { code: '42501' });
});

test('studion, dealerworkern och läsrollen nekas allt kring bordet', async (t) => {
  const som = await medRunda(t);
  for (const roll of ['studio', 'dealerworker', 'lasning'] as const) {
    for (const tabell of TABELLER) await nekas(som(roll), `SELECT 1 FROM play.${tabell}`);
  }
});

test('spelservern läser allt den behöver, men skapar inget bord och tar inte bort någon rad', async (t) => {
  const spelserver = (await medRunda(t))('spelserver');
  for (const tabell of TABELLER) await spelserver.query(`SELECT * FROM play.${tabell}`);
  // Bara plånbokens två tabeller och glömskans kö tar bort: en förbrukad reservation, en hand som är klar och en glömska som är gjord.
  for (const tabell of TABELLER.filter((namn) => !namn.startsWith('wallet_') && namn !== 'forget_requests')) await nekas(spelserver, `DELETE FROM play.${tabell}`);
  await nekas(spelserver, `INSERT INTO play.tables (operator_id, game_id, table_no, game_version, state) SELECT operator_id, game_id, 9, game_version, state FROM play.tables`);
});
