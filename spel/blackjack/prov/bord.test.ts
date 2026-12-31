// Bordet mot minneslagret: kommandon, klocka, kvitton, reservationer, försäkring, skobyte, kedja och utkorg.
// Två anslutningar mot samma bord prövas i bord-databas.test.ts. Belopp är hela ören.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { ID } from '@scout/prov-fixtur';
import { provversion } from '@scout/prov-fixtur/bordslager';
import { seededRandom } from '@scout/prov-fixtur/slump';
import type { Reservation } from '@scout/grund-planbok/regler';
import {
  chainRow, GENESIS, type Klockhandelse, type Klockrad, LockSetExceeded, TableError, tickAnchor, tickIdOf, type Utkorgsrad, verifyChain,
} from '@scout/grund-spelbord/portar';
import { verifyShoe, type Skobevis } from '../karna/skobevis.ts';
import { reconnectPresentation } from '../kontrakt/ateranslutning.ts';
import type { Valor } from '../kontrakt/lage.ts';
import { oversattPresentation } from '../spelbord/oversattare.ts';
import { shoeClosingEvidence } from '../spelbord/skoavslut.ts';
import { regler } from '../spelbord/spelversion.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, kvittotal, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';
import { capacityShoeFixture } from './full-sko.ts';
import { skapaVisningsgrind } from './visningsgrind.ts';

const { ett, tva, tre } = SPELARE;
const LOUNGE = ID.bord.bOppet;
const TREDJE = ID.bord.pausat;
const flera = (...borden: string[]) => borden.map((id) => ({ id, versioner: [provversion()] }));
const saldon = (saldo: number, ...spelare: string[]) => spelare.map((id) => ({ id, saldo }));

const tillstand = async (bord: Provbord, bordId = BORD): Promise<Bordstillstand> => (await bord.lager.read.room(bordId))!.tillstand as Bordstillstand;
const innehall = (rad: { payload: string } | undefined): Record<string, unknown> => JSON.parse(rad!.payload) as Record<string, unknown>;
const raden = (bord: Provbord, typ: string) => bord.kontroll.audit().find((rad) => rad.type === typ);
const antal = (bord: Provbord, slag: string): number => bord.kontroll.ledger().filter((rad) => rad.slag === slag).length;
const reservationen = (bord: Provbord, id: string) => bord.kontroll.reservations().find((r) => r.reservationId === id);
const kedjanHaller = async (bord: Provbord): Promise<void> => assert.equal((await bord.lager.audit.verifyChain()).ok, true);
/** Den som är i tur. */
async function iTur(bord: Provbord): Promise<string> {
  const { owners, round } = await bord.lage();
  return owners[round!.hands[round!.active]!.box]!;
}
/** Klockans händelser som är i tur nu. */
const kommer = (bord: Provbord): Promise<readonly Klockhandelse[]> => bord.koordinator.dueTicks(bord.tid, {});
/** Kör dem, och ger de sparade raderna. */
const korKlockan = async (bord: Provbord): Promise<readonly Klockrad[]> => (await bord.tomKlockan()) as readonly Klockrad[];
async function handelsen(bord: Provbord, kind: Klockhandelse['kind']): Promise<Klockhandelse> {
  const iTurNu = (await kommer(bord)).find((h) => h.kind === kind);
  assert.ok(iTurNu, `${kind} är inte i tur`);
  return iTurNu;
}
/** Lägger insatserna, korten och startar rundan. */
async function runda(bord: Provbord, insatser: readonly (readonly [string, number, number])[], kort: readonly Valor[]): Promise<void> {
  for (const [vem, plats] of insatser) await bord.anslut(vem, [plats]);
  for (const [vem, plats, marker] of insatser) await bord.satsa(vem, plats, marker);
  bord.laggSko(kort);
  for (const vem of new Set(insatser.map(([p]) => p))) await bord.klar(vem);
}

// Skon ------------------------------------------------------------------------------------------------------------

test('en sko som inte räcker till sju platser stängs före starten; ångrat och upprepat ger varken fler skor eller mer pengar', async () => {
  const bord = nyttBord({ random: capacityShoeFixture().random(), spelare: saldon(10_000_000, ett) });
  await bord.anslut(ett, [0]);
  const forsta = (await tillstand(bord)).game.shoe!.id;
  for (let i = 0; i < 77; i++) {
    await bord.satsa(ett, 0, 500);
    await bord.klar(ett);
    if ((await bord.lage()).round!.phase === 'decisions') await bord.gor(ett, 'stand');
    assert.equal((await bord.spelaKlart()).phase, 'settled');
    await bord.nasta(ett);
  }
  const gammal = (await tillstand(bord)).game.shoe!;
  assert.deepEqual([gammal.dealt, gammal.cards.length, gammal.cutReached], [309, 107, false]);
  await bord.anslut(ett, [0, 1, 2, 3, 4, 5, 6]);
  for (let i = 0; i < 7; i++) await bord.satsa(ett, i, 500);
  const falt = { windowId: (await bord.lage()).windowId };
  const start = { commandId: kommandoId(90_001) };
  const fore = await bord.helaLagret();
  bord.kontroll.failOnce('outbox.put');
  await assert.rejects(bord.skicka(ett, 'ready', falt, start), /Provets fel: outbox\.put/);
  assert.deepEqual(await bord.helaLagret(), fore, 'sko, pengar, kedja, reservationer och kvitton rullas tillbaka');
  const saldo = bord.kontroll.balance(ett);
  await bord.skicka(ett, 'ready', falt, start);
  const sparat = await bord.helaLagret();
  const nasta = (await tillstand(bord)).game.shoe!.id;
  assert.notEqual(nasta, forsta);
  assert.equal(bord.kontroll.balance(ett), saldo - 3500);

  const sko = bord.kontroll.skor().find((rad) => rad.shoeId === forsta)!;
  const bevis = sko.proof as Skobevis;
  assert.deepEqual([bevis.reason, bevis.reserve!.minimum], ['round-reserve', 219]);
  const stangning = shoeClosingEvidence(bord.kontroll.audit(), BORD, forsta, { complete: true });
  assert.deepEqual([stangning.status, stangning.boxes], ['verified', 7]);
  assert.equal(verifyShoe(bevis, sko.commitment, stangning).status, 'verified');
  const andrat = structuredClone(bevis);
  Object.assign(andrat.reserve!, { boxes: 6, minimum: 202 });
  assert.equal(verifyShoe(andrat, sko.commitment, stangning).status, 'failed');

  assert.equal((await bord.skicka(ett, 'ready', falt, start)).replay, true);
  assert.deepEqual(await bord.helaLagret(), sparat, 'ett upprepat kommando blandar inte om och drar inget');
  await bord.spelaKlart();
  assert.equal((await tillstand(bord)).game.shoe!.id, nasta);
  assert.equal(bord.kedjetyper().filter((typ) => typ === 'shoe.closed').length, 1);
  await kedjanHaller(bord);
});

test('en stängd sko prövas mot sitt åtagande och mot kedjans dragningar', async () => {
  const bord = nyttBord({ spelare: saldon(10_000_000, ett) });
  await bord.anslut(ett, [0, 1, 2, 3, 4, 5]);
  for (let varv = 0; varv < 40 && !bord.kedjetyper().includes('shoe.closed'); varv++) {
    for (let i = 0; i < 6; i++) await bord.satsa(ett, i, 500);
    await bord.klar(ett);
    for (let k = 0; k < 60 && (await bord.lage()).phase === 'round'; k++) {
      const { plan, actionDeadline } = await bord.lage();
      bord.tidigast(plan!.endAt);
      bord.tidigast(actionDeadline);
      await bord.koordinator.seen(BORD, ett); // klienten fortsätter att fråga
      await bord.tomKlockan();
    }
    await bord.nasta(ett);
  }
  const stangd = raden(bord, 'shoe.closed');
  assert.ok(stangd, 'delningskortet stängde den första skon');
  assert.equal((innehall(stangd).verification as { status: string }).status, 'verified');
  assert.equal((innehall(stangd).closure as { boxes: number }).boxes, 6, 'platserna med en insats, inte bordets sju');
  assert.equal(bord.kedjetyper().filter((typ) => typ === 'shoe.opened').length, 2);
  await kedjanHaller(bord);
});

test('kvittot för blandningen står i kedjan med rundans id, och aldrig i utkorgen', async () => {
  const bord = nyttBord({ random: seededRandom('kvittot') });
  await bord.anslut(ett, [0]);
  await bord.satsa(ett, 0, 2500);
  await bord.klar(ett);
  const { rng } = innehall(raden(bord, 'shoe.opened')) as { rng: { op: string; receipt: string } };
  const start = raden(bord, 'engine.start')!;
  assert.equal(rng.op, 'shuffle');
  assert.match(rng.receipt, /^[0-9a-f]{64}$/);
  assert.equal(start.roundId, (await bord.lage()).roundId);
  assert.deepEqual(innehall(start).rng, rng);
  await kedjanHaller(bord);
  assert.ok(bord.kontroll.outbox().length > 0);
  assert.ok(!JSON.stringify(bord.kontroll.outbox()).includes(rng.receipt), 'spelarna får inget kvitto för en öppen sko');
});

// Tiden och presentationen ---------------------------------------------------------------------------------------

