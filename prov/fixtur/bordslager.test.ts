// Den riktiga koordinatorn spelar samma rundor mot minneslagret och mot PostgreSQL, som rollen spelserver. Skiljer de sig
// åt någonstans är minneslagret fel, och då har speltypens prov prövat något annat än det som körs.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import { skapaBordslager } from '@scout/grund-spelbord';
import type { Bordslager, Klockrad, Spelversion } from '@scout/grund-spelbord/portar';
import { nyPglite } from '@scout/prov-databas';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { skapaKoordinator } from '@scout/spel-blackjack/spelbord';
import { skapaMinneslager } from './bordslager.ts';
import { ID } from './id.ts';
import { laggInFixtur } from './lagg-in.ts';
import { deterministicRandom } from './slump.ts';

const BORD = ID.bord.oppet;
const [ETT, TVA] = [ID.spelare.a1, ID.spelare.scout1];
const START = 1_760_000_000_000;
/** Numret på den första rörelsen i databasen. Startkrediterna har redan tagit de lägsta, och de finns inte i minnet. */
const FORSTA_RORELSE = 900_001;

/** Två spelare och tre platser, med sidoinsatser, tills rundan är avräknad och nästa fönster är öppet. Allt som svaras sparas. */
async function spela(store: Bordslager, fro: string): Promise<{ svar: unknown[]; hande: Set<string>; klockrader: string[] }> {
  let tid = START;
  let nr = 0;
  const hande = new Set<string>();
  const svar: unknown[] = [];
  const klockrader: string[] = [];
  const koordinator = skapaKoordinator({ store, clock: () => tid, random: deterministicRandom(fro) });
  const lage = async (vem: string): Promise<Bordslage> => (await koordinator.snapshot(BORD, vem)) as Bordslage;
  const skicka = async (vem: string, op: string, falt: object): Promise<void> => {
    const kommando = { roomId: BORD, commandId: `00000000-0000-4000-9000-${String(++nr).padStart(12, '0')}`, op, ...falt };
    svar.push(await koordinator.command({ actorId: vem }, kommando), await lage(ETT), await lage(TVA));
    // Samma kommando igen ger samma svar ur kvittot och ändrar inget.
    svar.push(await koordinator.command({ actorId: vem }, kommando));
  };
  const klockan = async (vid: number | null | undefined): Promise<void> => {
    tid = Math.max(tid, vid ?? tid);
    const iTur = await koordinator.dueTicks(tid, { onRoomError: (_, fel) => assert.ifError(fel) });
    for (const handelse of iTur) {
      klockrader.push(handelse.tickId);
      svar.push(await koordinator.tick(handelse), await lage(ETT));
    }
  };

  for (const [vem, seats] of [[ETT, [0, 1]], [TVA, [4]]] as const) {
    await skicka(vem, 'join', { memberGen: 0, seats, seatGens: Object.fromEntries(seats.map((plats) => [plats, 0])) });
  }
  const { windowId } = await lage(ETT);
  for (const [vem, seat, field, chip] of [
    [ETT, 0, 'main', 2500], [ETT, 1, 'main', 1000], [ETT, 0, 'pp', 500], [TVA, 4, 'main', 10_000], [TVA, 4, 'tp', 500],
  ] as const) {
    await skicka(vem, 'bet', { windowId, seat, field, chip });
  }
  for (const vem of [ETT, TVA]) await skicka(vem, 'ready', { windowId });

  for (let varv = 0; varv < 100; varv++) {
    const nu = await lage(ETT);
    if (nu.phase === 'bets' && varv > 0) return { svar, hande, klockrader };
    const { round, plan, roundId, turnSeq, owners } = nu;
    if (round?.phase === 'insurance') {
      tid = Math.max(tid, plan?.turnAt ?? tid);
      hande.add('försäkring');
      // Den ena tar försäkringen och den andra tackar nej.
      for (const vem of [ETT, TVA]) await skicka(vem, 'insurance', { roundId, phase: 'insurance', take: vem === ETT });
      continue;
    }
    const hand = round?.phase === 'decisions' ? round.hands[round.active] : undefined;
    if (round && hand) {
      tid = Math.max(tid, plan?.turnAt ?? tid);
      const far = (action: 'split' | 'double'): boolean => round.legalActions.includes(action) && !hande.has(action);
      const action = far('split') ? 'split' : hande.has('split') && far('double') ? 'double' : 'stand';
      hande.add(action);
      await skicka(owners[hand.box]!, 'act', { roundId, turnSeq, box: hand.box, handIndex: round.active, action });
      continue;
    }
    await klockan(nu.phase === 'settled' ? tid + 10_000 : Math.max(plan?.endAt ?? 0, nu.actionDeadline ?? 0));
  }
  throw new Error('Rundan blev aldrig klar.');
}

const SPELARE = [ETT, TVA, ID.spelare.a2];

/** Allt som går att läsa genom portarna när rundan är klar. */
async function genomPortarna(lager: Bordslager, klockrader: readonly string[]) {
  const alla: (Klockrad | null)[] = [];
  for (const id of klockrader) alla.push(await lager.read.tick(id));
  return {
    bord: await lager.read.room(BORD),
    medlemmar: await lager.read.members(BORD),
    saldon: await Promise.all(SPELARE.map((id) => lager.read.funds(id))),
    klockrader: alla,
    utkorg: (await lager.outbox.pending()).map((rad) => ({ ...rad, payload: JSON.stringify(rad.payload) })),
  };
}

