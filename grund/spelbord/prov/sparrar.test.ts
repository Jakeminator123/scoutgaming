// Databasens egna spärrar kring bordet. Varje fall prövar satsen som spelserver, sedan som ägaren med skyddet på, och till
// sist med just det skyddet avstängt. Går den igenom då är det skyddet som stoppar, inte något annat.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import type { Bordslager } from '../typer.ts';
import { avgorRunda, BORD, borjaRunda, HASH, lagret, PLAN, rigga, riggaRiktig, SPELARE, uuid } from './hjalp.ts';

const ANNAT = ID.bord.bOppet;
const NU = Date.now();
const RUNDA = { rundaId: uuid(10), skoId: uuid(20), vid: NU, namnrymd: 'tick' as const };
const BEVIS = { ordning: [1, 2, 3] };

type Stall = { admin: Databaspool; spelserver: Databaspool; lager: Bordslager };
/** En avgjord runda med kvitto, klockhändelse, kedja och en öppen sko. */
async function spelad(t: TestContext): Promise<Stall> {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  const lager = lagret(spelserver);
  await lager.runLocked(PLAN, 'klocka', async (enhet) => {
    await borjaRunda(enhet, RUNDA);
    await enhet.ticks.put({
      tickId: 'tick-1', room: BORD, kind: 'window.close', outcome: 'applied', result: {}, blockedOn: null, committedAt: NU,
    });
  });
  await lager.runLocked(PLAN, 'kommando', async (enhet) => {
    await enhet.behorighet({ spelareId: SPELARE, bordId: BORD, commandId: uuid(1), authority: null, lockedPlayers: [SPELARE] });
    await enhet.receipts.put({ roomId: BORD, actorId: SPELARE, commandId: uuid(1) }, { fingerprint: HASH, result: {} });
  });
  await lager.runLocked(PLAN, 'klocka', (enhet) => avgorRunda(enhet, RUNDA, 0));
  return { admin, spelserver, lager };
}

type Sats = {
  sql: string;
  /** Det spelservern får: rätten saknas, eller samma spärr som ägaren. */
  spelserver?: '42501' | '23514';
  sparr: string;
  tabell: string;
};
async function provaSpart({ admin, spelserver }: Stall, { sql, spelserver: kod = '42501', sparr, tabell }: Sats): Promise<void> {
  await assert.rejects(spelserver.query(sql), { code: kod, ...(kod === '23514' ? { constraint: sparr } : {}) }, `spelserver: ${sql}`);
  await assert.rejects(admin.query(sql), { code: '23514', constraint: sparr }, `ägaren: ${sql}`);
  await admin.query(`ALTER TABLE ${tabell} DISABLE TRIGGER ${sparr}`);
  assert.equal((await admin.query(sql)).rowCount, 1, `utan skyddet: ${sql}`);
  await admin.query(`ALTER TABLE ${tabell} ENABLE TRIGGER ${sparr}`);
}

test('ett kvitto ändras inte och tas inte bort', async (t) => {
  const stall = await spelad(t);
  const fast = { sparr: 'append_only', tabell: 'play.table_receipts' };
  await provaSpart(stall, { ...fast, sql: `UPDATE play.table_receipts SET response = '{"ok":false}'` });
  await provaSpart(stall, { ...fast, sql: 'DELETE FROM play.table_receipts' });
});

test('en klockhändelse ändras inte och tas inte bort', async (t) => {
  const stall = await spelad(t);
  const fast = { sparr: 'append_only', tabell: 'play.table_ticks' };
  await provaSpart(stall, { ...fast, sql: `UPDATE play.table_ticks SET outcome = 'rejected'` });
  await provaSpart(stall, { ...fast, sql: 'DELETE FROM play.table_ticks' });
});

test('en rad i kedjan ändras inte och tas inte bort', async (t) => {
  const stall = await spelad(t);
  const fast = { sparr: 'append_only', tabell: 'play.table_audit' };
  await provaSpart(stall, { ...fast, sql: `UPDATE play.table_audit SET payload = '{}'` });
  await provaSpart(stall, { ...fast, sql: 'DELETE FROM play.table_audit' });
});

test('en runda tar bara sin sluttid, och tas inte bort', async (t) => {
  const stall = await spelad(t);
  // En ny runda utan sluttid, så att det är kolumnen som nekas och inte att rundan redan är slut.
  await stall.lager.runLocked(PLAN, 'klocka', (enhet) => enhet.rundor.oppna({ rundaId: uuid(11), bordId: BORD, spelversion: 2, skoId: RUNDA.skoId, vid: NU }));
  const rad = `WHERE id = '${uuid(11)}'`;
  await provaSpart(stall, { sparr: 'round_settled_once', tabell: 'play.rounds', sql: `UPDATE play.rounds SET started_at = now() ${rad}` });
  await provaSpart(stall, { sparr: 'append_only', tabell: 'play.rounds', sql: `DELETE FROM play.rounds ${rad}` });
});

test('en rundas sluttid sätts en gång', async (t) => {
  const stall = await spelad(t);
  await provaSpart(stall, {
    sparr: 'round_settled_once', tabell: 'play.rounds', spelserver: '23514', sql: `UPDATE play.rounds SET settled_at = now() WHERE id = '${RUNDA.rundaId}'`,
  });
});

test('en skos åtagande ändras aldrig, och skon tas inte bort', async (t) => {
  const stall = await spelad(t);
  await provaSpart(stall, { sparr: 'shoe_closed_once', tabell: 'play.shoes', sql: `UPDATE play.shoes SET commitment = '${'b'.repeat(64)}'` });
  await stall.lager.runLocked(PLAN, 'klocka', (enhet) => enhet.audit.openShoe({ shoeId: uuid(21), room: BORD, commitment: HASH, openedAt: NU }));
  await provaSpart(stall, { sparr: 'append_only', tabell: 'play.shoes', sql: `DELETE FROM play.shoes WHERE id = '${uuid(21)}'` });
});

