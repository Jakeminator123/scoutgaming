// Ett fullt bord där någon väntar på en plats, och den som sitter utan att satsa. Belopp är hela ören.
// Tidsstämplarna i ett sparat läge prövas också mot databasen, i bord-databas.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klockhandelse, Lasplan } from '@scout/grund-spelbord/portar';
import { FULL_TABLE, WAIT_WRITE_AFTER_MS } from '../spelbord/koordinator.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, nekas, nyttBord, SPELARE } from './bordshjalp.ts';

const { ett: A, tva: B, tre: VANTAR, fyra: D } = SPELARE;
const START = 1_800_000_000_000;

function stall() {
  const bord = nyttBord({ start: START });
  const planer: Lasplan[] = [], { runLocked } = bord.lager;
  bord.lager.runLocked = ((...arg: Parameters<typeof runLocked>) => {
    planer.push(arg[0]);
    return runLocked(...arg);
  }) as typeof runLocked;
  const h = {
    bord,
    planer,
    /** Spelarna som låstes från och med plan nummer fran. */
    lasta: (fran: number) => planer.slice(fran).map(({ players }) => players),
    async satsa(insatser: readonly (readonly [string, readonly number[]])[]): Promise<void> {
      for (const [vem, platser] of insatser) for (const plats of platser) await bord.satsa(vem, plats, 500);
    },
    /** A har plats 0 till 3 och B 4 till 6. Varje plats har en insats, så bordet är fullt, och rundan spelas. */
    async fullRunda(): Promise<void> {
      await bord.anslut(A, [0, 1, 2, 3]);
      await bord.anslut(B, [4, 5, 6]);
      await h.spelaFullt();
    },
    async spelaFullt(): Promise<void> {
      await h.satsa([[A, [0, 1, 2, 3]], [B, [4, 5, 6]]]);
      await bord.klar(A);
      await bord.klar(B);
      assert.equal((await bord.lage()).phase, 'round');
    },
    /** A satsar på plats 0 och B på plats 1, och rundan spelas klart. */
    async kortRunda(): Promise<void> {
      await h.satsa([[A, [0]], [B, [1]]]);
      await bord.klar(A);
      await bord.klar(B);
      await bord.spelaKlart();
    },
    vanta: (commandId?: string) => bord.skicka(VANTAR, 'wait', {}, commandId === undefined ? {} : { commandId }),
    tillstand: async (): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand,
    /** Ändras varje gång bordets rad skrivs. */
    stamp: async (): Promise<string> => (await bord.lager.read.schedulingRooms())[0]!.stamp,
    rader: (typ: string): Record<string, unknown>[] =>
      bord.kontroll.audit().filter(({ type }) => type === typ).map(({ payload }) => JSON.parse(payload) as Record<string, unknown>),
    kommer: (): Promise<readonly Klockhandelse[]> => bord.koordinator.dueTicks(bord.tid, {}),
    /** De som blir av med sin plats just nu för att de inte har satsat. */
    vilar: async (): Promise<(string | undefined)[]> => (await h.kommer()).filter(({ kind }) => kind === 'seat.idle').map(({ playerId }) => playerId),
  };
  return h;
}
const slappta = (h: ReturnType<typeof stall>) => h.rader('seat.release').map(({ playerId, boxes, reason, memberEnded }) => [playerId, boxes, reason, memberEnded]);

// Fälten som kom sist. Den som skrev bordet utan dem gav ett nytt fönster ett nytt windowId och lät de tre stå som de var.
const NYA_FALT = ['windowAt', 'lastAct', 'waiting'] as const;
async function nastaUtanFalten(h: ReturnType<typeof stall>, vem: string): Promise<void> {
  const fore = (await h.tillstand()) as unknown as Record<string, unknown>;
  await h.bord.nasta(vem);
  h.bord.kontroll.mutateRoom(BORD, (rad) => {
    for (const falt of NYA_FALT) {
      if (Object.hasOwn(fore, falt)) rad[falt] = fore[falt];
      else delete rad[falt];
    }
  });
}
const taBortFalten = (h: ReturnType<typeof stall>): void => h.bord.kontroll.mutateRoom(BORD, (rad) => {
  for (const falt of NYA_FALT) delete rad[falt];
});

test('talen står på ett ställe: tre platser, en väntan på 30 s och 90 s utan insats', () => {
  assert.deepEqual(FULL_TABLE, { keepBoxes: 3, waitingMs: 30_000, idleSeatMs: 90_000 });
  assert.ok(Object.isFrozen(FULL_TABLE));
});