test('start, dubbling, försäkring och nästa fönster visas med versionens tider, och plånboken rörs bara av rundan', async () => {
  for (const fall of ['double', 'insurance'] as const) {
    const bord = nyttBord();
    bord.kontroll.publish(BORD, { tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs: 650, kortMs: 430 } });
    await runda(bord, [[ett, 0, 2500]], fall === 'double' ? ['5', '6', '6', '10', '10', '10'] : ['10', 'A', '9', '9', '2']);
    const start = (await bord.lage()).plan!;
    assert.equal(start.endAt - start.startAt, 650 + 4 * 430);
    if (fall === 'double') await bord.gor(ett, 'double');
    else {
      await bord.forsakra(ett, false);
      await bord.gor(ett, 'stand');
    }
    await bord.spelaKlart();
    await bord.nasta(ett);
    const planer = bord.kontroll.outbox().map((rad) => oversattPresentation(rad)!).filter(({ kind }) => kind === 'plan');
    assert.ok(planer.length >= 2);
    for (const { startAt, endAt, events } of planer) {
      assert.equal(endAt - startAt, 650 + events.filter(({ type }) => type === 'deal').length * 430);
    }
    assert.deepEqual(oversattPresentation(bord.kontroll.outbox().at(-1)!)!.events, [{ type: 'idle' }]);
    const rorelser = bord.kontroll.ledger().reduce((n, { belopp }) => n + belopp, 0);
    assert.equal(bord.kontroll.balance(ett), 100_000 + rorelser);
    await kedjanHaller(bord);
  }
});

test('tiden för ett kort och för en delning beror bara på antalet kort och versionens två tal, och överlever en omstart', async () => {
  for (const [action, dragna, kort] of [
    ['hit', 1, ['5', '6', '6', '10', '2', '2']], ['split', 2, ['8', '6', '8', '10', '2', '3', '2']],
  ] as const) {
    const pengar: unknown[] = [];
    const korten: unknown[] = [];
    for (const [ledMs, kortMs] of [[700, 500], [40, 1230]] as const) {
      const bord = nyttBord();
      bord.kontroll.publish(BORD, { tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs, kortMs } });
      await runda(bord, [[ett, 0, 2500]], kort);
      const { plan: start } = await bord.lage();
      assert.equal(start!.endAt - start!.startAt, ledMs + 4 * kortMs);
      await bord.gor(ett, action);
      const lage = await bord.lage(), plan = lage.plan!;
      const presentation = oversattPresentation(bord.kontroll.outbox().at(-1)!)!;
      assert.equal(presentation.events.filter(({ type }) => type === 'deal').length, dragna);
      assert.deepEqual([presentation.startAt, presentation.endAt], [plan.startAt, plan.endAt]);
      assert.equal(plan.endAt - plan.startAt, ledMs + dragna * kortMs);
      assert.deepEqual([plan.turnAt, lage.actionDeadline], [plan.endAt, plan.endAt + 15_000]);

      bord.tid = plan.startAt + ledMs + kortMs / 2;
      bord.starta();
      const efter = await bord.lage();
      assert.deepEqual([efter.plan, efter.actionDeadline], [plan, lage.actionDeadline]);
      assert.equal(reconnectPresentation(efter, presentation).apply, true);
      const { roundId, turnSeq, round } = efter;
      const falt = { action: 'stand', roundId, turnSeq, box: round!.hands[round!.active]!.box, handIndex: round!.active };
      bord.tid = plan.endAt - 1;
      await nekas(bord.skicka(ett, 'act', falt), 'NOT_YOUR_TURN');
      bord.tid = plan.endAt;
      await bord.skicka(ett, 'act', falt);
      await kedjanHaller(bord);
      pengar.push(bord.kontroll.ledger().map(({ spelarId, slag, belopp }) => ({ spelarId, slag, belopp })));
      korten.push(round!.hands);
    }
    assert.deepEqual([pengar[0], korten[0]], [pengar[1], korten[1]], 'samma kort och pengar, bara tiden skiljer');
  }
});

test('ett stopp utan nya kort ger turen vidare efter versionens ledtid, med hela tiden för beslutet', async () => {
  for (const nastaAgare of [ett, tva]) {
    const bord = nyttBord();
    if (nastaAgare === ett) await bord.anslut(ett, [0, 1]);
    else {
      await bord.anslut(ett, [0]);
      await bord.anslut(tva, [1]);
    }
    await bord.satsa(ett, 0, 2500);
    await bord.satsa(nastaAgare, 1, 2500);
    bord.laggSko(['8', '7', '6', '8', '7', '10', '2']);
    await bord.klar(ett);
    if (nastaAgare !== ett) await bord.klar(tva);
    const start = await bord.lage();
    const forstaPlats = start.round!.hands[start.round!.active]!.box, nastaPlats = 1 - forstaPlats;
    const vem = start.owners[nastaPlats]!;
    await bord.gor(start.owners[forstaPlats]!, 'stand');
    const lage = await bord.lage(vem);
    const presentation = oversattPresentation(bord.kontroll.outbox().at(-1)!)!;
    assert.deepEqual(presentation.events.map(({ type }) => type), ['turn']);
    assert.equal(lage.round!.hands[lage.round!.active]!.box, nastaPlats);
    const endAt = bord.tid + 700;
    assert.deepEqual([lage.plan!.startAt, lage.plan!.endAt, lage.plan!.turnAt, lage.actionDeadline], [bord.tid, endAt, endAt, endAt + 15_000]);
    bord.starta();
    const efter = await bord.lage(vem);
    assert.deepEqual(efter.plan, lage.plan);
    assert.equal(reconnectPresentation(efter, presentation).apply, true);
    await bord.gor(vem, 'hit');
    assert.equal((await bord.lage(vem)).round!.hands[efter.round!.active]!.cards.length, 3);
  }
});

// Klockan ---------------------------------------------------------------------------------------------------------

test('spelarna i en händelse lämnas en gång, från försöket som sparades, aldrig efter ett ångrat eller upprepat', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [0]);
  await bord.satsa(ett, 0, 2500);
  bord.tidigast((await bord.lage()).deadline);
  const handelse = await handelsen(bord, 'window.close');
  const kor = bord.lager.runLocked as (plan: unknown, slag: unknown, gor: (enhet: unknown) => Promise<unknown>) => Promise<unknown>;
  let forsok = 0;
  bord.lager.runLocked = ((plan: unknown, slag: unknown, gor: (enhet: unknown) => Promise<unknown>) =>
    kor(plan, slag, async (enhet) => {
      const svar = await gor(enhet);
      if (++forsok === 1) throw new LockSetExceeded({ players: [ett] });
      return svar;
    })) as typeof bord.lager.runLocked;
  const lamnade: (readonly string[])[] = [];
  const captureActors = (spelare: readonly string[]): void => void lamnade.push(spelare);
  assert.equal((await bord.koordinator.tick(handelse, { captureActors })).outcome, 'applied');
  assert.equal(forsok, 2);
  assert.deepEqual(lamnade, [[ett]]);
  assert.ok(Object.isFrozen(lamnade[0]));
  await bord.koordinator.tick(handelse, { captureActors });
  assert.equal(lamnade.length, 1);
  assert.equal(bord.kontroll.ledger().length, 1, 'det ångrade försöket drog inget');
});

test('den som antecknar spelarna kan inte fälla en sparad händelse, varken direkt eller med ett avvisat löfte', async () => {
  for (const asynkront of [false, true]) {
    const bord = nyttBord();
    await bord.anslut(ett, [0]);
    await bord.satsa(ett, 0, 2500);
    bord.tidigast((await bord.lage()).deadline);
    const handelse = await handelsen(bord, 'window.close');
    let anrop = 0;
    const captureActors = (): unknown => {
      anrop++;
      if (asynkront) return Promise.reject(new Error('anteckningen föll'));
      throw new Error('anteckningen föll');
    };
    assert.equal((await bord.koordinator.tick(handelse, { captureActors })).outcome, 'applied');
    assert.equal(bord.kontroll.ledger().length, 1);
    assert.equal((await bord.lage()).phase, 'round');
    assert.equal((await bord.koordinator.tick(handelse, { captureActors })).replay, true);
    assert.equal(anrop, 1);
    assert.equal(bord.kontroll.ledger().length, 1);
  }
});

test('två spelare vid ett bord och en vid ett annat: gemensam sko och tid per bord, skilda bord och en kedja', async () => {
  const bord = nyttBord({ bord: flera(BORD, LOUNGE) });
  const lounge = { bordId: LOUNGE };
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.anslut(tre, [2], lounge);
  await bord.satsa(ett, 3, 500);
  await bord.satsa(tva, 4, 2500);
  await bord.satsa(tre, 2, 10_000, lounge);
  const a = await bord.lage(ett), b = await bord.lage(tva);
  assert.deepEqual([a.deadline, a.shoe, a.bets], [b.deadline, b.shoe, b.bets]);
  assert.equal(a.me.available, 99_500, 'insatsen är en reservation och ingen dragning');
  assert.equal(bord.kontroll.balance(ett), 100_000);
  assert.deepEqual((await bord.lage(tre, lounge)).players.map(({ id }) => id), [tre], 'borden delar inga spelare');
  assert.equal(((await bord.klar(tva)).result as { started: boolean }).started, false);
  const startad = await bord.klar(ett);
  assert.equal((startad.result as { started: boolean }).started, true);
  assert.equal(startad.snapshot.phase, 'round');
  assert.deepEqual([bord.kontroll.balance(ett), bord.kontroll.balance(tva)], [99_500, 97_500]);
  assert.equal((await bord.lage(tre, lounge)).phase, 'bets', 'det andra bordet är orört');
  // Startens rader, efter spelarens kommando.
  assert.deepEqual(bord.kedjetyper(BORD).slice(-4), ['player.ready', 'round.started', 'engine.start', 'presentation.plan']);
  // Det andra bordets fönster stängs av klockan och inte av ett kommando.
  bord.tid = (await bord.lage(tre, lounge)).deadline!;
  const utfall = await korKlockan(bord);
  assert.deepEqual(utfall.filter(({ room }) => room === LOUNGE).map((u) => [u.kind, u.outcome]), [['window.close', 'applied']]);
  assert.equal(bord.kontroll.balance(tre), 90_000);
  assert.deepEqual(bord.kontroll.ledger().map((r) => [r.spelarId, r.slag, r.belopp]), [[ett, 'stake', -500], [tva, 'stake', -2500], [tre, 'stake', -10_000]]);
  await kedjanHaller(bord);
});

