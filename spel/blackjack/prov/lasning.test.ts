// Läget som en spelare får: bara läsning, bordets frysta version, medlemmar utan plats och kvittot efter rundan.
// Platserna och versionen prövas också mot databasen, i lasning-databas.test.ts. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ID } from '@scout/prov-fixtur';
import { provversion } from '@scout/prov-fixtur/bordslager';
import type { Bordslager, Klockhandelse, Spelversion } from '@scout/grund-spelbord/portar';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import type { Valor } from '../kontrakt/lage.ts';
import { skapaKoordinator, TABLE_CONTRACT } from '../spelbord/koordinator.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, kvittotal, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva, tre, fyra } = SPELARE;
const forbjudet = (): never => assert.fail('en läsning får inte skriva, slumpa eller läsa mer än den behöver');
const INGEN_SLUMP = new Proxy({}, { get: forbjudet }) as RandomPort;
/** Lagret utan en enda väg att skriva. */
const baraLasning = (lager: Bordslager, read: Partial<Bordslager['read']> = {}): Bordslager => ({
  ...lager, read: { ...lager.read, ...read }, runLocked: forbjudet, presence: { touch: forbjudet }, outbox: { ...lager.outbox, ack: forbjudet },
});
const allt = async (bord: Provbord) => ({
  lagret: await bord.helaLagret(), enheter: bord.kontroll.stats.units, narvaro: await bord.lager.read.presence(BORD, ett),
  paus: await bord.lager.read.pausedUntil(ett), gen: await bord.lager.read.gen(ett),
});
const tomtInsatsbord = () => Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 }));
const installningar = ({ version, sprak, granser, tider }: Spelversion) => ({
  configVersion: version, language: sprak, betMs: tider.insatsMs, actionMs: tider.beslutMs,
  limits: { min: granser.minMinor, max: granser.maxMinor, sideMax: granser.sidoMaxMinor }, chips: [...granser.markerMinor], refill: granser.pafyllningMinor,
});
const tillstand = async (bord: Provbord): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand;
const andra = (bord: Provbord, gor: (tillstand: Bordstillstand) => void): void => bord.kontroll.mutateRoom(BORD, (rad) => gor(rad as unknown as Bordstillstand));
const lamna = async (bord: Provbord, vem: string) => bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
const disponibelt = async (bord: Provbord, vem: string): Promise<number> => (await bord.lager.read.funds(vem)).available;
const kommer = (bord: Provbord): Promise<readonly Klockhandelse[]> => bord.koordinator.dueTicks(bord.tid, {});

// Läsningen -------------------------------------------------------------------------------------------------------

test('utan spelare, eller vid ett bord som inte finns, är ett oöppnat läge null utan fler läsningar', async () => {
  const { lager } = nyttBord();
  const koordinator = skapaKoordinator({
    store: baraLasning(lager, { room: forbjudet, version: forbjudet, funds: forbjudet, available: forbjudet, pausedUntil: forbjudet, members: forbjudet }),
    clock: forbjudet, random: INGEN_SLUMP,
  });
  assert.equal(await koordinator.snapshot(BORD, null), null);
  assert.equal(await koordinator.snapshot(BORD, null, { client: true }), null);
  assert.equal(await koordinator.snapshot(ID.bord.bOppet, ett), null);
});

test('ett oöppnat bord visas som tomt med spelarens saldo och paus, utan att något skrivs eller slumpas', async () => {
  const bord = nyttBord({ spelare: [{ id: ett, saldo: 50_000 }] });
  bord.kontroll.mutateReservations((rader) => rader.set('annat', { playerId: ett, roomId: ID.bord.bOppet, kind: 'stake', amount: 12_500, gen: '1' }));
  await bord.lager.runLocked({ rooms: [], players: [ett] }, 'klocka', (tx) => tx.pause.extend(ett, 200_000));
  const version = bord.kontroll.publish(BORD, { sprak: 'sv' });
  const fore = await allt(bord);
  const koordinator = skapaKoordinator({ store: baraLasning(bord.lager), clock: () => bord.tid, random: INGEN_SLUMP });
  const vantat = {
    contract: TABLE_CONTRACT, roomId: BORD, version: 0, configVersion: 2, windowId: 'unopened', phase: 'bets', roundId: null, turnSeq: 0,
    owners: Array(7).fill(null), seatGen: Array(7).fill(0), bets: tomtInsatsbord(), deadline: null, actionDeadline: null, plan: null, round: null,
    shoe: null, presentationVer: 0, players: [], serverNow: bord.tid,
    me: {
      id: ett, seats: [], memberGen: 0, active: false, available: 37_500, currency: 'SEK', pausedUntil: 200_000, insuranceDue: false, kanAngra: false,
      lastSettlement: null,
    },
    unopened: true, settings: installningar(version),
  };
  assert.deepEqual(await koordinator.snapshot(BORD, ett, { client: true }), vantat);
  assert.deepEqual(await koordinator.snapshot(BORD, ett), vantat);
  assert.deepEqual(await allt(bord), fore);
});