test('när någon väntar behåller varje spelare högst tre platser efter rundan, de som spelades först; inget lämnar en runda som pågår', async () => {
  const h = stall(), { bord } = h;
  await h.fullRunda();
  const fullt = [A, A, A, A, B, B, B];
  const under = await h.vanta();
  assert.equal(under.replay, false);
  assert.deepEqual(under.result, { op: 'wait', waiting: true, version: (await bord.lage()).version });
  assert.deepEqual((await bord.lage(VANTAR)).owners, fullt, 'inget tas från rundan');
  assert.deepEqual((await bord.spelaKlart()).owners, fullt, 'inte heller innan nästa fönster öppnas');
  await h.vanta(); // klienten förnyar så länge bordet är fullt
  const fran = h.planer.length;
  await bord.nasta(A);
  const lage = await bord.lage(VANTAR);
  assert.equal(lage.phase, 'bets');
  // Bordet delar och spelar från höger, så A:s platser spelades i ordningen 3, 2, 1, 0. Plats 0 går.
  assert.deepEqual(lage.owners, [null, A, A, A, B, B, B]);
  assert.deepEqual(h.rader('seat.release'), [{ playerId: A, boxes: [0], reason: 'table full', waiting: [VANTAR], memberEnded: false }]);
  assert.deepEqual(h.lasta(fran), [[A]], 'bara den som bad låses: taket avslutar inget medlemskap');
  assert.equal(bord.kontroll.stats.lockRetries, 0, 'inget lås utanför planen');
  assert.equal((await bord.lage(A)).me.active, true);
  assert.deepEqual(((await bord.anslut(VANTAR, [0])).result as { seats: number[] }).seats, [0], 'den som väntade får den lediga platsen');
  assert.deepEqual((await h.tillstand()).waiting, {}, 'fönstret använde väntan. Den som ännu väntar skickar den igen');
});

test('när ingen väntar behåller varje spelare varje plats han spelade', async () => {
  const h = stall();
  await h.fullRunda();
  await h.bord.spelaKlart();
  await h.bord.nasta(A);
  assert.deepEqual((await h.bord.lage()).owners, [A, A, A, A, B, B, B]);
  assert.deepEqual(slappta(h), []);
});

test('en väntan gäller i 30 s: en gammal ändrar inget och en förnyad räknas', async () => {
  const h = stall(), { bord } = h;
  await h.fullRunda();
  await bord.spelaKlart();
  await h.vanta();
  bord.tid += FULL_TABLE.waitingMs; // precis 30 s senare räknas den inte
  await bord.nasta(A);
  assert.deepEqual((await bord.lage()).owners, [A, A, A, A, B, B, B]);
  await h.spelaFullt();
  await bord.spelaKlart();
  await h.vanta();
  bord.tid += 20_000;
  await h.vanta();
  bord.tid += 20_000; // 40 s efter den första och 20 s efter förnyelsen
  await bord.nasta(B);
  assert.deepEqual((await bord.lage()).owners, [null, A, A, A, B, B, B]);
  assert.equal(bord.kontroll.stats.lockRetries, 0);
});