test('en stängd sko får varken ett nytt bevis eller öppnas igen', async (t) => {
  const stall = await spelad(t);
  await stall.lager.runLocked(PLAN, 'klocka', (enhet) => enhet.audit.closeShoe({ shoeId: RUNDA.skoId, room: BORD, proof: BEVIS, closedAt: NU }));
  const skon = { sparr: 'shoe_closed_once', tabell: 'play.shoes', spelserver: '23514' as const };
  await provaSpart(stall, { ...skon, sql: `UPDATE play.shoes SET proof = '{"ordning":[3,2,1]}'` });
  await provaSpart(stall, { ...skon, sql: 'UPDATE play.shoes SET closed_at = NULL, proof = NULL' });
});

// Spelversionen --------------------------------------------------------------------------------------------------

const BYT = `UPDATE play.tables SET game_version = 1 WHERE id = '${BORD}'`;
const VERSION = { sparr: 'table_version_guard', tabell: 'play.tables', spelserver: '23514' as const, sql: BYT };

test('bordet byter inte version medan en runda pågår eller är avgjord, varken genom lagret eller med SQL', async (t) => {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  const lager = lagret(spelserver);
  await lager.runLocked(PLAN, 'klocka', (enhet) => borjaRunda(enhet, RUNDA));
  for (const fas of ['running', 'settled'] as const) {
    const byt = lager.runLocked(PLAN, 'klocka', async (enhet) => {
      const nu = (await enhet.rooms.read(BORD))!;
      await enhet.rooms.write(BORD, { ...nu, fas, spelversion: 1, iSpel: [SPELARE] });
    });
    await assert.rejects(byt, { code: '23514', constraint: 'table_version_guard' }, fas);
    await assert.rejects(spelserver.query(BYT), { code: '23514', constraint: 'table_version_guard' }, fas);
    await admin.query(`UPDATE play.tables SET phase = 'settled' WHERE id = $1`, [BORD]);
  }
  // Utan spärren står nyckeln mot den öppna rundan kvar: den bär också versionen.
  await admin.query('ALTER TABLE play.tables DISABLE TRIGGER table_version_guard');
  await assert.rejects(admin.query(BYT), { code: '23503', constraint: 'tables_open_round' });
  await admin.query('ALTER TABLE play.tables ENABLE TRIGGER table_version_guard');
  await lager.runLocked(PLAN, 'klocka', (enhet) => avgorRunda(enhet, RUNDA, 0));
  assert.equal((await spelserver.query(BYT)).rowCount, 1);
});

test('bordet byter inte version med en reservation kvar', async (t) => {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  const lager = lagret(spelserver);
  await lager.runLocked(PLAN, 'klocka', (enhet) => enhet.wallet.reserve(SPELARE, { reservationId: 'r', roomId: BORD, kind: 'stake', amount: 500 }));
  await provaSpart({ admin, spelserver, lager }, VERSION);
});

test('bordet byter inte version med en insats kvar i en öppen hand', async (t) => {
  const { admin, som } = await rigga(t);
  const spelserver = som('spelserver');
  const lager = lagret(spelserver);
  await lager.runLocked(PLAN, 'klocka', (enhet) => enhet.wallet.syncHands(BORD, [SPELARE]));
  await provaSpart({ admin, spelserver, lager }, VERSION);
});

// Kedjans nummer -------------------------------------------------------------------------------------------------

test('två enheter får aldrig samma nummer i kedjan: låset ordnar dem, och utan det nekar databasen', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const [ena, andra] = [som('spelserver'), som('spelserver')];
  const lagren = [lagret(ena, { globaltLas: false }), lagret(andra, { globaltLas: false })];
  const rad = (room: string) => ({ room, roundId: null, shoeId: null, at: NU, parent: null, type: 'prov', payload: {} });
  // Olika bord och olika anslutningar: bara kedjans lås får dem att vänta på varandra.
  const svar = await Promise.all(
    Array.from({ length: 10 }, (_, i) => {
      const room = [BORD, ANNAT][i % 2]!;
      return lagren[i % 2]!.runLocked({ rooms: [room], players: [] }, 'klocka', async (enhet) => (await enhet.audit.append(rad(room))).seq);
    }),
  );
  assert.deepEqual(svar.toSorted((a, b) => a - b), Array.from({ length: 10 }, (_, i) => i + 1));
  assert.deepEqual(await lagren[0]!.audit.verifyChain().then(({ ok }) => ok), true);

  // Den som skriver utan låset har läst samma huvud som någon annan.
  const dubblett = `INSERT INTO play.table_audit (table_id, seq, at_ms, type, payload, previous_hash, hash)
    SELECT t.id, a.seq, a.at_ms, a.type, a.payload, a.previous_hash, a.hash
    FROM play.table_audit a JOIN play.tables t ON t.id <> a.table_id AND t.id IN ('${BORD}', '${ANNAT}') WHERE a.seq = 10`;
  await assert.rejects(ena.query(dubblett), { code: '23505', constraint: 'table_audit_global_seq' });
  await admin.query('DROP INDEX play.table_audit_global_seq');
  assert.equal((await ena.query(dubblett)).rowCount, 1);
  assert.deepEqual(await lagren[0]!.audit.verifyChain(), { ok: false, seq: 10, reason: 'sequence gap' });
});