async function iMinnet(fro: string, versioner: readonly Spelversion[]) {
  const lager = skapaMinneslager({ bord: [{ id: BORD, versioner }] });
  const { svar, hande, klockrader } = await spela(lager, fro);
  const k = lager.provkontroll;
  assert.equal((await lager.audit.verifyChain()).ok, true);
  const text = JSON.stringify({
    svar,
    portar: await genomPortarna(lager, klockrader),
    ledger: k.ledger().map(({ ledgerId: id, spelarId, bordId, rundaId, slag, belopp, saldoEfter, key, avtryck }) => ({
      id, spelarId, bordId, rundaId, slag, belopp, saldoEfter, key, avtryck,
    })),
    avrakningar: k.settlements().toSorted((a, b) => (a.spelarId < b.spelarId ? -1 : 1)).map(({ spelarId, rundaId, bordId, spelId, spelbolagId, valuta, insats, ater, vid }) => ({
      spelarId, rundaId, bordId, spelId, spelbolagId, valuta, insats, ater, vid,
    })),
    rundor: k.rundor().map(({ rundaId, spelversion, skoId, startad, avgjord }) => ({ rundaId, spelversion, skoId, startad, avgjord })),
    kedja: k.audit().map(({ seq, room, roundId, shoeId, at, parent, type, payload }) => ({ seq, room, roundId, shoeId, at, parent, type, payload })),
    kvitton: k.receipts().map(({ actorId, commandId, fingerprint, result }) => ({ actorId, commandId, fingerprint, result })),
  });
  return { hande, facit: JSON.parse(text) as unknown };
}

async function iDatabasen(t: TestContext, fro: string) {
  const { pool: admin, som } = await nyPglite(t);
  await laggInFixtur(admin);
  await admin.query(`ALTER TABLE play.ledger ALTER COLUMN id RESTART WITH ${FORSTA_RORELSE}`);
  const lager = skapaBordslager({ pool: som('spelserver'), behorig: async () => true });
  // Bordet har version 2 av fixturens spel. Minneslagret får samma två versioner, lästa genom det här lagret.
  const versioner = [await lager.read.version(BORD, 1), await lager.read.version(BORD, 2)];
  const { svar, klockrader } = await spela(lager, fro);
  assert.equal((await lager.audit.verifyChain()).ok, true);
  assert.deepEqual(await kontrolleraBocker(admin), []);
  const rader = async (sql: string): Promise<unknown[]> => (await admin.query(sql)).rows;
  const ms = (kolumn: string): string => `(extract(epoch FROM ${kolumn}) * 1000)::bigint`;
  let text = JSON.stringify({
    svar,
    portar: await genomPortarna(lager, klockrader),
    ledger: await rader(
      `SELECT id::text, player_id AS "spelarId", table_id AS "bordId", round_id AS "rundaId", kind AS slag, amount_minor AS belopp,
         balance_after_minor AS "saldoEfter", source_key AS key, source_fingerprint AS avtryck
       FROM play.ledger WHERE id >= ${FORSTA_RORELSE} ORDER BY id`,
    ),
    avrakningar: await rader(
      `SELECT player_id AS "spelarId", round_id AS "rundaId", table_id AS "bordId", game_id AS "spelId", game_operator_id AS "spelbolagId",
         currency AS valuta, staked_minor AS insats, returned_minor AS ater, ${ms('settled_at')} AS vid
       FROM play.settlements ORDER BY player_id`,
    ),
    rundor: await rader(
      `SELECT id AS "rundaId", game_version AS spelversion, shoe_id AS "skoId", ${ms('started_at')} AS startad, ${ms('settled_at')} AS avgjord
       FROM play.rounds ORDER BY started_at`,
    ),
    kedja: await rader(
      `SELECT seq, table_id AS room, round_id AS "roundId", shoe_id AS "shoeId", at_ms AS at, parent_seq AS parent, type, payload
       FROM play.table_audit ORDER BY seq`,
    ),
    kvitton: await rader(
      `SELECT player_id AS "actorId", command_id AS "commandId", input_fingerprint AS fingerprint, response AS result
       FROM play.table_receipts ORDER BY command_id`,
    ),
  });
  // Rörelsens nummer är det enda som får skilja. Det är citerat, också inne i kedjans text.
  text = text.replaceAll(/(\\*")9000(\d\d)\1/g, (_, citat: string, nr: string) => `${citat}${Number(nr)}${citat}`);
  return { versioner, facit: JSON.parse(text) as unknown };
}

/** Fröna är valda så att korten ger just den rundan. hander är allt som ska ha hänt. */
const RUNDOR: readonly { namn: string; fro: string; hander: readonly string[] }[] = [
  { namn: 'en vanlig runda', fro: 'lagren-2', hander: ['stand'] },
  { namn: 'en runda med delning och dubbling', fro: 'lagren-1', hander: ['double', 'split', 'stand'] },
  { namn: 'en runda med försäkring', fro: 'lagren-4', hander: ['försäkring', 'stand'] },
];

for (const { namn, fro, hander } of RUNDOR) {
  test(`${namn} blir densamma i minnet och i databasen`, async (t) => {
    const databasen = await iDatabasen(t, fro);
    const minnet = await iMinnet(fro, databasen.versioner);
    assert.deepEqual([...minnet.hande].sort(), hander);
    assert.deepEqual(databasen.facit, minnet.facit);
  });
}