test('vänta går att upprepa: kvittot svarar, en förnyelse flyttar bara tiden, och inget som någon ser ändras', async () => {
  const h = stall(), { bord } = h;
  const vantarNu = async (vem = VANTAR): Promise<number | undefined> => (await h.tillstand()).waiting[vem];
  const svaret = async (...id: [string?]) => (await h.vanta(...id)).result as { waiting: boolean };
  await bord.anslut(A, [0, 1, 2, 3]);
  await bord.anslut(B, [4, 5]);
  assert.equal((await svaret()).waiting, false, 'vid ett bord med en ledig plats behövs ingen väntan');
  assert.equal(await vantarNu(), undefined);
  await bord.anslut(B, [4, 5, 6]);
  assert.equal((await svaret()).waiting, false, 'sju valda platser utan insats hindrar ingen');
  await h.satsa([[A, [0, 1, 2, 3]], [B, [4, 5, 6]]]);
  const fore = (await bord.lager.read.room(BORD))!, sett = await bord.lage(A);
  const w1 = kommandoId(60_001);
  const forsta = await h.vanta(w1);
  assert.deepEqual(forsta.result, { op: 'wait', waiting: true, version: fore.version });
  assert.equal(await vantarNu(), bord.tid);
  const igen = await h.vanta(w1);
  assert.equal(igen.replay, true);
  assert.deepEqual(igen.result, forsta.result);
  // En förnyelse av en väntan som är yngre än fem sekunder får sitt kvitto men skriver inte bordets rad.
  assert.equal(WAIT_WRITE_AFTER_MS, 5000);
  const vid = bord.tid, stamp = await h.stamp(), kvitton = bord.kontroll.receipts().length;
  for (const ms of [1000, 2000, 4000, WAIT_WRITE_AFTER_MS - 1]) {
    bord.tid = vid + ms;
    const fornyad = await h.vanta();
    assert.equal(fornyad.replay, false);
    assert.deepEqual(fornyad.result, forsta.result);
  }
  assert.equal(await h.stamp(), stamp, 'bordets rad är inte skriven');
  bord.tid = vid + WAIT_WRITE_AFTER_MS;
  await h.vanta();
  assert.notEqual(await h.stamp(), stamp);
  assert.equal(await vantarNu(), bord.tid, 'en äldre väntan skrivs med den nya tiden');
  assert.equal(bord.kontroll.receipts().length, kvitton + 5, 'varje förnyelse har sitt kvitto');
  assert.equal((await bord.lager.read.room(BORD))!.version, fore.version, 'bordets version står kvar: inget läge visar en väntan');
  assert.deepEqual({ ...(await bord.lage(A)), serverNow: 0 }, { ...sett, serverNow: 0 }, 'den som sitter ser inget nytt');
  assert.equal(h.rader('player.wait').length, 1, 'en rad i kedjan för väntan, inte en per förnyelse');
  const fran = h.planer.length;
  assert.equal(((await bord.skicka(A, 'wait')).result as { waiting: boolean }).waiting, false, 'den som har en plats väntar inte');
  assert.equal(await vantarNu(A), undefined);
  assert.deepEqual(h.lasta(fran), [[A]], 'vänta låser bara den som bad');
  await bord.skicka(D, 'pause');
  await nekas(bord.skicka(D, 'wait'), 'PAUSED');
  assert.equal(bord.kontroll.stats.lockRetries, 0);
});

test('den som varken satsar eller gör något på 90 s i fönstret lämnar sina platser, och en insats behåller dem', async () => {
  const h = stall(), { bord } = h;
  await bord.anslut(A, [0, 1]);
  await bord.anslut(D, [3]);
  await bord.anslut(B, [5]);
  bord.tid = START + 60_000;
  await bord.skicka(D, 'clear', { windowId: (await bord.lage(D)).windowId }); // ett kommando börjar om hans tid
  bord.tid = START + 80_000;
  await bord.satsa(B, 5, 500);
  bord.tid = START + FULL_TABLE.idleSeatMs - 1;
  assert.deepEqual(await h.vilar(), []);
  bord.tid = START + FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), [A], 'B har en insats och D gjorde något för 30 s sedan');
  const handelsen = async (): Promise<Klockhandelse> => (await h.kommer()).find(({ kind }) => kind === 'seat.idle')!;
  const forsta = await handelsen(), fran = h.planer.length;
  assert.equal((await bord.koordinator.tick(forsta)).outcome, 'applied');
  assert.deepEqual(h.planer.slice(fran), [{ rooms: [BORD], players: [A] }]);
  const utan = await bord.lage(A);
  assert.deepEqual(utan.owners, [null, null, null, D, null, B, null]);
  assert.equal(utan.me.active, false, 'medlemskapet slutar med den sista platsen');
  bord.tid = START + 60_000 + FULL_TABLE.idleSeatMs - 1;
  assert.deepEqual(await h.vilar(), []);
  bord.tid = START + 60_000 + FULL_TABLE.idleSeatMs;
  const andra = await handelsen();
  assert.equal(andra.playerId, D);
  assert.equal((await bord.koordinator.tick(andra)).outcome, 'applied');
  assert.deepEqual((await bord.lage(B)).owners, [null, null, null, null, null, B, null], 'den som har satsat sitter kvar');
  // Ett nytt fönster räknas från när det öppnas, inte från ett kommando i rundan före.
  await bord.tomKlockan();
  await bord.spelaKlart();
  bord.tid += 1000;
  await bord.nasta(B);
  const oppnat = bord.tid;
  assert.equal((await bord.lage(B)).phase, 'bets');
  bord.tid = oppnat + FULL_TABLE.idleSeatMs - 1;
  assert.deepEqual(await h.vilar(), []);
  bord.tid = oppnat + FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), [B], 'han måste satsa igen inom 90 s');
  await bord.tomKlockan();
  assert.deepEqual((await bord.lage(B)).owners, Array(7).fill(null));
  assert.equal(bord.kontroll.stats.lockRetries, 0);
});