test('spelversionen läses som den aktuella eller med sitt nummer, och svaret är en egen kopia', async () => {
  const { lager, kontroll } = nyttBord();
  const forsta = provversion();
  const granser = { ...forsta.granser, minMinor: 200, maxMinor: 2000, sidoMaxMinor: 1000, markerMinor: [200, 2000] };
  kontroll.publish(BORD, { granser });
  const aktuell = await lager.read.version(BORD);
  assert.equal(aktuell.version, 2);
  (aktuell.granser.markerMinor as number[]).push(999);
  (aktuell.granser as { minMinor: number }).minMinor = 999;
  assert.deepEqual((await lager.read.version(BORD)).granser, granser);
  assert.deepEqual(await lager.read.version(BORD, 1), forsta);
  await assert.rejects(lager.read.version(BORD, 9), /Spelversionen finns inte/);
});

test('ett öppnat bord visar versionen som är fryst i fönstret, bara de utvalda inställningarna, och svaret är en egen kopia', async () => {
  // Mer än det som ska ut: aldrig speltypens id:n, scenen eller tiderna för visningen.
  const hemligt = { ...provversion(), hemligt: 'privat', granser: { ...provversion().granser, hemligt: 'privat' } };
  const bord = nyttBord({ bord: [{ id: BORD, versioner: [hemligt] }] });
  await bord.anslut(ett, [0]);
  const fore = await bord.lage();
  bord.kontroll.publish(BORD, { sprak: 'sv', granser: { ...provversion().granser, markerMinor: [1000], pafyllningMinor: 2500 } });
  const lage = await bord.lage();
  assert.equal(lage.unopened, false);
  assert.deepEqual(lage.settings, installningar(provversion()));
  assert.deepEqual(lage, fore);
  assert.ok(!JSON.stringify(lage).includes('privat'));
  (lage.settings.chips as number[]).push(999);
  lage.settings.limits.min = 999;
  assert.deepEqual((await bord.lage()).settings, installningar(provversion()));
  const lasare = skapaKoordinator({ store: baraLasning(bord.lager), clock: () => bord.tid, random: INGEN_SLUMP });
  assert.deepEqual(await lasare.snapshot(BORD, ett), fore);
});

test('klientens läge väljs bara av servern, aldrig av kommandot, också när kvittot svarar', async () => {
  for (const flagga of [undefined, false, 'true', true]) {
    const bord = nyttBord();
    await bord.anslut(tre, [0]); // blir av med sin tomma plats och är kvar vid bordet utan plats
    const kommando = { roomId: BORD, commandId: kommandoId(80_001), op: 'join', seats: [0], seatGens: { 0: 1 }, memberGen: 0, clientSnapshot: true };
    for (const upprepat of [false, true]) {
      const svar = await bord.koordinator.command({ actorId: ett, authority: null, clientSnapshot: flagga as boolean }, kommando);
      const { players, settings, unopened } = svar.snapshot as Awaited<ReturnType<Provbord['lage']>>;
      assert.equal(svar.replay, upprepat);
      assert.deepEqual(players.map(({ id }) => id), flagga === true ? [ett] : [tre, ett]);
      assert.deepEqual([settings, unopened], [installningar(provversion()), false], 'inställningarna finns i varje läge');
    }
  }
});

