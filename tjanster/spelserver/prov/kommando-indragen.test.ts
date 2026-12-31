// Rätten dras in medan ett kommando väntar på raden. Den första prövningen har då redan sagt ja, så bara omläsningen under
// lås kan neka. Genom hela servern och mot riktig PostgreSQL. Gammalt: postgres-shared-command.mjs 276, status och credential.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { skrivJournal } from '@scout/grund-bolag';
import { type Tx, transaktion } from '@scout/grund-databas';
import { type ScoutAktor, sattSpelarlosenord } from '@scout/grund-konton';
import { sattSpelarstatus } from '@scout/grund-planbok/konto';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { kommandoId, START } from './hjalp.ts';
import { nyBas, type Provbas, startaSpelserver } from './starta.ts';

const BORDET = ID.bord.oppet;

/** Det som ett nekat kommando aldrig får ändra. Platsen och närvaron rör inga pengar. */
async function sparat({ admin }: Provbas): Promise<unknown[]> {
  const fragor = [
    'SELECT id, balance_minor FROM play.players ORDER BY id',
    'SELECT id, player_id, kind, amount_minor, balance_after_minor, source_key FROM play.ledger ORDER BY id',
    'SELECT table_id, player_id, command_id, input_fingerprint, response FROM play.table_receipts ORDER BY table_id, player_id, command_id',
    'SELECT seq, table_id, type, payload, hash FROM play.table_audit ORDER BY seq',
  ];
  return Promise.all(fragor.map(async (sql) => (await admin.query(sql)).rows));
}

/** Väntar tills just kommandots fråga står på ett lås. Låsets egen gräns är fem sekunder. */
async function kommandotVantar({ admin }: Provbas, fraga: string): Promise<void> {
  const slut = performance.now() + 4_000;
  while (performance.now() < slut) {
    const { rows } = await admin.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND position($1 IN query) > 0", [fraga],
    );
    if (rows.length > 0) return;
    await vanta(10);
  }
  throw new Error('Kommandot väntade aldrig på raden.');
}

type Fall = Readonly<{
  drarIn: (tx: Tx, chef: ScoutAktor, spelarId: string) => Promise<unknown>;
  /** Början på frågan som kommandot fastnar i. Den visar att kommandot är förbi den första prövningen. */
  vantarI: string;
  nej: readonly [status: number, kod: string];
}>;

const FALL: Readonly<Record<string, Fall>> = {
  'spelaren spärras': {
    drarIn: (tx, chef, spelarId) => sattSpelarstatus(tx, { spelarId, status: 'blocked', aktorId: chef.kontoId, skal: 'Provet' }),
    vantarI: 'FROM play.players p WHERE p.id = ANY($1::uuid[]) ORDER BY p.id FOR NO KEY UPDATE',
    nej: [403, 'spelaren_stangd'],
  },
  'lösenordet byts': {
    drarIn: (tx, chef, kontoId) => sattSpelarlosenord(tx, chef, { kontoId, losenord: 'ett nytt provord 1', skal: 'Provet' }, skrivJournal),
    vantarI: 'pg_advisory_xact_lock_shared(8',
    nej: [401, 'ej_inloggad'],
  },
};

for (const [vad, { drarIn, vantarI, nej }] of Object.entries(FALL)) {
  test(`${vad} medan ett kommando väntar: kommandot nekas, och ett omförsök får inte ut sitt gamla kvitto`, async (t) => {
    const bas = await nyBas(t);
    const { aktor: chef } = await provaktor(bas, 'scout');
    assert.ok(chef.slag === 'scout');
    const kakor = {
      a1: (await provaktor(bas, 'a1')).huvuden.get('cookie')!,
      a2: (await provaktor(bas, 'a2')).huvuden.get('cookie')!,
    };
    // Klockan står still. Då är ingen händelse i tur, och bara kommandot tar spelarens lås.
    const server = await startaSpelserver(t, bas, { klocka: { nu: () => START } });
    const skicka = (vem: 'a1' | 'a2', nr: number, op: string, falt: Record<string, unknown> = {}) =>
      server.fraga(`/api/shared-room/${BORDET}/command`, { huvuden: { cookie: kakor[vem] }, kropp: { op, commandId: kommandoId(nr), ...falt } });

    assert.equal((await skicka('a1', 1, 'join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } })).status, 200);
    assert.equal((await skicka('a2', 2, 'join', { memberGen: 0, seats: [4], seatGens: { 4: 0 } })).status, 200);
    assert.equal((await skicka('a2', 50, 'refill')).status, 200);
    const fore = await sparat(bas);

    for (const [vem, nr, slag] of [['a1', 60, 'ett nytt kommando'], ['a2', 50, 'ett omförsök']] as const) {
      const [andrad, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
      const indragning = transaktion(bas.som('webb'), async (tx) => {
        await drarIn(tx, chef, ID.spelare[vem]);
        andrad.resolve();
        await slapp.promise;
      });
      indragning.catch(andrad.reject);
      await andrad.promise;

      const svaret = skicka(vem, nr, 'refill');
      try {
        await kommandotVantar(bas, vantarI);
      } finally {
        slapp.resolve();
        await indragning;
      }
      const svar = await svaret;
      const kropp = svar.json() as { kod?: unknown };
      assert.deepEqual([svar.status, kropp.kod], nej, slag);
      assert.deepEqual(Object.keys(kropp).sort(), ['begaran', 'kod'], `${slag}: inget ur kvittot följer med`);
      assert.deepEqual(await sparat(bas), fore, `${slag}: varken saldo, bokföring, kvitto eller kedja`);
    }
  });
}
