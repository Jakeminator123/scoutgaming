// En avgjord runda väntar aldrig på en viss spelare: klockan öppnar nästa fönster, och alla som släpps in till bordet får
// göra det, också den som aldrig har suttit där. Det nya fönstret binder den version som är publicerad då. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provversion } from '@scout/prov-fixtur/bordslager';
import type { Klockenhet, Lasplan, Spelversion } from '@scout/grund-spelbord/portar';
import type { Bordslage } from '../kontrakt/lage.ts';
import { RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import type { Bordstillstand, Utkorgsinnehall } from '../spelbord/typer.ts';
import { BORD, nekas, nyttBord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
const START = 1_800_000_000_000;
/** Den nya versionen har andra marker, så att det syns vilken som gäller. */
const NYA_MARKER: Partial<Spelversion> = { granser: { ...provversion().granser, markerMinor: [500, 1000, 2500] } };

function stall() {
  const bord = nyttBord({ start: START });
  const planer: Lasplan[] = [], aktuella: string[] = [], { runLocked } = bord.lager;
  type Kor = (plan: Lasplan, slag: string, gor: (tx: Klockenhet) => Promise<unknown>) => Promise<unknown>;
  bord.lager.runLocked = ((plan, slag, gor) => {
    planer.push(plan);
    return (runLocked as Kor)(plan, slag, (tx) => gor({
      ...tx,
      versioner: {
        ...tx.versioner,
        aktuell: (bordId) => {
          aktuella.push(bordId);
          return tx.versioner.aktuell(bordId);
        },
      },
    }));
  }) as Kor as typeof runLocked;
  const h = {
    bord,
    planer,
    /** Varje läsning av den aktuella versionen inne i en enhet. */
    aktuella,
    tillstand: async (): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand,
    rader: (typ: string): Record<string, unknown>[] =>
      bord.kontroll.audit().filter(({ type }) => type === typ).map(({ payload }) => JSON.parse(payload) as Record<string, unknown>),
    nastaHandelser: () => h.rader('table.tick').filter(({ kind }) => kind === 'round.next'),
    slappta: () => h.rader('seat.release').map(({ playerId, boxes, reason, memberEnded }) => ({ playerId, boxes, reason, memberEnded })),
    medlem: async (vem: string) => (await bord.lager.read.members(BORD)).find(({ actorId }) => actorId === vem),
    /** En sitter på plats 3 till 5, satsar på 3 och 5, spelar rundan och är kvar utan att öppna nästa. */
    async avgjord(): Promise<Bordslage> {
      await bord.anslut(ett, [3, 4, 5]);
      for (const plats of [3, 5]) await bord.satsa(ett, plats, 500);
      await bord.klar(ett);
      const lage = await bord.spelaKlart();
      assert.equal(lage.phase, 'settled');
      return lage;
    },
    /** En runda är spelad och bordet lämnat: ett tomt fönster som är bundet till version 1. */
    async tomtEfterSpel(): Promise<Bordslage> {
      await bord.anslut(ett, [2]);
      assert.deepEqual(aktuella, [BORD], 'den som öppnar bordet läser den aktuella versionen en gång');
      await bord.satsa(ett, 2, 500);
      await bord.klar(ett);
      await bord.spelaKlart();
      await bord.nasta(ett);
      await bord.skicka(ett, 'leave', { memberGen: (await bord.lage()).me.memberGen });
      const tomt = await bord.lage(tva);
      assert.deepEqual([tomt.phase, tomt.configVersion, tomt.deadline], ['bets', 1, null]);
      assert.deepEqual(tomt.owners, Array(7).fill(null));
      assert.ok(tomt.bets.every(({ main, pp, tp }) => main + pp + tp === 0));
      assert.ok(tomt.presentationVer > 0, 'det tomma fönstret har sin egen presentation');
      return tomt;
    },
  };
  return h;
}
const EFTER_RUNDAN = [null, null, null, ett, null, ett, null];

test('klockan öppnar nästa fönster när resultatet har stått, vem som än är där, och binder den nya versionen', async () => {
  const h = stall(), { bord } = h;
  const avgjord = await h.avgjord();
  bord.tid = (await h.tillstand()).settledAt! + RESULT_HOLD_MS - 1;
  await bord.koordinator.seen(BORD, ett);
  await bord.tomKlockan();
  assert.equal((await bord.lage()).phase, 'settled', 'resultatet står hela tiden ut');
  bord.kontroll.publish(BORD, NYA_MARKER);
  bord.tid += 1;
  const fran = h.planer.length;
  await bord.tomKlockan();
  const lage = await bord.lage();
  assert.equal(lage.phase, 'bets');
  assert.notEqual(lage.windowId, avgjord.windowId);
  assert.equal(lage.configVersion, 2);
  assert.deepEqual(lage.owners, EFTER_RUNDAN, 'de spelade platserna står kvar, och plats 4 är ledig');
  assert.deepEqual(h.slappta(), [{ playerId: ett, boxes: [4], reason: 'unplayed', memberEnded: false }]);
  assert.equal(h.nastaHandelser().length, 1);
  assert.deepEqual(h.rader('presentation.window').at(-1), { windowId: lage.windowId, configVersion: 2 });
  assert.equal(bord.kontroll.stats.lockRetries, 0);
  assert.deepEqual(h.planer.slice(fran), [{ rooms: [BORD], players: [] }]);
  // Ett klick som var på väg när klockan hann före ändrar inget, skriver inget och är inget fel.
  const fore = await bord.lager.read.room(BORD), klick = h.rader('player.next').length;
  const svar = await bord.skicka(ett, 'next', { roundId: avgjord.roundId });
  assert.equal(svar.replay, false);
  assert.deepEqual(svar.result, { op: 'next', version: lage.version });
  assert.deepEqual(await bord.lager.read.room(BORD), fore);
  assert.equal(h.rader('player.next').length, klick);
  await nekas(bord.skicka(tva, 'next', { roundId: 'en annan runda' }), 'ROUND_IN_PROGRESS');
});

test('klockan avslutar medlemskapet för den som förlorar sin sista plats, inom sin låsplan', async () => {
  const h = stall(), { bord } = h;
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await bord.satsa(ett, 0, 500);
  await bord.klar(ett); // den andra sitter utan insats och håller inte upp rundan
  assert.equal((await bord.lage()).phase, 'round');
  await bord.spelaKlart();
  bord.tid = (await h.tillstand()).settledAt! + RESULT_HOLD_MS;
  await bord.tomKlockan();
  const { phase, owners } = await bord.lage();
  assert.deepEqual([phase, owners], ['bets', [ett, null, null, null, null, null, null]], 'den som inte satsade blir av med sin plats');
  assert.deepEqual([(await h.medlem(tva))!.active, (await h.medlem(ett))!.active], [false, true]);
  assert.deepEqual(h.slappta(), [{ playerId: tva, boxes: [1], reason: 'unplayed', memberEnded: true }]);
  assert.equal(bord.kontroll.stats.lockRetries, 0);
});

test('nästa innan resultatet har stått klart öppnar fönstret genast, och klockans händelse försvinner', async () => {
  const h = stall(), { bord } = h;
  await h.avgjord();
  await bord.nasta(ett);
  const { phase, windowId } = await bord.lage();
  assert.equal(phase, 'bets');
  bord.tid += RESULT_HOLD_MS;
  await bord.tomKlockan();
  assert.equal((await bord.lage()).windowId, windowId, 'inget andra fönster');
  assert.deepEqual(h.nastaHandelser(), []);
});

test('den som aldrig har suttit vid bordet får öppna nästa fönster efter en avgjord runda som en stilla ägare har', async () => {
  const h = stall(), { bord } = h;
  const avgjord = await h.avgjord();
  const { me } = await bord.lage(tva);
  assert.deepEqual([me.seats, me.active, me.memberGen], [[], false, 0]);
  const fran = h.planer.length;
  assert.equal((await bord.nasta(tva)).replay, false);
  const lage = await bord.lage(tva);
  assert.equal(lage.phase, 'bets');
  assert.notEqual(lage.windowId, avgjord.windowId);
  assert.deepEqual(lage.owners, EFTER_RUNDAN);
  assert.deepEqual(h.slappta(), [{ playerId: ett, boxes: [4], reason: 'unplayed', memberEnded: false }]);
  assert.deepEqual(h.rader('player.next').map(({ playerId }) => playerId), [tva]);
  assert.equal(await h.medlem(tva), undefined, 'han blir inte medlem av det');
  assert.equal((await h.medlem(ett))!.active, true);
  assert.deepEqual(h.planer.slice(fran).map(({ players }) => players), [[tva]]);
  assert.equal(bord.kontroll.stats.lockRetries, 0);
  // Det nya fönstret är stämplat: den stilla ägaren lämnar sina platser när hon inte satsar.
  const { windowAt, lastAct } = await h.tillstand();
  assert.deepEqual(windowAt, { windowId: lage.windowId, at: bord.tid });
  assert.equal(lastAct[tva], undefined, 'den som tittar på har ingen klocka för sin plats');
  assert.deepEqual(((await bord.anslut(tva, [4])).result as { seats: number[] }).seats, [4]);
});

test('en publicering under en avgjord runda gäller fönstret som öppnas, och den avgjorda rundan har kvar sin version', async () => {
  const h = stall(), { bord } = h;
  await h.avgjord();
  bord.kontroll.publish(BORD, NYA_MARKER);
  const { configVersion, settings } = await bord.lage();
  assert.deepEqual([configVersion, settings.chips], [1, provversion().granser.markerMinor]);
  await bord.nasta(tva);
  const lage = await bord.lage(tva);
  assert.deepEqual([lage.phase, lage.configVersion, lage.settings.chips], ['bets', 2, [500, 1000, 2500]]);
  assert.deepEqual(h.rader('presentation.window').at(-1), { windowId: lage.windowId, configVersion: 2 });
});

test('nästa från den som inte sitter följer samma regler: avgjord runda, visningen klar och samma runda', async () => {
  const { bord } = stall();
  await bord.anslut(ett, [2]);
  await nekas(bord.nasta(tva), 'ROUND_IN_PROGRESS'); // i ett insatsfönster
  await bord.satsa(ett, 2, 500);
  await bord.klar(ett);
  assert.equal((await bord.lage()).phase, 'round');
  await nekas(bord.nasta(tva), 'ROUND_IN_PROGRESS');
  const { windowId } = await bord.spelaKlart();
  await nekas(bord.skicka(tva, 'next', { roundId: 'en annan runda' }), 'STALE_COMMAND');
  await nekas(bord.skicka(tva, 'bet', { seat: 3, field: 'main', chip: 500, windowId }), 'NOT_SEATED'); // allt annat kräver en plats
  await bord.nasta(tva);
  assert.equal((await bord.lage()).phase, 'bets');
});

test('den som tar en plats i en avgjord runda får också öppna nästa fönster, och behåller platsen', async () => {
  const h = stall(), { bord } = h;
  await h.avgjord();
  await bord.anslut(tva, [0]);
  await bord.nasta(tva);
  const { phase, owners } = await bord.lage(tva);
  assert.deepEqual([phase, owners], ['bets', [tva, null, null, ett, null, ett, null]]);
});

test('ett tomt bord i ett stängt spel håller inte klockan vaken, och får sitt fönster när spelet öppnar', async () => {
  const h = stall(), { bord } = h;
  await h.avgjord();
  bord.kontroll.sattOppet(BORD, false);
  /** Det som är i tur, och om klockan får gå i sin lugna takt. */
  const varv = async (): Promise<[string[], boolean]> => {
    let lugnt: boolean | null = null;
    const iTur = await bord.koordinator.dueTicks(bord.tid, { onIdle: (alla) => { lugnt = alla; } });
    assert.ok(lugnt !== null);
    return [iTur.map(({ kind }) => kind), lugnt];
  };
  bord.tid += RESULT_HOLD_MS;
  assert.deepEqual(await varv(), [[], false], 'den som sitter kvar har sin närvaro');
  await bord.skicka(ett, 'leave', { memberGen: (await bord.lage()).me.memberGen });
  assert.equal((await bord.lage()).phase, 'settled');
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await varv(), [[], true]);
    bord.tid += 3_600_000;
  }
  await bord.anslut(tva, [0]);
  assert.deepEqual(await varv(), [[], false], 'någon har satt sig');
  await bord.skicka(tva, 'leave', { memberGen: 1 });
  assert.deepEqual(await varv(), [[], true]);

  // Inget skrivs i bordets rad när spelet öppnar, och ingen behöver sätta sig för att fönstret ska komma.
  bord.kontroll.sattOppet(BORD, true);
  assert.deepEqual(await varv(), [['round.next'], false]);
  await bord.tomKlockan();
  const { phase, players } = await bord.lage();
  assert.deepEqual([phase, players], ['bets', []]);
  assert.deepEqual(await varv(), [[], true]);
});