test('valutan visas bara för spelaren själv: vid ett oöppnat bord, vid bordet och efter en omstart', async () => {
  const bord = nyttBord({ spelare: [{ id: ett, saldo: 50_000 }, { id: tva, saldo: 80_000, valuta: 'EUR' }] });
  const fore = await allt(bord);
  const oppnat = await bord.lage(ett);
  assert.deepEqual([oppnat.unopened, oppnat.me.currency, oppnat.me.available], [true, 'SEK', 50_000]);
  assert.deepEqual(await allt(bord), fore);
  assert.equal((await bord.anslut(ett, [0])).snapshot.me.currency, 'SEK');
  const annan = await bord.lage(tva);
  assert.deepEqual([annan.me.currency, annan.me.available], ['EUR', 80_000]);
  assert.ok(annan.players.length > 0 && annan.players.every((spelare) => !Object.hasOwn(spelare, 'currency')));
  const omstartad = skapaKoordinator({ store: baraLasning(bord.lager), clock: () => bord.tid, random: INGEN_SLUMP });
  assert.equal(((await omstartad.snapshot(BORD, ett)) as typeof annan).me.currency, 'SEK');
});

/** Samma lager, där något sparas efter varje läsning: den som frågar en gång till ser ett senare ögonblick. */
function medSparat(lager: Bordslager, spara: () => Promise<unknown>) {
  const lasta: string[] = [];
  const efter = (namn: string, las: (...arg: never[]) => Promise<unknown>) => async (...arg: never[]): Promise<unknown> => {
    const svar = await las(...arg);
    lasta.push(namn);
    await spara();
    return svar;
  };
  const read = Object.fromEntries(Object.entries(lager.read).map(([namn, las]) => [namn, efter(namn, las)])) as unknown as Bordslager['read'];
  return { lager: { ...lager, read }, lasta };
}

test('ett läge bär insatserna, platserna och spelarens pengar ur samma ögonblick, också när bordet ändras under hela läsningen', async () => {
  const insatser = ({ bets }: Awaited<ReturnType<Provbord['lage']>>): number => bets.reduce((n, { main, pp, tp }) => n + main + pp + tp, 0);
  const fall: Record<string, (bord: Provbord) => () => Promise<unknown>> = {
    insatser: (bord) => () => bord.satsa(ett, 0, 500),
    // Släpper insatsen, och platsen är kvar.
    paus: (bord) => async () => (await bord.lager.read.pausedUntil(ett)) ?? bord.skicka(ett, 'pause'),
    // Släpper både insatsen och platsen.
    lamnar: (bord) => async () => (await bord.lage()).me.active && lamna(bord, ett),
  };
  for (const [namn, spara] of Object.entries(fall)) {
    const bord = nyttBord();
    await bord.anslut(ett, [0]);
    await bord.anslut(tva, [1]);
    await bord.satsa(ett, 0, 1000);
    const fore = await bord.lage();
    const { lager, lasta } = medSparat(bord.lager, spara(bord));
    const lasare = skapaKoordinator({ store: lager, clock: () => bord.tid, random: INGEN_SLUMP });
    for (let nr = 0; nr < 3; nr++) {
      lasta.length = 0;
      const lage = (await lasare.snapshot(BORD, ett)) as typeof fore;
      if (nr === 0) assert.deepEqual({ ...lage, players: null }, { ...fore, players: null }, `${namn}: läget före det som sparades under läsningen`);
      assert.equal(lage.me.available + insatser(lage), 100_000, `${namn}: insatserna och saldot hör ihop`);
      assert.equal(lage.me.seats.length > 0, lage.me.active, `${namn}: platserna och medlemskapet hör ihop`);
      if (lage.me.pausedUntil !== null) assert.equal(insatser(lage), 0, `${namn}: pausen och de släppta insatserna hör ihop`);
      assert.deepEqual(lasta.filter((en) => en !== 'presence'), ['lagesunderlag', 'version'], `${namn}: inget läses om, hur ofta bordet än ändras`);
    }
    const efter = await bord.lage();
    assert.notEqual(efter.version, fore.version, `${namn}: bordet ändrades under läsningen`);
    assert.equal(efter.me.available + insatser(efter), 100_000);
  }
});

// Platserna och medlemskapet: medlemskapet hänger inte på den sista tomma platsen -----------------------------------