test('två vill ha samma plats: en får den, den andra nekas, och en gammal generation för platsen nekas', async () => {
  const bord = nyttBord();
  await bord.anslut(tre, [0]);
  const falt = { seats: [3], seatGens: { 3: 0 }, memberGen: 0 };
  const svar = await Promise.allSettled([bord.skicka(ett, 'join', falt), bord.skicka(tva, 'join', falt)]);
  assert.deepEqual(svar.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
  assert.equal((svar.find((s) => s.status === 'rejected')!.reason as TableError).code, 'STALE_COMMAND');
  const lage = await bord.lage(tre);
  assert.equal(lage.seatGen[3], 1);
  assert.equal(lage.owners.filter(Boolean).length, 2);
  const vann = lage.owners[3]!;
  await bord.skicka(vann, 'leave', { memberGen: (await bord.lage(vann)).me.memberGen });
  await nekas(bord.skicka(tre, 'join', { seats: [0, 3], seatGens: { 3: 1 }, memberGen: 1 }), 'STALE_COMMAND');
  await bord.skicka(tre, 'join', { seats: [0, 3], seatGens: { 3: 2 }, memberGen: 1 });
  assert.deepEqual((await bord.lage(tre)).me.seats, [0, 3]);
});

test('samma kommando igen: sparat svar och ingen andra effekt; annat innehåll nekas; ett nekat kommando lämnar inget', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  const { windowId } = await bord.lage();
  const insats = { seat: 3, field: 'main', chip: 2500, windowId };
  const [b1, b2, j1] = [91_001, 91_002, 91_003].map((nr) => ({ commandId: kommandoId(nr) })) as [{ commandId: string }, { commandId: string }, { commandId: string }];
  const rader = (): number => bord.kontroll.audit().length;
  const forsta = await bord.skicka(ett, 'bet', insats, b1);
  const fore = rader();
  const igen = await bord.skicka(ett, 'bet', insats, b1);
  assert.equal(igen.replay, true);
  assert.deepEqual(igen.result, forsta.result);
  assert.equal(rader(), fore, 'en upprepning skriver ingen rad');
  assert.equal((await bord.lage()).bets[3]!.main, 2500);
  await nekas(bord.skicka(ett, 'bet', { ...insats, chip: 500 }, b1), 'REQUEST_REUSED');
  // Nekat: inget kvitto och ingen rad. Samma id får användas igen med rätt innehåll.
  const kvitton = bord.kontroll.receipts();
  await nekas(bord.skicka(ett, 'bet', { ...insats, chip: 700 }, b2), 'INVALID_CHIP');
  assert.deepEqual(bord.kontroll.receipts(), kvitton);
  assert.equal(rader(), fore);
  await bord.skicka(ett, 'bet', { ...insats, chip: 500 }, b2);
  // Två lika kommandon samtidigt: en effekt.
  const tvasInsats = { ...insats, seat: 4 };
  const par = await Promise.all([bord.skicka(tva, 'bet', tvasInsats, j1), bord.skicka(tva, 'bet', tvasInsats, j1)]);
  assert.deepEqual(par.map(({ replay }) => replay).sort(), [false, true]);
  assert.equal((await bord.lage()).bets[4]!.main, 2500);
  // Efter tiden svarar kvittot, och inget kommando driver klockan.
  bord.tid = (await bord.lage()).deadline! + 1;
  const sedan = rader();
  const sena = await Promise.all([bord.skicka(tva, 'bet', tvasInsats, j1), bord.skicka(tva, 'bet', tvasInsats, j1)]);
  assert.ok(sena.every(({ replay }) => replay));
  assert.equal(rader(), sedan);
  assert.equal(bord.kontroll.ticks().length, 0);
  assert.equal((await bord.lage()).phase, 'bets', 'bara klockan startar rundan');
  await nekas(bord.skicka(tva, 'ready', { windowId }), 'BETTING_CLOSED');
  assert.deepEqual((await bord.tomKlockan()).map(({ outcome }) => outcome), ['applied']);
  assert.equal(bord.kontroll.balance(tva), 97_500);
  assert.equal((await bord.skicka(tva, 'bet', tvasInsats, j1)).replay, true, 'kvittot svarar också efter starten');
  assert.equal(bord.kontroll.balance(tva), 97_500);
});

test('ett gammalt id nekas i varje kommando: fönster, runda, tur och medlemskapets generation', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  const gammalt = (await bord.lage()).windowId;
  bord.laggSko(['10', '9', '10', '7']);
  await bord.satsa(ett, 3, 2500);
  await bord.klar(ett);
  const { plan, roundId, turnSeq } = await bord.lage();
  bord.tid = plan!.turnAt;
  const insats = { seat: 3, field: 'main', chip: 500, windowId: gammalt };
  const stanna = { action: 'stand', roundId, turnSeq, box: 3, handIndex: 0 };
  await nekas(bord.skicka(ett, 'bet', insats), 'BETTING_CLOSED');
  await nekas(bord.skicka(ett, 'act', { ...stanna, roundId: 'en annan' }), 'STALE_COMMAND');
  await nekas(bord.skicka(ett, 'act', { ...stanna, turnSeq: turnSeq - 1 }), 'STALE_COMMAND');
  await nekas(bord.skicka(ett, 'leave', { memberGen: 7 }), 'STALE_COMMAND');
  await bord.gor(ett, 'stand');
  const klar = await bord.spelaKlart();
  await nekas(bord.skicka(ett, 'next', { roundId: 'en annan' }), 'STALE_COMMAND');
  await bord.skicka(ett, 'next', { roundId: klar.roundId });
  assert.notEqual((await bord.lage()).windowId, gammalt);
  await nekas(bord.skicka(ett, 'bet', insats), 'STALE_COMMAND');
});

test('avbrott: läget och tiderna finns kvar efter en omstart, och frånvaro, stopp, avräkning och platssläpp är klockans', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 2500);
  await bord.satsa(tva, 4, 2500);
  const fore = await bord.lage(ett);
  bord.starta();
  const efter = await bord.lage(ett);
  for (const falt of ['deadline', 'windowId', 'bets', 'owners', 'seatGen', 'version', 'configVersion'] as const) assert.deepEqual(efter[falt], fore[falt], falt);
  assert.equal(efter.me.available, 97_500);
  bord.tid = fore.deadline! - 1;
  assert.deepEqual(await kommer(bord), []);
  bord.tid = fore.deadline!;
  await bord.tomKlockan();
  const pagar = await bord.lage(tva);
  assert.equal(pagar.phase, 'round');
  bord.starta();
  assert.equal((await bord.lage(tva)).actionDeadline, pagar.actionDeadline, 'tiden för beslutet överlever en omstart');
  // Den ena försvinner mitt i rundan, sist sedd vid sin insats. Den andra fortsätter att fråga.
  bord.tid = 100_000 + 120_000 + 1;
  await bord.koordinator.seen(BORD, tva);
  await bord.tomKlockan();
  for (let i = 0; i < 8 && (await bord.lage(tva)).phase !== 'bets'; i++) {
    bord.tid += 30_000;
    await bord.koordinator.seen(BORD, tva);
    await bord.tomKlockan();
  }
  const slag = bord.kontroll.ticks().filter(({ outcome }) => outcome === 'applied').map(({ kind }) => kind);
  for (const kind of ['window.close', 'seat.absent', 'turn.autostand', 'round.settle', 'seat.release'] as const) assert.ok(slag.includes(kind), kind);
  bord.starta();
  const slut = await bord.lage(ett);
  assert.deepEqual([slut.owners[3], slut.owners[4]], [null, tva]);
  assert.deepEqual([slut.me.active, slut.me.memberGen], [false, 2], 'medlemskapets generation ökar när platsen släpps');
  const avrakning = bord.kontroll.settlements().find(({ spelarId }) => spelarId === ett)!;
  assert.deepEqual(kvittotal(slut.me.lastSettlement), { roundId: avrakning.rundaId, insats: avrakning.insats, ater: avrakning.ater }, 'kvittot är kvar åt den som kommer tillbaka');
  assert.equal(slut.me.currency, 'SEK');
});

test('en händelse händer en gång: samma id igen, också samtidigt, ger en effekt', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 2500);
  bord.tid = (await bord.lage()).deadline!;
  const [handelse] = await kommer(bord);
  assert.equal(handelse!.tickId, `${BORD}:window.close:${(await bord.lage()).windowId}:${bord.tid}`);
  const [a, b] = await Promise.all([bord.koordinator.tick(handelse!), bord.koordinator.tick(handelse!)]);
  assert.equal(a.outcome, 'applied');
  assert.equal((b).replay, true);
  assert.equal((await bord.koordinator.tick(handelse!)).replay, true);
  assert.equal(bord.kontroll.ticks().length, 1);
  assert.equal(bord.kedjetyper().filter((typ) => typ === 'table.tick').length, 1);
  assert.equal(bord.kontroll.ledger().length, 1);
  assert.equal(bord.kontroll.balance(ett), 97_500);
});

test('en händelse som körs för tidigt skriver inget och går att köra när den är i tur', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 2500);
  const deadline = (await bord.lage()).deadline!;
  bord.tid = deadline;
  const [handelse] = await kommer(bord);
  bord.tid = deadline - 1;
  assert.equal((await bord.koordinator.tick(handelse!)).outcome, 'not_due');
  assert.equal(bord.kontroll.ticks().length, 0);
  assert.ok(!bord.kedjetyper().includes('table.tick'));
  bord.tid = deadline;
  assert.equal((await bord.koordinator.tick(handelse!)).outcome, 'applied');
});

