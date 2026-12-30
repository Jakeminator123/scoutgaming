// Avbrott mitt i spelet: processen dör och databasen startar om. Ett sparat kommando gäller en enda gång, och ett som inte
// hann sparas lämnar inget efter sig. Den som dör är en riktig process, och den som tar vid är en annan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import { bordMot, type Klocksvar, kommandoId, nekas, SPELARE } from './bordshjalp.ts';
import type { Stopp } from './bordsprocess.ts';
import { allt, avrakningar, type Databasbas, lagret, laggSko, laggUtSpel, riktig, START } from './databashjalp.ts';
import { egenServer, startaProcess } from './klusterhjalp.ts';

const { ett, tva } = SPELARE;
const I_TRANSAKTION = 'idle in transaction';
/** Kommandona som en process skickar har egna nummer, långt från dem som provets eget bord räknar fram. */
const [KLAR, ANDRA_KLAR, HANDLING] = [kommandoId(901), kommandoId(902), kommandoId(903)];

/** Ett nytt spel, och bordet i provets egen process. Den dör aldrig. */
async function nyttSpel(bas: Databasbas) {
  const { bordId } = await laggUtSpel(bas);
  return { bordId, bord: bordMot(lagret(bas), { start: START, bordId }) };
}

/** Varje rörelse vid bordet, i ordning: vem, slaget och beloppet. */
async function rorelser(bas: Databasbas, bordId: string): Promise<unknown[][]> {
  const { rows } = await bas.admin.query('SELECT player_id, kind, amount_minor FROM play.ledger WHERE table_id = $1 ORDER BY id', [bordId]);
  return rows.map((rad) => [rad.player_id, rad.kind, rad.amount_minor]);
}

test('ett förlorat svar, en död process och en omstart av databasen: samma kommando ger samma svar, och pengarna rörs en gång', async (t) => {
  const bas = await egenServer(t);
  const { bordId, bord } = await nyttSpel(bas);
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  // 20 mot dealerns 16, som blir 18.
  await laggSko(bas, bordId, ['10', '9', '10', '7', '2']);
  const { windowId } = await bord.lage();
  const klar = { roomId: bordId, commandId: KLAR, op: 'ready', windowId };
  const skicka = (kommando: Record<string, unknown>, stanna?: Stopp) =>
    startaProcess(t, bas, { tid: bord.tid, stanna, arbete: { spelare: ett, kommando } });

  // Sparat, men svaret kom aldrig fram.
  const forsta = skicka(klar, 'svaret');
  assert.equal(await forsta.stannar(), 'idle');
  await forsta.doda();
  assert.deepEqual(await rorelser(bas, bordId), [[ett, 'stake', -1000]]);
  const startad = await allt(bas);

  // En ny process får svaret ur kvittot, med samma tidsgräns, och samma id med annat innehåll nekas.
  const igen = await skicka(klar).svar();
  assert.equal(igen.replay, true);
  assert.equal((igen.result as { started: boolean }).started, true);
  await nekas(bord.koordinator.command({ actorId: ett }, { ...klar, windowId: 'ett annat' }), 'REQUEST_REUSED');
  assert.deepEqual(await allt(bas), startad);
  assert.equal(igen.snapshot.actionDeadline, (await bord.lage()).actionDeadline);
  const avgjord = await bord.spelaKlart();
  assert.deepEqual([avgjord.phase, avgjord.me.available], ['settled', 101_000]);

  // Nästa runda: processen dör innan något är sparat.
  bord.tid += RESULT_HOLD_MS + 1;
  await bord.tomKlockan();
  await bord.satsa(ett, 3, 1000);
  const sparat = await allt(bas);
  const nasta = { roomId: bordId, commandId: ANDRA_KLAR, op: 'ready', windowId: (await bord.lage()).windowId };
  const avbruten = skicka(nasta, 'insatsen');
  assert.equal(await avbruten.stannar(), I_TRANSAKTION);
  await avbruten.doda();
  assert.deepEqual(await allt(bas), sparat, 'en process som dör före commit lämnar inget');

  // Strömavbrott. Allt som var sparat finns kvar, och inget annat.
  const startades = async (): Promise<unknown> => (await bas.admin.query('SELECT pg_postmaster_start_time()::text AS tid')).rows[0]?.tid;
  const fore = await startades();
  await bas.startaOm('hart');
  assert.notEqual(await startades(), fore, 'databasen är omstartad');
  assert.deepEqual(await allt(bas), sparat);
  assert.deepEqual((await bord.koordinator.command({ actorId: ett }, klar)).result, igen.result);
  const utkorg = await bord.koordinator.deliverOutbox(async () => {
    throw new Error('visningen är nere');
  });
  assert.ok(utkorg.failed > 0 && utkorg.delivered === 0);
  assert.deepEqual(await allt(bas), sparat);

  // Det avbrutna kommandot går att skicka igen, och nu gäller det.
  assert.equal(((await bord.koordinator.command({ actorId: ett }, nasta)).result as { started: boolean }).started, true);
  await bord.spelaKlart();
  assert.deepEqual((await rorelser(bas, bordId)).filter(([, slag]) => slag === 'stake'), [[ett, 'stake', -1000], [ett, 'stake', -1000]]);
  assert.equal((await avrakningar(bas, bordId)).length, 2);
});