test('en tagen tom plats tar inte medlemskapet: spelaren är kvar, överlever en omstart och satsar utan att sätta sig igen', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  const generation = (await bord.lage(ett)).me.memberGen;
  andra(bord, (rad) => void rad.ready.push(ett)); // ett gammalt tillstånd: klar utan insats
  await bord.anslut(tva, [3]);
  const { me, players } = await bord.lage(ett);
  assert.deepEqual([me.seats, me.memberGen, me.active], [[], generation, true]);
  assert.equal(players.find(({ id }) => id === ett)!.ready, false);
  await bord.satsa(ett, 3, 500);
  await nekas(bord.satsa(tva, 3, 500), 'NOT_YOUR_BOX');
  await nekas(bord.anslut(tva, [3]), 'SEAT_TAKEN');
  bord.starta();
  const utanPlats = await bord.lage(tva);
  assert.deepEqual([utanPlats.me.active, utanPlats.me.seats], [true, []]);
  assert.ok(utanPlats.players.some(({ id, seats }) => id === tva && seats.length === 0));
  await bord.satsa(tva, 4, 500);
  assert.deepEqual((await bord.lage(tva)).me.seats, [4]);
  await bord.anslut(tre, [6]);
  await bord.satsa(ett, 6, 500);
  await bord.anslut(fyra, [2]);
  const startad = async (vem: string): Promise<unknown> => ((await bord.klar(vem)).result as { started: boolean }).started;
  assert.equal(await startad(ett), false, 'den andra som har satsat måste också bli klar');
  assert.equal(await startad(tva), true, 'den som inte har satsat håller inte upp rundan, med eller utan tom plats');
  await lamna(bord, tre);
  assert.equal((await bord.lage(tre)).me.active, false, 'den som inte har en hand lämnar genast');
  await nekas(bord.satsa(tre, 5, 500), 'NOT_SEATED');
  assert.equal((await bord.spelaKlart()).phase, 'settled');
  const { lastSettlement } = await tillstand(bord);
  assert.deepEqual([ett, tva].map((vem) => lastSettlement[vem]!.hander.map(({ box }) => box).sort()), [[3, 6], [4]]);
  assert.equal((await bord.lage(tre)).me.active, false);
  for (const vem of [ett, tva, fyra]) await lamna(bord, vem);
  const tomt = await bord.lage(tre);
  assert.deepEqual([tomt.phase, tomt.owners], ['bets', Array(7).fill(null)]);
  await bord.anslut(tre, [2]);
  assert.equal((await bord.lage(tre)).me.active, true, 'det går att sätta sig vid det tomma bordet igen');
});

for (const satt of ['join', 'bet'] as const) {
  test(`den som tar en plats med ${satt} får aldrig tillbaka den förra ägarens insats genom att ångra`, async () => {
    const bord = nyttBord();
    await bord.anslut(ett, [0]);
    await bord.anslut(tva, [1]);
    await bord.satsa(ett, 0, 10_000);
    await bord.satsa(tva, 1, 500);
    const falt = { windowId: (await bord.lage()).windowId };
    await bord.skicka(ett, 'clear', falt);
    if (satt === 'join') await bord.anslut(tva, [0, 1]);
    await bord.satsa(tva, 0, 500);
    assert.deepEqual((await bord.lage(tva)).me.seats, [0, 1]);
    assert.equal(await disponibelt(bord, tva), 99_000);
    await bord.skicka(tva, 'undo', falt);
    assert.deepEqual((await bord.lage(tva)).bets.map(({ main }) => main), [0, 500, 0, 0, 0, 0, 0]);
    assert.equal(await disponibelt(bord, tva), 99_500);
    await bord.skicka(tva, 'undo', falt);
    assert.deepEqual((await bord.lage(tva)).bets, tomtInsatsbord());
    assert.equal(await disponibelt(bord, tva), 100_000, 'de egna insatserna går att ångra, utan någon annans pengar');
  });
}