// Dragningar som nekas --------------------------------------------------------------------------------------------

test('en nekad dragning: val och reservationer står kvar, inget försök i en slinga, och ett nytt först efter en ändring', async () => {
  const bord = nyttBord({ spelare: saldon(10_000, ett, tva) });
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 10_000);
  await bord.satsa(tva, 4, 10_000);
  bord.kontroll.uncoveredDebit(tva, 5000); // en skrivare som inte respekterar reservationerna
  bord.tid = (await bord.lage()).deadline!;
  const stoppad = (await korKlockan(bord))[0]!;
  assert.equal(stoppad.outcome, 'blocked');
  assert.equal((stoppad.blockedOn as { playerId: string }[])[0]!.playerId, tva);
  const lage = await bord.lage();
  assert.equal(lage.phase, 'bets');
  assert.deepEqual([lage.bets[3]!.main, lage.bets[4]!.main], [10_000, 10_000]);
  assert.equal(bord.kontroll.reservations().length, 2, 'ingen reservation är släppt');
  assert.equal(antal(bord, 'stake'), 0, 'ingen dragning och ingen runda');
  assert.ok(!bord.kedjetyper().includes('round.started'));
  assert.deepEqual(innehall(bord.kontroll.audit().at(-1)), { tickId: stoppad.tickId, kind: 'window.close', outcome: 'blocked' });
  assert.deepEqual(await bord.tomKlockan(), [], 'samma läge prövas aldrig två gånger');
  bord.starta();
  bord.tid += 60_000;
  assert.deepEqual(await bord.tomKlockan(), [], 'en omstart läser samma stopp');
  await nekas(bord.satsa(ett, 3, 500), 'BETTING_CLOSED');
  bord.kontroll.fund(tva, 1000); // en ändring, men det räcker inte än
  const [igen] = await bord.tomKlockan();
  assert.deepEqual([igen!.tickId, igen!.outcome], [`${stoppad.tickId}:retry:1`, 'blocked']);
  assert.deepEqual(await bord.tomKlockan(), []);
  await bord.skicka(tva, 'refill');
  const [lyckat] = await bord.tomKlockan();
  assert.deepEqual([lyckat!.tickId, lyckat!.outcome], [`${stoppad.tickId}:retry:2`, 'applied']);
  assert.equal((await bord.lage()).phase, 'round');
  assert.equal(antal(bord, 'stake'), 2);
});

type Andring = (rader: Map<string, Reservation>, id: string) => void;
const borta: Andring = (rader, id) => void rader.delete(id);
const medBelopp = (amount: number): Andring => (rader, id) => void rader.set(id, { ...rader.get(id)!, amount });
/** Samma reservation med en ny generation. */
const tillbaka = ({ reservationId, ...rad }: Reservation & { reservationId: string }) =>
  (rader: Map<string, Reservation>): void => void rader.set(reservationId, { ...rad, gen: String(Number(rad.gen) + 1) });

for (const [vad, andra] of [['saknas', borta], ['är för liten', medBelopp(5000)], ['är för stor', medBelopp(15_000)]] as const) {
  test(`insatsens reservation ${vad} när fönstret stängs: stopp utan effekt eller slinga, och ett försök när den är hel`, async () => {
    const bord = nyttBord();
    await bord.anslut(ett, [3]);
    await bord.anslut(tva, [4]);
    await bord.satsa(ett, 3, 10_000);
    await bord.satsa(tva, 4, 10_000);
    const id = `${BORD}:${(await bord.lage()).windowId}:${tva}:stake`;
    const sparad = reservationen(bord, id)!;
    bord.kontroll.mutateReservations((rader) => andra(rader, id)); // en annan skrivare i plånboken
    bord.tid = (await bord.lage()).deadline!;
    const pengar = () => ({ ledger: bord.kontroll.ledger(), saldon: [ett, tva].map(bord.kontroll.balance), utkorg: bord.kontroll.outbox() });
    const fore = pengar();
    const klockan = await korKlockan(bord), stoppad = klockan[0]!;
    assert.equal(klockan.length, 1);
    assert.deepEqual([stoppad.outcome, stoppad.result], ['blocked', { waitingOn: tva }]);
    assert.deepEqual(stoppad.blockedOn, [
      { playerId: tva, reservationId: id, walletGen: await bord.lager.read.gen(tva), reservationGen: vad === 'saknas' ? null : sparad.gen },
    ]);
    const lage = await bord.lage();
    assert.deepEqual([lage.phase, lage.roundId], ['bets', null]);
    assert.ok(!bord.kedjetyper().some((typ) => typ === 'round.started' || typ.startsWith('engine.')), 'inget har hänt i spelet');
    assert.deepEqual(pengar(), fore, 'inget har hänt i plånboken');
    // Samma generationer: händelsen kommer inte tillbaka, och ett eget försök skriver inget.
    for (let i = 0; i < 5; i++) {
      bord.tid += 1000;
      assert.deepEqual(await kommer(bord), []);
    }
    bord.starta();
    assert.deepEqual(await kommer(bord), [], 'en omstart läser samma stopp');
    const tvingad = await bord.koordinator.tick({
      tickId: `${stoppad.tickId}:retry:1`, roomId: BORD, kind: 'window.close', scheduledAt: lage.deadline!, baseTickId: stoppad.tickId, retry: 1,
      blockedPlayers: [tva],
    });
    assert.equal(tvingad.outcome, 'not_due');
    assert.equal(bord.kontroll.ticks().length, 1);
    // Reservationen är tillbaka med en ny generation: ett försök, och det lyckas.
    bord.kontroll.mutateReservations(tillbaka(sparad));
    assert.deepEqual((await kommer(bord)).map(({ tickId }) => tickId), [`${stoppad.tickId}:retry:1`]);
    assert.deepEqual((await bord.tomKlockan()).map((u) => [u.tickId, u.outcome]), [[`${stoppad.tickId}:retry:1`, 'applied']]);
    assert.equal((await bord.lage()).phase, 'round');
    assert.equal(antal(bord, 'stake'), 2);
    assert.equal(bord.kontroll.balance(tva), 90_000);
    assert.equal(bord.kontroll.ticks().filter(({ kind }) => kind === 'window.close').length, 2);
  });
}

test('ett fel i driften när fönstret stängs rullar tillbaka allt och skriver inget stopp', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 2500);
  bord.tid = (await bord.lage()).deadline!;
  const fore = await bord.helaLagret(), lage = await bord.lage();
  const [handelse] = await kommer(bord);
  bord.kontroll.failOnce('wallet.reservation');
  await assert.rejects(bord.koordinator.tick(handelse!), /Provets fel: wallet\.reservation/);
  assert.deepEqual(await bord.helaLagret(), fore);
  assert.equal(bord.kontroll.ticks().length, 0);
  assert.deepEqual(await bord.lage(), lage);
  const [igen] = await kommer(bord);
  assert.equal(igen!.tickId, handelse!.tickId, 'samma händelse kommer tillbaka');
  assert.equal((await bord.koordinator.tick(igen!)).outcome, 'applied');
});

// Försäkringen ----------------------------------------------------------------------------------------------------

test('ett ja till försäkring är bindande genom paus och avsked, och dras när fasen är slut', async () => {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 1000], [tva, 4, 1000]], ['8', '9', 'A', '8', '9', '5']);
  assert.equal((await bord.lage()).me.insuranceDue, true);
  await bord.forsakra(ett, true);
  assert.equal((await bord.lage()).me.available, 98_500);
  await bord.skicka(ett, 'pause');
  await bord.skicka(ett, 'leave', { memberGen: (await bord.lage()).me.memberGen });
  assert.equal(bord.kontroll.reservations().filter(({ kind }) => kind === 'insurance').length, 1, 'jaet står kvar');
  bord.tid = (await bord.lage()).actionDeadline!;
  const forst = (await korKlockan(bord))[0]!;
  assert.equal(forst.kind, 'insurance.timeout');
  assert.deepEqual(bord.kontroll.ledger().filter(({ slag }) => slag === 'insurance').map((r) => [r.spelarId, r.belopp]), [[ett, -500]]);
  assert.equal(bord.kontroll.reservations().length, 0);
});

/** Den ena har tagit försäkring på plats 3 och den andra har inte svarat. Dealern visar ett ess. */
async function forsakringsrunda() {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 1000], [tva, 4, 1000]], ['8', '9', 'A', '8', '9', '5']);
  await bord.forsakra(ett, true);
  const id = `${BORD}:${(await bord.lage()).roundId}:${ett}:insurance`;
  assert.equal(reservationen(bord, id)!.amount, 500);
  const effekter = () => ({
    ledger: bord.kontroll.ledger(), saldon: [ett, tva].map(bord.kontroll.balance), utkorg: bord.kontroll.outbox(),
    kort: bord.kedjetyper().filter((typ) => typ === 'engine.insurance').length,
  });
  return { bord, id, effekter };
}
/** Det sista svaret, ett nej, faller helt. Den andras ja och dess reservation står kvar. */
async function sistaSvaretNekas(bord: Provbord, id: string): Promise<void> {
  const kvitton = bord.kontroll.receipts(), reservation = reservationen(bord, id);
  await nekas(bord.forsakra(tva, false), 'INSURANCE_NOT_FUNDED');
  assert.deepEqual(bord.kontroll.receipts(), kvitton, 'det sista svaret har inget kvitto');
  assert.equal((await bord.lage(tva)).me.insuranceDue, true, 'den som nekades får svara igen');
  assert.equal((await bord.lage(ett)).me.insuranceDue, false, 'jaet gäller');
  assert.deepEqual(reservationen(bord, id), reservation);
}