// Ett insatsfönster utan insats har ingen tid och ingen händelse, så inget öppnar ett nytt. Därför binder den första som
// sätter sig vid ett orört fönster den nya versionen, som ett nytt fönster. Ett fönster som någon har rörs aldrig.

test('en publicering till ett tomt bord gäller när den första sätter sig, som ett nytt fönster', async () => {
  const h = stall(), { bord, aktuella } = h;
  const tomt = await h.tomtEfterSpel();
  bord.kontroll.publish(BORD, NYA_MARKER);
  aktuella.length = 0;
  bord.tid += 3 * 3_600_000;
  await bord.tomKlockan();
  assert.equal((await bord.lage(tva)).configVersion, 1, 'inget som tiden driver binder om det tomma fönstret');
  assert.deepEqual(aktuella, [], 'klockan läser inte den aktuella versionen');
  const { result, snapshot } = await bord.anslut(tva, [4]);
  assert.deepEqual(aktuella, [BORD]);
  assert.deepEqual((result as { seats: number[] }).seats, [4]);
  assert.deepEqual([snapshot.phase, snapshot.configVersion, snapshot.settings.chips], ['bets', 2, [500, 1000, 2500]]);
  assert.notEqual(snapshot.windowId, tomt.windowId);
  assert.deepEqual(snapshot.owners, [null, null, null, null, tva, null, null]);
  assert.equal(snapshot.presentationVer, tomt.presentationVer + 1);
  assert.deepEqual(h.rader('presentation.window').at(-1), { windowId: snapshot.windowId, configVersion: 2 });
  assert.deepEqual((await h.tillstand()).windowAt, { windowId: snapshot.windowId, at: bord.tid });
  // Den sista raden i utkorgen är det nya fönstret på den nya versionen.
  const levererade: { ver: number; payload: unknown }[] = [];
  await bord.koordinator.deliverOutbox(async (rad) => {
    levererade.push(rad);
    return 'applied';
  }, {});
  const { ver, payload } = levererade.at(-1)!, { kind, configVersion, windowId } = (payload as Utkorgsinnehall).presentation;
  assert.deepEqual([ver, kind, configVersion, windowId], [snapshot.presentationVer, 'window', 2, snapshot.windowId]);
  await nekas(bord.satsa(tva, 4, 10_000), 'INVALID_CHIP'); // den förra versionens marker är borta
  await bord.satsa(tva, 4, 2500);
  assert.equal((await bord.lage(tva)).bets[4]!.main, 2500);
  assert.equal(bord.kontroll.stats.lockRetries, 0);
});