test('en nekad insats på en tom plats rullar tillbaka ägare, generationer, medlemskap, klar, ångra och plånbok', async () => {
  const bord = nyttBord({ spelare: [{ id: ett, saldo: 1000 }, ...[tva, tre, fyra].map((id) => ({ id, saldo: 100_000 }))] });
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await bord.anslut(tre, [6]);
  await bord.anslut(fyra, [3]);
  const falt = { windowId: (await bord.lage()).windowId };
  await bord.satsa(fyra, 3, 10_000);
  await bord.satsa(ett, 0, 500);
  await bord.skicka(ett, 'clear', falt);
  await bord.skicka(fyra, 'clear', falt);
  await bord.satsa(tre, 6, 500);
  await bord.satsa(tva, 0, 500);
  await bord.klar(tre);
  andra(bord, (rad) => void rad.ready.push(fyra));
  const fore = await bord.helaLagret();
  await nekas(bord.satsa(ett, 3, 2500), 'INSUFFICIENT_BALANCE');
  assert.deepEqual(await bord.helaLagret(), fore);
  await bord.satsa(ett, 3, 500);
  assert.deepEqual((await bord.lage(ett)).me.seats, [3]);
  assert.equal((await bord.lage(fyra)).players.find(({ id }) => id === fyra)!.ready, false);
});

test('ett medlemskap utan plats varar så länge spelaren är uppkopplad, tar slut med frånvaron och bryr sig inte om gamla händelser', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [3]);
  await lamna(bord, tva);
  assert.deepEqual((await bord.lage()).owners, Array(7).fill(null));
  bord.tid += 100_000;
  await bord.koordinator.seen(BORD, ett);
  assert.deepEqual(await kommer(bord), [], 'klockan på 90 s gäller den som har en plats');
  bord.tid += 120_000;
  const [gammal] = await kommer(bord);
  assert.deepEqual([gammal!.playerId, gammal!.kind], [ett, 'seat.release']);
  await bord.koordinator.seen(BORD, ett);
  assert.equal((await bord.koordinator.tick(gammal!)).outcome, 'superseded', 'den som kom tillbaka är inte längre frånvarande');
  bord.tid += 120_000;
  const [iTur] = await kommer(bord);
  assert.equal((await bord.koordinator.tick(iTur!)).outcome, 'applied');
  assert.equal((await bord.lage()).me.active, false);
  await bord.anslut(ett, [0]);
  assert.equal((await bord.koordinator.tick(iTur!)).replay, true, 'den gamla generationens händelse når inte det nya medlemskapet');
  assert.equal((await bord.lage()).me.active, true);
  assert.deepEqual((await bord.lager.read.members(BORD, { activeOnly: true })).map(({ actorId }) => actorId), [ett]);
  assert.equal((await bord.lager.read.members(BORD)).length, 2, 'också de som har lämnat finns kvar med sin generation');
});

test('två vill satsa på samma tomma plats: en huvudinsats vinner, och en sidoinsats tar aldrig en plats', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await bord.anslut(tre, [3]);
  await nekas(bord.satsa(ett, 3, 500, { field: 'pp' }), 'NOT_YOUR_BOX');
  const svar = await Promise.allSettled([bord.satsa(ett, 3, 500), bord.satsa(tva, 3, 500)]);
  assert.deepEqual(svar.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
  assert.equal((svar.find((s) => s.status === 'rejected')!.reason as { code: string }).code, 'NOT_YOUR_BOX');
  const lage = await bord.lage(tre);
  assert.deepEqual([lage.bets[3]!.main, lage.me.active, lage.me.seats], [500, true, []]);
  assert.equal((await disponibelt(bord, ett)) + (await disponibelt(bord, tva)), 199_500);
  await lamna(bord, tre);
  bord.starta();
  assert.equal((await bord.lage(tre)).me.active, false);
});

test('också en ensam sidoinsats skyddar platsen från den som vill sätta sig eller satsa där', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [3]);
  // Ett gammalt tillstånd: ett kommando tar aldrig emot en sidoinsats utan huvudinsats.
  andra(bord, (rad) => { rad.bets[3]!.tp = 500; });
  await nekas(bord.anslut(ett, [0, 3]), 'SEAT_TAKEN');
  await nekas(bord.satsa(ett, 3, 500), 'NOT_YOUR_BOX');
  assert.equal((await bord.lage(tva)).bets[3]!.tp, 500);
});

// Läget efter kommandot -------------------------------------------------------------------------------------------