for (const [vad, andra] of [['saknas', borta], ['är för liten', medBelopp(200)], ['är för stor', medBelopp(700)]] as const) {
  test(`försäkringens reservation ${vad}: det sista svaret nekas, klockan stoppar utan effekt, och fasen avgörs en gång`, async () => {
    const { bord, id, effekter } = await forsakringsrunda();
    const sparad = reservationen(bord, id)!;
    bord.kontroll.mutateReservations((rader) => andra(rader, id));
    await sistaSvaretNekas(bord, id);
    bord.tid = (await bord.lage()).actionDeadline!;
    const fore = effekter(), lagret = await bord.helaLagret(), lage = await bord.lage();
    // Först ett fel i driften: allt rullas tillbaka och samma händelse är kvar.
    const [handelse] = await kommer(bord);
    assert.equal(handelse!.kind, 'insurance.timeout');
    bord.kontroll.failOnce('wallet.reservation');
    await assert.rejects(bord.koordinator.tick(handelse!), /Provets fel: wallet\.reservation/);
    assert.deepEqual(await bord.helaLagret(), lagret);
    assert.deepEqual(await bord.lage(), lage);
    const klockan = await korKlockan(bord), stoppad = klockan[0]!;
    assert.equal(klockan.length, 1);
    assert.deepEqual([stoppad.tickId, stoppad.outcome, stoppad.result], [handelse!.tickId, 'blocked', { waitingOn: ett }]);
    assert.deepEqual(stoppad.blockedOn, [
      { playerId: ett, reservationId: id, walletGen: await bord.lager.read.gen(ett), reservationGen: vad === 'saknas' ? null : sparad.gen },
    ]);
    assert.deepEqual(innehall(bord.kontroll.audit().at(-1)), { tickId: stoppad.tickId, kind: 'insurance.timeout', outcome: 'blocked' });
    assert.deepEqual(effekter(), fore, 'inget har hänt i spelet eller plånboken');
    const stannat = await bord.lage();
    assert.deepEqual([stannat.round!.phase, stannat.me.insuranceDue], ['insurance', false]);
    assert.equal((await bord.lage(tva)).me.insuranceDue, true, 'klockans nej åt den andra rullades också tillbaka');
    for (let i = 0; i < 5; i++) {
      bord.tid += 1000;
      assert.deepEqual(await kommer(bord), []);
    }
    bord.starta();
    assert.deepEqual(await kommer(bord), [], 'en omstart läser samma stopp');
    const tvingad = await bord.koordinator.tick({ ...handelse!, tickId: `${handelse!.tickId}:retry:1`, baseTickId: handelse!.tickId, retry: 1, blockedPlayers: [ett] });
    assert.equal(tvingad.outcome, 'not_due');
    assert.equal(bord.kontroll.ticks().length, 1);
    bord.kontroll.mutateReservations(tillbaka(sparad));
    assert.deepEqual((await bord.tomKlockan()).map((u) => [u.tickId, u.outcome]), [[`${handelse!.tickId}:retry:1`, 'applied']]);
    assert.deepEqual(bord.kontroll.ledger().filter(({ slag }) => slag === 'insurance').map((r) => [r.spelarId, r.belopp]), [[ett, -500]]);
    assert.equal(bord.kedjetyper().filter((typ) => typ === 'engine.insurance').length, 1);
    assert.notEqual((await bord.lage()).round!.phase, 'insurance');
    assert.equal(bord.kontroll.ticks().filter(({ kind }) => kind === 'insurance.timeout').length, 2);
  });
}

test('försäkringen går inte att dra: jaet överlever ett nekat sista svar, paus och avsked, och väntar på plånboken', async () => {
  const { bord, id, effekter } = await forsakringsrunda();
  const reservation = reservationen(bord, id)!;
  bord.kontroll.uncoveredDebit(ett, 99_000); // reservationen står kvar, men saldot täcker den inte längre
  await bord.skicka(ett, 'pause');
  await bord.skicka(ett, 'leave', { memberGen: (await bord.lage()).me.memberGen });
  await sistaSvaretNekas(bord, id);
  bord.tid = (await bord.lage()).actionDeadline!;
  const fore = effekter();
  const klockan = await korKlockan(bord), stoppad = klockan[0]!;
  assert.equal(klockan.length, 1);
  assert.deepEqual([stoppad.kind, stoppad.outcome], ['insurance.timeout', 'blocked']);
  assert.deepEqual(stoppad.blockedOn, [{ playerId: ett, reservationId: id, walletGen: await bord.lager.read.gen(ett), reservationGen: reservation.gen }]);
  assert.deepEqual(effekter(), fore, 'det som hann dras är tillbaka');
  assert.deepEqual(reservationen(bord, id), reservation);
  assert.deepEqual(await bord.tomKlockan(), []);
  bord.starta();
  bord.tid += 5000;
  assert.deepEqual(await bord.tomKlockan(), [], 'ingen slinga efter en omstart');
  bord.kontroll.fund(ett, 1000); // en annan skrivare: en ny generation för plånboken
  assert.deepEqual((await bord.tomKlockan()).map((u) => [u.tickId, u.outcome]), [[`${stoppad.tickId}:retry:1`, 'applied']]);
  assert.deepEqual(bord.kontroll.ledger().filter(({ slag }) => slag === 'insurance').map((r) => [r.spelarId, r.belopp]), [[ett, -500]]);
  assert.equal(bord.kontroll.balance(ett), 500);
  assert.equal(reservationen(bord, id), undefined);
});

// Paus ------------------------------------------------------------------------------------------------------------

test('en pausad spelare får tacka nej till försäkring och stanna, men inte ta den, ta kort eller dubbla', async () => {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 1000]], ['8', 'A', '8', '5']);
  await bord.skicka(ett, 'pause');
  await nekas(bord.forsakra(ett, true), 'PAUSED');
  assert.equal((await bord.lage()).me.insuranceDue, true);
  await bord.forsakra(ett, false);
  await nekas(bord.gor(ett, 'hit'), 'PAUSED');
  await nekas(bord.gor(ett, 'double'), 'PAUSED');
  await bord.gor(ett, 'stand');
  const { phase, me } = await bord.spelaKlart();
  assert.equal(phase, 'settled');
  assert.equal(bord.kontroll.balance(ett), 99_000 + me.lastSettlement!.ater);
});

test('paus gäller genast vid varje bord, kan inte vara inaktuell, förlängs inte av en upprepning, och ett nytt bord räknas med', async () => {
  const bord = nyttBord({ bord: flera(BORD, LOUNGE, TREDJE) });
  const lounge = { bordId: LOUNGE };
  await bord.anslut(ett, [3]);
  await bord.anslut(ett, [1], lounge);
  await bord.satsa(ett, 3, 10_000);
  await bord.satsa(ett, 1, 20_000, lounge);
  assert.equal((await bord.lage()).me.available, 70_000);
  // Spelaren sätter sig vid ett tredje bord mellan låsplanens läsning och låset.
  const kor = bord.lager.runLocked;
  bord.lager.runLocked = (async (...arg: Parameters<typeof kor>) => {
    bord.lager.runLocked = kor;
    await bord.anslut(ett, [5], { bordId: TREDJE });
    return kor(...arg);
  }) as typeof kor;
  const start = bord.tid;
  const p1 = { commandId: kommandoId(92_001) };
  const paus = (await bord.skicka(ett, 'pause', { memberGen: 99 }, p1)).result as { rooms: string[]; pausedUntil: number };
  assert.deepEqual(paus.rooms, [BORD, LOUNGE, TREDJE], 'den nya låsplanen har det nya bordet');
  assert.equal(bord.kontroll.stats.lockRetries, 1);
  assert.equal(paus.pausedUntil, start + 86_400_000);
  assert.equal((await bord.lage()).me.available, 100_000, 'insatsernas reservationer är släppta vid varje bord');
  assert.equal((await bord.lage(ett, lounge)).bets[1]!.main, 0);
  assert.equal(bord.kedjetyper().filter((typ) => typ === 'player.pause').length, 3);
  bord.tid += 3_600_000;
  const igen = await bord.skicka(ett, 'pause', { memberGen: 99 }, p1);
  assert.equal(igen.replay, true);
  assert.equal(igen.snapshot.me.pausedUntil, start + 86_400_000, 'en upprepning förlänger inte');
  const andra = (await bord.skicka(ett, 'pause', {}, lounge)).result as { pausedUntil: number };
  assert.equal(andra.pausedUntil, bord.tid + 86_400_000, 'en ny paus är den längsta av de två');
  await nekas(bord.anslut(ett, [6]), 'PAUSED');
});

test('pausen tar bort fönstrets tid när ingen insats är kvar, men aldrig medan en annans insats ligger', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(tva, 4, 1000);
  const deadline = (await bord.lage()).deadline!, tidenAttSatsa = deadline - bord.tid;
  await bord.skicka(ett, 'pause');
  assert.equal((await bord.lage()).deadline, deadline, 'den andra har kvar sin insats och sin tid');
  await bord.skicka(tva, 'pause');
  assert.equal((await bord.lage()).deadline, null);
  bord.tid = deadline;
  assert.deepEqual(await kommer(bord), [], 'inget fönster att stänga');
  await bord.anslut(tre, [5]);
  await bord.satsa(tre, 5, 1000);
  assert.equal((await bord.lage(tre)).deadline, deadline + tidenAttSatsa, 'nästa insats i samma fönster får hela sin tid');
});

test('pausen tömmer ångra: ingen insats från före pausen går att få tillbaka', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(ett, 3, 500);
  const { windowId } = await bord.lage();
  const { pausedUntil } = (await bord.skicka(ett, 'pause')).result as { pausedUntil: number };
  bord.tid = pausedUntil; // klockan körs inte, så platsen och fönstret är desamma när pausen är slut
  await bord.koordinator.seen(BORD, ett);
  const { snapshot, result } = await bord.skicka(ett, 'undo', { windowId });
  assert.deepEqual([snapshot.bets[3]!.main, (result as { reserved: number }).reserved, snapshot.me.available], [0, 0, 100_000]);
});