test('dör processen när insatsen är dragen är inget sparat, och nästa process drar den en gång', async (t) => {
  const bas = await riktig(t);
  const { bordId, bord } = await nyttSpel(bas);
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  const { windowId } = await bord.lage();
  const uppdrag = { tid: bord.tid, arbete: { spelare: ett, kommando: { roomId: bordId, commandId: KLAR, op: 'ready', windowId } } };
  const fore = await allt(bas);

  const dor = startaProcess(t, bas, { ...uppdrag, stanna: 'insatsen' });
  assert.equal(await dor.stannar(), I_TRANSAKTION);
  await dor.doda();
  assert.deepEqual(await allt(bas), fore);
  const lage = await bord.lage();
  assert.deepEqual([lage.phase, lage.bets[3]?.main, lage.me.available], ['bets', 1000, 99_000], 'insatsen ligger kvar');

  const { replay, result } = await startaProcess(t, bas, uppdrag).svar();
  assert.deepEqual([replay, (result as { started: boolean }).started], [false, true]);
  const { replay: ettTill } = await startaProcess(t, bas, uppdrag).svar();
  assert.equal(ettTill, true);
  assert.deepEqual(await rorelser(bas, bordId), [[ett, 'stake', -1000]]);
  await bord.spelaKlart();
  assert.equal((await avrakningar(bas, bordId)).length, 1);
});

test('dör processen mitt i avräkningen är ingen spelare avräknad, och nästa process avräknar alla en gång', async (t) => {
  const bas = await riktig(t);
  const { bordId, bord } = await nyttSpel(bas);
  for (const [vem, plats] of [[ett, 3], [tva, 4]] as const) {
    await bord.anslut(vem, [plats]);
    await bord.satsa(vem, plats, 1000);
  }
  // Båda får 20 mot dealerns 17.
  await laggSko(bas, bordId, ['10', '10', '7', 'K', 'Q', 'K']);
  for (const vem of [ett, tva]) await bord.klar(vem);
  for (const vem of [tva, ett]) await bord.gor(vem, 'stand');
  const { phase, round, plan } = await bord.lage();
  assert.deepEqual([phase, round?.phase], ['round', 'settled'], 'rundan är spelad men inte avräknad');
  assert.ok(plan);
  bord.tid = plan.endAt;
  const fore = await allt(bas);

  const dor = startaProcess(t, bas, { tid: bord.tid, stanna: 'avrakningen', arbete: 'klockan' });
  assert.equal(await dor.stannar(), I_TRANSAKTION);
  await dor.doda();
  assert.deepEqual(await allt(bas), fore);

  const svar = await startaProcess(t, bas, { tid: bord.tid, arbete: 'klockan' }).svar<Klocksvar[]>();
  assert.deepEqual(svar.map(({ outcome }) => outcome), ['applied']);
  const efter = await allt(bas);
  // Samma klocka en gång till har inget att göra.
  assert.deepEqual(await startaProcess(t, bas, { tid: bord.tid, arbete: 'klockan' }).svar<Klocksvar[]>(), []);
  assert.deepEqual(await allt(bas), efter);

  const parvis = (rader: unknown[][]): unknown[][] => rader.sort(([a], [b]) => String(a).localeCompare(String(b)));
  assert.deepEqual(parvis((await rorelser(bas, bordId)).filter(([, slag]) => slag === 'payout')), parvis([[ett, 'payout', 2000], [tva, 'payout', 2000]]));
  assert.deepEqual(parvis(await avrakningar(bas, bordId)), parvis([[ett, 1000, 2000], [tva, 1000, 2000]]));
  for (const vem of [ett, tva]) assert.equal((await bord.lage(vem)).me.available, 101_000);
});

test('dör processen efter commit och före svaret gäller det som är sparat, för ett kommando och för klockan', async (t) => {
  const bas = await riktig(t);
  const { bordId, bord } = await nyttSpel(bas);
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  // 11 som dubblas till 21, mot dealerns 17.
  await laggSko(bas, bordId, ['6', '10', '5', '7', 'K']);
  await bord.klar(ett);
  const { roundId, turnSeq, plan, round } = await bord.lage();
  assert.ok(plan && round);
  bord.tid = plan.turnAt;
  const dubbla = { roomId: bordId, commandId: HANDLING, op: 'act', action: 'double', roundId, turnSeq, box: 3, handIndex: round.active };
  const uppdrag = { tid: bord.tid, arbete: { spelare: ett, kommando: dubbla } };

  const dor = startaProcess(t, bas, { ...uppdrag, stanna: 'svaret' });
  assert.equal(await dor.stannar(), 'idle');
  await dor.doda();
  const dubblad = await allt(bas);
  const svar = await startaProcess(t, bas, uppdrag).svar();
  assert.deepEqual([svar.replay, (svar.result as { debits: unknown }).debits], [true, [{ kind: 'double', amount: 1000 }]]);
  assert.deepEqual(await allt(bas), dubblad);
  const insatser = [[ett, 'stake', -1000], [ett, 'double', -1000]];
  assert.deepEqual(await rorelser(bas, bordId), insatser);

  // Klockan har ingen som frågar om igen. Händelsen är gjord, och nästa process hittar inget att göra.
  bord.tidigast((await bord.lage()).plan?.endAt);
  const klockan = { tid: bord.tid, arbete: 'klockan' } as const;
  const tyst = startaProcess(t, bas, { ...klockan, stanna: 'svaret' });
  assert.equal(await tyst.stannar(), 'idle');
  await tyst.doda();
  const avraknad = await allt(bas);
  assert.deepEqual(await startaProcess(t, bas, klockan).svar<Klocksvar[]>(), []);
  assert.deepEqual(await allt(bas), avraknad);
  assert.deepEqual(await rorelser(bas, bordId), [...insatser, [ett, 'payout', 4000]]);
  assert.deepEqual(await avrakningar(bas, bordId), [[ett, 2000, 4000]]);
});