test('läsningen faller efter att kommandot är sparat: anropet faller, pengarna står kvar och samma id ger samma svar', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [0]);
  await bord.satsa(ett, 0, 1000);
  const falt = { windowId: (await bord.lage()).windowId }, id = { commandId: kommandoId(81_001) };
  const { runLocked, read } = bord.lager, lasUnderlag = read.lagesunderlag;
  let sparat = false;
  bord.lager.runLocked = (async (...arg: Parameters<typeof runLocked>) => {
    const svar = await runLocked(...arg);
    sparat = true;
    return svar;
  }) as typeof runLocked;
  read.lagesunderlag = async (bordId, spelarId) => {
    if (sparat) throw new Error('läsningen föll');
    return lasUnderlag(bordId, spelarId);
  };
  await assert.rejects(bord.skicka(ett, 'ready', falt, id), /läsningen föll/);
  Object.assign(bord.lager, { runLocked });
  read.lagesunderlag = lasUnderlag;
  assert.equal(bord.kontroll.balance(ett), 99_000);
  assert.equal(bord.kontroll.rundor().length, 1);
  const fore = await bord.helaLagret();
  const svar = await bord.skicka(ett, 'ready', falt, id);
  assert.equal(svar.replay, true);
  const { started, roundId, startedSeq } = svar.result as { started: boolean; roundId: string; startedSeq: number };
  assert.deepEqual([started, roundId], [true, bord.kontroll.rundor()[0]!.rundaId]);
  assert.equal(bord.kontroll.audit().find(({ type }) => type === 'round.started')!.seq, startedSeq);
  assert.deepEqual([svar.snapshot.phase, svar.snapshot.roundId], ['round', roundId]);
  assert.deepEqual(await bord.helaLagret(), fore, 'upprepningen drar inget och startar inget');
});

/** Spelarens kvitto, avräkningens rad, kedjans rad och händerna i tillståndet säger samma sak. */
async function kvittotStammer(bord: Provbord, vantat: { insats: number; ater: number }): Promise<void> {
  const { roundId, me } = await bord.lage(ett);
  assert.deepEqual(kvittotal(me.lastSettlement), { roundId, ...vantat });
  const [avrakning] = bord.kontroll.settlements();
  assert.deepEqual([avrakning!.rundaId, avrakning!.insats, avrakning!.ater], [roundId, vantat.insats, vantat.ater]);
  const rad = JSON.parse(bord.kontroll.audit().find(({ type }) => type === 'wallet.settlement')!.payload) as Record<string, unknown>;
  assert.deepEqual([rad.staked, rad.returned, rad.net], [vantat.insats, vantat.ater, vantat.ater - vantat.insats]);
  const { hander } = (await tillstand(bord)).lastSettlement[ett]!;
  assert.deepEqual(me.lastSettlement!.hands, hander, 'läget visar händerna som sparades');
  assert.equal(hander.reduce((n, h) => n + h.stake + h.pp + h.tp + h.insured, 0), vantat.insats);
  assert.equal(hander.reduce((n, h) => n + h.result! + h.sideReturn, 0), vantat.ater);
  assert.equal(bord.kontroll.balance(ett), 100_000 - vantat.insats + vantat.ater);
}
async function spela(kort: readonly Valor[], { sidor = false, take = null }: { sidor?: boolean; take?: boolean | null } = {}): Promise<Provbord> {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  if (sidor) for (const field of ['pp', 'tp'] as const) await bord.satsa(ett, 3, 500, { field });
  bord.laggSko(kort);
  await bord.klar(ett);
  if (take !== null) await bord.forsakra(ett, take);
  await bord.spelaKlart();
  return bord;
}

test('kvittot räknar in sidoinsatserna: både det som drogs och det som kom tillbaka', async () => {
  // Två åttor i olika färg ger 6:1 på 500. 21+3 ger inget. Dealern har 19 mot 16.
  await kvittotStammer(await spela(['8', '9', '8', 'K'], { sidor: true }), { insats: 2000, ater: 3500 });
});

test('kvittot räknar in försäkringen: vunnen med dealerns blackjack, förlorad utan, och inget när den avböjs', async () => {
  await kvittotStammer(await spela(['8', 'A', '8', 'K'], { take: true }), { insats: 1500, ater: 1500 });
  await kvittotStammer(await spela(['10', 'A', '10', '8'], { take: true }), { insats: 1500, ater: 2000 });
  await kvittotStammer(await spela(['10', 'A', '10', '8'], { take: false }), { insats: 1000, ater: 2000 });
});