// Utkorgen --------------------------------------------------------------------------------------------------------

test('utkorgen: ett fel i leveransen ändrar inget utfall och drar inget igen, och omsändningen har samma id och version', async () => {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 2500], [tva, 4, 2500]], ['10', '10', '9', '10', '10', '7']);
  const { round } = await bord.lage(), ledger = bord.kontroll.ledger();
  const fallna: string[] = [];
  const fel = await bord.koordinator.deliverOutbox(async () => { throw new Error('mottagaren är nere'); }, { onRoomError: (bordId) => void fallna.push(bordId) });
  assert.deepEqual([fel.failed, fallna], [1, [BORD]]);
  assert.deepEqual([(await bord.lage()).round, bord.kontroll.ledger()], [round, ledger]);
  // Avbrott efter commit och efter sändningen, före kvittensen: en omstart skickar samma rad igen.
  const [vantar] = await bord.lager.outbox.pending();
  bord.starta();
  const sedda: [string, number][] = [];
  const ok = await bord.koordinator.deliverOutbox(async ({ talkId, ver }) => {
    sedda.push([talkId, ver]);
    return 'applied';
  });
  assert.deepEqual(sedda, [[vantar!.talkId, vantar!.ver]]);
  assert.equal(ok.delivered, 1);
  assert.deepEqual(bord.kontroll.ledger(), ledger, 'ingen andra dragning');
  // Två nyare planer. När den nyaste är levererad skickas den äldre aldrig.
  await bord.gor(await iTur(bord), 'stand');
  await bord.gor(await iTur(bord), 'stand');
  const rader = await bord.lager.outbox.pending();
  assert.deepEqual(rader.map(({ ver }) => ver), [vantar!.ver + 1, vantar!.ver + 2]);
  await bord.lager.outbox.ack(rader[1]!, 'delivered');
  const inga = await bord.koordinator.deliverOutbox(async () => assert.fail('en äldre plan får inte skickas'));
  assert.deepEqual(inga, { delivered: 0, superseded: 1, failed: 0 });
  assert.equal(bord.kontroll.outbox().find(({ ver }) => ver === rader[0]!.ver)!.status, 'superseded');
});

test('utkorgen: samtidiga och försenade leveranser visar aldrig en äldre plan efter en nyare', async () => {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 2500]], ['10', '9', '10', '7']);
  // Ett nät som provet styr: varje sändning väntar tills provet låter den komma fram, eller falla.
  const grind = skapaVisningsgrind(), visade: number[] = [];
  const vantande: { ver: number; fram: () => void; fall: () => void }[] = [];
  const mottag = ({ roomId, ver }: Utkorgsrad) => new Promise<'applied' | 'stale'>((klar, avvisa) => vantande.push({
    ver,
    fram: () => {
      const svar = grind.ta({ roomId, ver });
      if (svar === 'ny') visade.push(ver);
      klar(svar === 'gammal' ? 'stale' : 'applied');
    },
    fall: () => avvisa(new Error('anslutningen bröts')),
  }));
  const tills = async (n: number): Promise<void> => {
    for (let i = 0; i < 1000 && vantande.length < n; i++) await new Promise((r) => setImmediate(r));
    assert.equal(vantande.length, n);
  };
  const a = bord.koordinator.deliverOutbox(mottag); // A skickar version 1 och fastnar
  await tills(1);
  const v1 = vantande[0]!.ver;
  await bord.gor(ett, 'stand'); // en nyare plan sparas under tiden
  const b = bord.koordinator.deliverOutbox(mottag); // B ser också version 1
  await tills(2);
  assert.equal(vantande[1]!.ver, v1);
  vantande[1]!.fall();
  await tills(3);
  assert.equal(vantande[2]!.ver, v1 + 1);
  vantande[2]!.fram(); // B:s version 2 kommer fram först
  const svarB = await b;
  vantande[0]!.fram(); // och A:s version 1 efter den
  const svarA = await a;
  assert.deepEqual(visade, [v1 + 1], 'version 1 visas aldrig efter version 2');
  assert.equal(grind.senast(BORD), v1 + 1);
  assert.deepEqual(svarB, { delivered: 1, superseded: 0, failed: 1 });
  assert.deepEqual(svarA, { delivered: 0, superseded: 1, failed: 0 });
  assert.deepEqual(bord.kontroll.outbox().map(({ ver, status }) => [ver, status]), [[v1, 'superseded'], [v1 + 1, 'delivered']]);
  // En kvittens som tappades: samma version igen visas inte två gånger men räknas som levererad.
  assert.equal(grind.ta({ roomId: BORD, ver: v1 + 1 }), 'samma');
  // Ett svar utanför kontraktet är en misslyckad leverans och aldrig en kvittens.
  await bord.spelaKlart();
  await bord.nasta(ett);
  await bord.satsa(ett, 3, 2500);
  await bord.klar(ett);
  const ogiltig = await bord.koordinator.deliverOutbox((async () => undefined) as never);
  assert.ok(ogiltig.failed > 0 && ogiltig.delivered === 0);
});

// Platserna och medlemskapet --------------------------------------------------------------------------------------

test('frånvaron bär spelaren: två som försvinner samtidigt släpps båda', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]); // samma tid, samma generation och sist sedda samtidigt
  bord.tid = 100_000 + 120_000;
  // Båda har också suttit 90 s utan att satsa. Var och en har sin egen händelse för det, som då finner honom borta.
  const iTurNu = (await kommer(bord)).filter(({ kind }) => kind === 'seat.release');
  assert.equal(new Set(iTurNu.map(({ tickId }) => tickId)).size, 2);
  assert.deepEqual((await korKlockan(bord)).map((u) => [u.kind, u.outcome]),
    [['seat.release', 'applied'], ['seat.idle', 'superseded'], ['seat.release', 'applied'], ['seat.idle', 'superseded']]);
  const { owners } = await bord.lage();
  assert.deepEqual([owners[3], owners[4]], [null, null]);
  for (const vem of [ett, tva]) assert.equal((await bord.lage(vem)).me.active, false, vem);
  // Ankaret går bara att läsa på ett sätt, vad spelarens id än innehåller.
  const id = (...delar: (string | number)[]): string => tickIdOf({ roomId: BORD, kind: 'seat.release', anchor: tickAnchor(delar), scheduledAt: 5 });
  assert.notEqual(id('absent', 'a,b', 1), id('absent', 'a', 'b,1'));
  assert.notEqual(id('absent', 'a:1', 2), id('absent', 'a', '1:2'));
});

test('nästa runda efter avräkningen släpper den som väntar på att få lämna, före klockans egen händelse', async () => {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 2500], [tva, 4, 2500]], ['10', '10', '9', '10', '10', '7']);
  const a = await iTur(bord), b = a === ett ? tva : ett, platsA = a === ett ? 3 : 4, platsB = 7 - platsA;
  await bord.gor(a, 'stand');
  await bord.skicka(a, 'leave', { memberGen: (await bord.lage(a)).me.memberGen });
  assert.ok((await bord.lage()).players.find(({ id }) => id === a)!.leaving);
  assert.equal(await iTur(bord), b);
  await bord.gor(b, 'stand');
  bord.tid = (await bord.lage()).plan!.endAt;
  assert.equal((await bord.koordinator.tick(await handelsen(bord, 'round.settle'))).outcome, 'applied');
  const avraknad = await bord.lage(b);
  assert.equal(avraknad.phase, 'settled');
  assert.equal((await handelsen(bord, 'seat.release')).playerId, a, 'platssläppet är i tur men inte kört');
  await bord.skicka(b, 'next', { roundId: avraknad.roundId });
  const efter = await bord.lage(a);
  assert.deepEqual([efter.phase, efter.owners[platsA], efter.owners[platsB]], ['bets', null, b]);
  assert.deepEqual([efter.me.active, efter.me.memberGen], [false, 2]);
  assert.deepEqual(efter.players.map(({ id }) => id), [b]);
  assert.ok(efter.me.lastSettlement, 'den som gick har kvar sitt kvitto');
  assert.ok((await korKlockan(bord)).every((u) => u.outcome !== 'applied' || u.kind !== 'seat.release'), 'inget är kvar att släppa');
  await bord.satsa(b, platsB, 2500);
  assert.equal((await bord.lage(b)).bets[platsB]!.main, 2500, 'bordet fungerar vidare');
});

test('ta bort insatsen drar tillbaka klar och släpper den egna reservationen efter en nekad dragning, också efter tiden', async () => {
  const bord = nyttBord({ spelare: saldon(10_000, ett, tva) });
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 10_000);
  await bord.satsa(tva, 4, 10_000);
  bord.kontroll.uncoveredDebit(tva, 5000);
  assert.equal(((await bord.klar(ett)).result as { started: boolean }).started, false);
  const { result, snapshot } = await bord.klar(tva);
  assert.deepEqual([(result as { started: boolean }).started, (result as { waitingOn: string }).waitingOn], [false, tva]);
  const arKlar = (lage: typeof snapshot): boolean => lage.players.find(({ id }) => id === tva)!.ready;
  assert.equal(arKlar(snapshot), true, 'klar står kvar efter den nekade dragningen');
  const { windowId } = snapshot;
  bord.tid = snapshot.deadline!;
  const stoppad = (await korKlockan(bord))[0]!;
  assert.deepEqual([stoppad.kind, stoppad.outcome], ['window.close', 'blocked']);
  await nekas(bord.skicka(tva, 'bet', { seat: 4, field: 'main', chip: 500, windowId }), 'BETTING_CLOSED');
  await nekas(bord.skicka(tva, 'undo', { windowId }), 'BETTING_CLOSED');
  const borttagen = await bord.skicka(tva, 'clear', { windowId });
  assert.equal((borttagen.result as { reserved: number }).reserved, 0);
  assert.equal(arKlar(borttagen.snapshot), false);
  assert.deepEqual([borttagen.snapshot.bets[4]!.main, borttagen.snapshot.me.available], [0, 5000]);
  assert.ok(!bord.kontroll.reservations().some(({ playerId }) => playerId === tva), 'den egna reservationen är släppt');
  const [igen] = await bord.tomKlockan();
  assert.deepEqual([igen!.tickId, igen!.outcome], [`${stoppad.tickId}:retry:1`, 'applied']);
  const { phase, round } = await bord.lage();
  assert.equal(phase, 'round');
  assert.deepEqual(round!.hands.map(({ box }) => box), [3]);
  assert.deepEqual([bord.kontroll.balance(ett), bord.kontroll.balance(tva)], [0, 5000]);
});