// Klockan på 90 s hör till fönstret som den stämplades för. Ett fönster utan stämpel har ingen, så ingen släpps av misstag.

test('ett bord som sparades utan fälten släpper ingen för att han inte satsar, men frånvaron gäller', async () => {
  const h = stall(), { bord } = h;
  await bord.anslut(A, [0, 1]);
  await bord.anslut(B, [5]);
  taBortFalten(h);
  bord.tid = START + FULL_TABLE.idleSeatMs + 10_000;
  assert.deepEqual(await h.vilar(), [], 'han satte sig för 100 s sedan utan att satsa');
  bord.tid = START + 120_000;
  assert.deepEqual((await h.kommer()).map(({ kind, playerId }) => [kind, playerId]), [['seat.release', A], ['seat.release', B]]);
});

test('ett fönster som öppnades utan stämpel släpper ingen, men nästa fönster gör det', async () => {
  const h = stall(), { bord } = h;
  await bord.anslut(A, [0]);
  await bord.anslut(B, [1]);
  await h.kortRunda();
  bord.tid = START + 95_000; // rundan och avräkningen tog 95 s
  await nastaUtanFalten(h, B);
  const utan = await h.tillstand();
  assert.notEqual(utan.windowAt!.windowId, utan.windowId, 'stämpeln gäller fönstret före');
  bord.tid += 250;
  assert.deepEqual(await h.vilar(), [], 'ingen släpps 250 ms in i fönstret');
  bord.tid += FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), [], 'inte heller senare');
  await h.kortRunda();
  await bord.nasta(A);
  const oppnat = bord.tid, stamplat = await h.tillstand();
  assert.deepEqual(stamplat.windowAt, { windowId: stamplat.windowId, at: oppnat });
  // Ett kommando som är stämplat för ett annat fönster räknas inte i det här.
  bord.kontroll.mutateRoom(BORD, (rad) => {
    (rad as unknown as Bordstillstand).lastAct[B] = { windowId: utan.windowId, at: oppnat + 60_000 };
  });
  bord.tid = oppnat + FULL_TABLE.idleSeatMs - 1;
  assert.deepEqual(await h.vilar(), []);
  bord.tid = oppnat + FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), [A, B]);
  assert.equal(bord.kontroll.stats.lockRetries, 0);
});

test('ett bord vars rader aldrig har haft fälten släpper ingen, varken 250 ms eller 90 s in i nästa fönster', async () => {
  const h = stall(), { bord } = h;
  await bord.anslut(A, [0]);
  await bord.anslut(B, [1]);
  taBortFalten(h);
  await h.kortRunda();
  taBortFalten(h);
  bord.tid = START + 100_000;
  await nastaUtanFalten(h, A);
  assert.equal(Object.hasOwn(await h.tillstand(), 'windowAt'), false);
  bord.tid += 250;
  assert.deepEqual(await h.vilar(), []);
  bord.tid += FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), []);
});

test('taket ryms i låsplanen för nästa också när samma fönster avslutar ett medlemskap', async () => {
  const h = stall(), { bord } = h;
  await bord.anslut(A, [0, 1, 2, 3]);
  await bord.anslut(B, [4, 5]);
  await bord.anslut(D, [6]);
  await h.satsa([[A, [0, 1, 2, 3]], [B, [4, 5]]]);
  bord.tid = (await bord.lage()).deadline!; // D sitter utan insats, så klockan startar rundan
  await bord.tomKlockan();
  assert.equal((await bord.lage()).phase, 'round');
  await bord.spelaKlart();
  await h.vanta();
  const fran = h.planer.length;
  await bord.nasta(B);
  assert.deepEqual(h.lasta(fran), [[B, D].sort()], 'bara den som bad och D, som förlorar sin sista plats');
  assert.equal(bord.kontroll.stats.lockRetries, 0);
  assert.deepEqual((await bord.lage()).owners, [null, A, A, A, B, B, null]);
  assert.deepEqual(slappta(h).sort(), [[A, [0], 'table full', false], [D, [6], 'unplayed', true]].sort());
  assert.equal((await bord.lage(D)).me.active, false);
});