for (const [vad, medInsats] of [['en insats', true], ['en plats utan insats', false]] as const) {
  test(`en publicering rör inte ett fönster med ${vad}: den som sätter sig får samma version och samma fönster`, async () => {
    const h = stall(), { bord, aktuella } = h;
    await bord.anslut(ett, [2]);
    if (medInsats) await bord.satsa(ett, 2, 500);
    const fore = await bord.lage();
    bord.kontroll.publish(BORD, NYA_MARKER);
    aktuella.length = 0;
    await bord.anslut(tva, [4]);
    assert.deepEqual(aktuella, [], 'ett fönster som någon har läser aldrig den aktuella versionen');
    const lage = await bord.lage(tva);
    for (const falt of ['configVersion', 'windowId', 'bets', 'deadline', 'presentationVer'] as const) assert.deepEqual(lage[falt], fore[falt], falt);
    assert.equal(lage.configVersion, 1);
    assert.deepEqual(lage.owners, [null, null, ett, null, tva, null, null]);
  });
}

test('utan en ny version behåller den första som sätter sig det tomma fönstret', async () => {
  const h = stall(), { bord, aktuella } = h;
  const tomt = await h.tomtEfterSpel();
  const fonster = h.rader('presentation.window').length;
  aktuella.length = 0;
  await bord.anslut(tva, [4]);
  assert.deepEqual(aktuella, [BORD]);
  const lage = await bord.lage(tva);
  for (const falt of ['configVersion', 'windowId', 'presentationVer'] as const) assert.equal(lage[falt], tomt[falt], falt);
  assert.equal(h.rader('presentation.window').length, fonster, 'inget nytt fönster');
  assert.deepEqual(lage.owners, [null, null, null, null, tva, null, null]);
});