test('att sätta sig jämför medlemskapets generation med den sparade, också vid ett sent första kommando efter ett avsked', async () => {
  const bord = nyttBord();
  await nekas(bord.skicka(tva, 'join', { seats: [6], seatGens: { 6: 0 } }), 'STALE_COMMAND'); // saknas, den sparade är 0
  await bord.skicka(tva, 'join', { seats: [6], seatGens: { 6: 0 }, memberGen: 0 });
  await bord.anslut(ett, [3]);
  await bord.skicka(ett, 'leave', { memberGen: 1 });
  const { active, memberGen } = (await bord.lage(ett)).me;
  assert.deepEqual([active, memberGen], [false, 2]);
  assert.equal((await bord.lage()).seatGen[5], 0, 'plats 5 har aldrig använts');
  const falt = { seats: [5], seatGens: { 5: 0 } };
  await nekas(bord.skicka(ett, 'join', falt), 'STALE_COMMAND');
  await nekas(bord.skicka(ett, 'join', { ...falt, memberGen: 1 }), 'STALE_COMMAND');
  const ok = await bord.skicka(ett, 'join', { ...falt, memberGen: 2 });
  assert.equal((ok.result as { memberGen: number }).memberGen, 3);
  assert.deepEqual(ok.snapshot.me.seats, [5]);
});

// Plånboken -------------------------------------------------------------------------------------------------------

test('nyckeln i ledgern gäller per bord: samma commandId vid två bord ger två rader, och en upprepning ingen', async () => {
  const bord = nyttBord({ bord: flera(BORD, LOUNGE) });
  await bord.anslut(ett, [3]);
  await bord.anslut(ett, [3], { bordId: LOUNGE });
  const samma = { commandId: kommandoId(93_001) };
  await bord.skicka(ett, 'refill', {}, samma);
  await bord.skicka(ett, 'refill', {}, { ...samma, bordId: LOUNGE });
  await bord.skicka(ett, 'refill', {}, samma);
  const rader = bord.kontroll.ledger().filter(({ slag }) => slag === 'refill');
  assert.equal(rader.length, 2);
  assert.notEqual(rader[0]!.key, rader[1]!.key);
  assert.equal(bord.kontroll.balance(ett), 300_000);
});

test('påfyllning på ett spärrat konto är bordets nej och skriver inget, men ett fel i driften kommer ut som det är', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  bord.kontroll.sattStatus(ett, 'blocked');
  const r1 = { commandId: kommandoId(94_001) };
  const fore = await bord.helaLagret(), lage = await bord.lage();
  // Som varje nekat kommando har det inget kvitto, så samma id nekas likadant en gång till.
  for (let i = 0; i < 2; i++) {
    await nekas(bord.skicka(ett, 'refill', {}, r1), 'REFILL_REFUSED');
    assert.deepEqual([await bord.helaLagret(), await bord.lage()], [fore, lage]);
  }
  bord.kontroll.sattStatus(ett, 'active');
  bord.kontroll.failOnce('wallet.credit');
  await assert.rejects(bord.skicka(ett, 'refill', {}, r1), (fel: Error) => !(fel instanceof TableError) && /Provets fel: wallet\.credit/.test(fel.message));
  assert.deepEqual(await bord.helaLagret(), fore);
  assert.equal((await bord.skicka(ett, 'refill', {}, r1)).replay, false);
  assert.equal(bord.kontroll.balance(ett), 200_000);
});

test('reservationer vid två bord och en annan skrivare; ett helt reserverat saldo startar ändå', async () => {
  const bord = nyttBord({ bord: flera(BORD, LOUNGE), spelare: saldon(10_000, ett) });
  await bord.anslut(ett, [3]);
  await bord.anslut(ett, [3], { bordId: LOUNGE });
  await bord.satsa(ett, 3, 10_000);
  assert.equal((await bord.lage()).me.available, 0);
  assert.throws(() => bord.kontroll.otherWriterDebit(ett, 100), /reserverade/, 'en annan skrivare får inte ta av reservationen');
  await nekas(bord.satsa(ett, 3, 500, { bordId: LOUNGE }), 'INSUFFICIENT_BALANCE');
  assert.equal(((await bord.klar(ett)).result as { started: boolean }).started, true);
  assert.equal(bord.kontroll.balance(ett), 0);
  assert.equal((await bord.lage()).me.available, 0);
});

test('en plats som delas till fyra händer: en dragning per delning och en avräkning med rätt summa', async () => {
  const bord = nyttBord();
  await runda(bord, [[ett, 3, 1000]], ['8', '6', '8', '10', '8', '9', '10', '8', 'A', '8', '2']);
  await bord.gor(ett, 'split');
  await bord.gor(ett, 'stand'); // hand 2 är klar, och turen går till hand 1 som är ett par igen
  await bord.gor(ett, 'split');
  await bord.gor(ett, 'split');
  const { round, roundId, turnSeq } = await bord.lage();
  // Den nya handen läggs direkt efter den som delades och får platsens nästa nummer.
  assert.deepEqual(round!.hands.map(({ handNr, cards }) => [handNr, cards.map(({ r }) => r).join(' ')]), [[1, '8 10'], [3, '8 A'], [4, '8 8'], [2, '8 9']]);
  assert.equal(round!.hands[round!.active]!.handNr, 4);
  const rorelser = [['stake', -1000], ['split', -1000], ['split', -1000], ['split', -1000]];
  const dragna = () => bord.kontroll.ledger().map(({ slag, belopp }) => [slag, belopp]);
  bord.tidigast((await bord.lage()).plan!.turnAt);
  await nekas(bord.skicka(ett, 'act', { roundId, turnSeq, box: 3, handIndex: round!.active, action: 'split' }), 'ILLEGAL_ACTION');
  assert.deepEqual(dragna(), rorelser, 'en femte hand finns inte, och inget dras för den');
  assert.equal(new Set(bord.kontroll.ledger().map(({ key }) => key)).size, 4);
  const { me } = await bord.spelaKlart();
  // Dealern har 18: lika mot 18, vinst för 19 och förlust för 16 och 17.
  assert.deepEqual(bord.kontroll.settlements().map(({ spelarId, insats, ater }) => [spelarId, insats, ater]), [[ett, 4000, 3000]]);
  assert.deepEqual([me.lastSettlement!.insats, me.lastSettlement!.ater], [4000, 3000]);
  assert.deepEqual(dragna(), [...rorelser, ['payout', 3000]]);
  assert.equal(bord.kontroll.balance(ett), 100_000 - 4000 + 3000);
  await kedjanHaller(bord);
});

test('fyra händer med dubbling och sidoinsats, bredvid en annan spelare: en rad var med spelarens egen summa', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [2]);
  await bord.anslut(tva, [5]);
  await bord.satsa(ett, 2, 1000);
  await bord.satsa(ett, 2, 500, { field: 'pp' });
  await bord.satsa(tva, 5, 2500);
  // Plats 5 får sina kort först. Plats 2 får två åttor i olika färg, och efter tre delningar 8 3, 8 10, 8 9 och 8 10.
  bord.laggSko(['10', '8', '6', '10', '8', '10', '3', '8', '10', '8', '9', '10', '10', 'K']);
  await bord.klar(ett);
  await bord.klar(tva);
  await bord.gor(tva, 'stand');
  for (const action of ['split', 'split', 'split', 'stand', 'stand', 'stand', 'double'] as const) await bord.gor(ett, action);
  await bord.spelaKlart();
  // Dealern spricker på 26. Tre händer ger 2000 var, den dubblade 4000 och paret i två färger 6:1 på 500.
  assert.deepEqual(bord.kontroll.settlements().map(({ spelarId, insats, ater }) => [spelarId, insats, ater]), [[ett, 5500, 13_500], [tva, 2500, 5000]]);
  assert.deepEqual([antal(bord, 'split'), antal(bord, 'double'), antal(bord, 'payout')], [3, 1, 2]);
  for (const { spelarId, insats, ater } of bord.kontroll.settlements()) {
    const egna = bord.kontroll.ledger().filter((r) => r.spelarId === spelarId);
    assert.deepEqual([-insats, ater], [(n: number) => n < 0, (n: number) => n > 0].map((tecken) => egna.map((r) => r.belopp).filter(tecken).reduce((a, n) => a + n, 0)));
    assert.equal(bord.kontroll.balance(spelarId), 100_000 - insats + ater);
  }
  await kedjanHaller(bord);
});

test('svaret och kvittot säger aldrig något om en annan spelares pengar', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(tva, 4, 1000);
  bord.kontroll.uncoveredDebit(ett, 99_500);
  await bord.klar(ett);
  const nekad = await bord.klar(tva);
  assert.deepEqual(nekad.result, { op: 'ready', started: false, version: nekad.snapshot.version }, 'inte vem som saknar täckning');

  const startad = nyttBord();
  await runda(startad, [[ett, 3, 1000], [tva, 4, 1000]], ['10', '9', '10', '8', '9', '7']);
  const { roundId, version } = await startad.lage();
  const dragen = startad.kontroll.ledger().find(({ spelarId }) => spelarId === tva)!.ledgerId;
  const { seq: startedSeq } = raden(startad, 'round.started')!;
  assert.equal(antal(startad, 'stake'), 2);

  // Den första har sagt ja till försäkring. Den andra svarar sist, och hans svar drar den förstas insats.
  const { bord: forsakrad } = await forsakringsrunda();
  const sist = await forsakrad.forsakra(tva, false);
  assert.equal(antal(forsakrad, 'insurance'), 1);
  assert.deepEqual(sist.result, { op: 'insurance', resolved: { ledger: {} }, version: sist.snapshot.version });

  const sparade = [bord, startad, forsakrad].map(({ kontroll }) => kontroll.receipts().at(-1)!);
  assert.deepEqual(sparade.map(({ result }) => result), [
    nekad.result, { op: 'ready', started: true, roundId, ledger: { [tva]: dragen }, startedSeq, version }, sist.result,
  ]);
  assert.deepEqual(sparade.map(({ actorId }) => actorId), [tva, tva, tva]);
});

// Kedjan och versionen --------------------------------------------------------------------------------------------

test('kedjan bokför bara det som kommandot använder, och aldrig fri text från spelaren', async () => {
  const bord = nyttBord();
  const fritt = { action: ['a'], seat: { fritt: 'text' }, field: 'f'.repeat(5000), chip: 'c'.repeat(5000), take: 'ja' };
  const vantat: [string, Record<string, unknown>][] = [];
  /** Skickar kommandot med fri text i allt som det inte använder. */
  const skicka = async (op: Parameters<Provbord['skicka']>[1], falt: Record<string, unknown> = {}, bokfort: Record<string, unknown> = {}): Promise<void> => {
    await bord.skicka(ett, op, { ...fritt, ...falt, ...bokfort });
    vantat.push([`player.${op}`, { action: null, seat: null, field: null, chip: null, take: null, ...bokfort }]);
  };
  await skicka('join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } });
  const { windowId } = await bord.lage();
  await skicka('bet', { windowId }, { seat: 3, field: 'main', chip: 1000 });
  await skicka('undo', { windowId });
  await skicka('allSeats', { windowId }, { chip: 500 });
  await skicka('doubleBets', { windowId });
  await skicka('clear', { windowId });
  await skicka('refill');
  await skicka('bet', { windowId }, { seat: 3, field: 'main', chip: 1000 });
  bord.laggSko(['10', 'A', '9', '9']);
  await skicka('ready', { windowId });
  const { roundId, plan } = await bord.lage();
  bord.tidigast(plan!.turnAt);
  await skicka('insurance', { roundId, phase: 'insurance' }, { take: false });
  const { turnSeq, plan: tur } = await bord.lage();
  bord.tidigast(tur!.turnAt);
  await skicka('act', { roundId, turnSeq, box: 3, handIndex: 0 }, { action: 'stand' });
  await bord.spelaKlart();
  await skicka('next', { roundId });
  await skicka('repeat', { windowId: (await bord.lage()).windowId });
  await skicka('leave', { memberGen: 1 });

  const rader = bord.kontroll.audit().filter(({ type }) => type.startsWith('player.'));
  assert.deepEqual(rader.map((rad) => {
    const { playerId, commandId, ...falt } = innehall(rad);
    assert.deepEqual([playerId, typeof commandId], [ett, 'string']);
    return [rad.type, falt];
  }), vantat);
  // Ordningen ingår i radens hash.
  for (const rad of rader) assert.deepEqual(Object.keys(innehall(rad)), ['playerId', 'commandId', 'action', 'seat', 'field', 'chip', 'take']);
  await kedjanHaller(bord);
});

test('ett bord för en annan speltyp spelas aldrig med blackjackens regler', async () => {
  // Databasen tar emot fler speltyper än den här koden har.
  const annan = provversion({ spel: 'roulette' as never });
  const nekat = { name: 'SpelversionFel', kod: 'spel_ogiltigt' };
  assert.throws(() => regler(annan), nekat);
  const bord = nyttBord({ bord: [{ id: BORD, versioner: [annan] }] });
  const fore = await bord.helaLagret();
  await assert.rejects(bord.skicka(ett, 'join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } }), nekat);
  assert.deepEqual(await bord.helaLagret(), fore);
});

test('kedjan: ett fel vid en rad rullar tillbaka plånbok, ledger och kvitto, och samtidiga rader ger en kedja som går att pröva', async () => {
  const bord = nyttBord({ bord: flera(BORD, LOUNGE) });
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 2500);
  const fore = await bord.helaLagret();
  bord.kontroll.failOnce('audit.append', 2); // player.ready och round.started går bra, engine.start efter dragningen faller
  await assert.rejects(bord.klar(ett), /Provets fel: audit\.append/);
  assert.deepEqual(await bord.helaLagret(), fore);
  assert.equal(bord.kontroll.balance(ett), 100_000);
  assert.equal((await bord.lage()).phase, 'bets');
  await bord.anslut(tva, [2], { bordId: LOUNGE });
  await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? bord.satsa(tva, 2, 500, { bordId: LOUNGE }) : bord.satsa(ett, 3, 500))));
  const rader = bord.kontroll.audit();
  assert.deepEqual(rader.map(({ seq }) => seq), rader.map((_, i) => i + 1));
  assert.deepEqual(await bord.lager.audit.verifyChain(), { ok: true, head: { seq: rader.length, hash: rader.at(-1)!.hash } });
  assert.equal(verifyChain(rader.slice(4, 9), rader[3]!.hash).ok, true, 'en del av kedjan prövas från hashen före den');
  bord.kontroll.tamperAudit(4, (rad) => { rad.payload = '{"andrad":true}'; });
  assert.equal((await bord.lager.audit.verifyChain()).ok, false);
});

test('kedjans hash har samma fält i samma ordning som de rader som redan finns', () => {
  const rad = { room: BORD, roundId: null, at: 123, parent: 7, type: 'player.bet', payload: { playerId: 'p', chip: 500 } };
  const previous = 'ab'.repeat(32);
  const payload = JSON.stringify(rad.payload);
  const text = JSON.stringify({ room: rad.room, roundId: null, at: 123, parent: 7, type: 'player.bet', payload, previous });
  assert.deepEqual(chainRow(previous, rad), { payload, previousHash: previous, hash: createHash('sha256').update(text).digest('hex') });
  assert.notEqual(chainRow(GENESIS, rad).hash, chainRow(previous, rad).hash);
});

test('versionen är fryst i fönstret: en publicering gäller från nästa och ändrar aldrig en lagd insats', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 50_000);
  bord.kontroll.publish(BORD, { granser: { ...provversion().granser, maxMinor: 10_000, sidoMaxMinor: 10_000 } });
  await bord.satsa(ett, 3, 10_000);
  assert.equal((await bord.lage()).bets[3]!.main, 60_000, 'version 1 gäller fortfarande i fönstret');
  await bord.klar(ett);
  assert.equal(innehall(raden(bord, 'round.started')).configVersion, 1);
  await bord.spelaKlart();
  await bord.nasta(ett);
  assert.equal((await bord.lage()).configVersion, 2);
  await nekas(bord.satsa(ett, 3, 50_000), 'LIMITS');
});

test('koordinatorn läser ingen klocka, slump eller timer på egen hand', async (t) => {
  const otillaten = (): never => { throw new Error('omgivningen lästes'); };
  const bord = nyttBord();
  t.mock.method(Date, 'now', otillaten);
  t.mock.method(Math, 'random', otillaten);
  t.mock.method(globalThis, 'setInterval', otillaten);
  t.mock.method(globalThis, 'setTimeout', otillaten);
  try {
    await runda(bord, [[ett, 3, 2500]], ['10', '9', '10', '7']);
    await bord.gor(ett, 'stand');
    assert.equal((await bord.spelaKlart()).phase, 'settled');
  } finally {
    t.mock.restoreAll();
  }
});

test('dueTicks säger vilka versioner varje bord har, utan att det ändrar vad som är i tur', async () => {
  const bord = nyttBord({ bord: flera(BORD, LOUNGE) });
  await bord.anslut(ett, [0]);
  await bord.satsa(ett, 0, 500);
  await bord.anslut(tva, [1], { bordId: LOUNGE });
  const sedda = new Map<string, unknown>();
  const fore = await bord.lage();
  bord.tid = fore.deadline!;
  const utan = await kommer(bord);
  const med = await bord.koordinator.dueTicks(bord.tid, {
    observeRoom: (bordId, versioner) => {
      assert.ok(Object.isFrozen(versioner));
      sedda.set(bordId, versioner);
      if (bordId === LOUNGE) throw new Error('den som tittar på föll');
    },
  });
  assert.deepEqual(med, utan);
  assert.equal(utan.length, 1);
  const versionerna = ({ version, presentationVer, configVersion }: typeof fore) => ({ version, presentationVer, spelversion: configVersion });
  const lounge = await bord.lage(tva, { bordId: LOUNGE });
  assert.deepEqual([...sedda], [[BORD, versionerna(fore)], [LOUNGE, versionerna(lounge)]]);
  await bord.koordinator.tick(utan[0]!);
  const efter = await bord.lage();
  await bord.koordinator.dueTicks(bord.tid, { onRoomError: () => assert.fail('inget bord föll'), observeRoom: (bordId, versioner) => void sedda.set(bordId, versioner) });
  assert.deepEqual(sedda.get(BORD), versionerna(efter));
  assert.ok(efter.version > fore.version && efter.presentationVer > fore.presentationVer);
});
