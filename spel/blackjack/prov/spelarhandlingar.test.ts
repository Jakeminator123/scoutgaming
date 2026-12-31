// Det en spelare gör vid bordet: upprepa, byta platser under rundan, lämna, vara borta och fylla på. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provversion } from '@scout/prov-fixtur/bordslager';
import type { Klockhandelse, Klockslag } from '@scout/grund-spelbord/portar';
import type { Bordslage, Valor } from '../kontrakt/lage.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, type Bordsval, kommandoId, nekas, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva, tre } = SPELARE;
const tillstand = async (bord: Provbord): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand;
const lamna = async (bord: Provbord, vem: string) => bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
const lamnar = async (bord: Provbord, vem: string): Promise<boolean> => (await bord.lage()).players.find(({ id }) => id === vem)!.leaving;
const antalAktiva = ({ players }: Bordslage): string[] => players.map(({ id }) => id).sort();
const iTurPlats = ({ round }: Bordslage): number => round!.hands[round!.active]!.box;
const kommer = (bord: Provbord, vid = bord.tid): Promise<readonly Klockhandelse[]> => bord.koordinator.dueTicks(vid, {});
const slagen = async (bord: Provbord, vid?: number): Promise<Klockslag[]> => (await kommer(bord, vid)).map(({ kind }) => kind);
/** Kör den enda händelsen av slaget, som ska vara i tur just nu. */
async function kor(bord: Provbord, kind: Klockslag): Promise<Klockhandelse> {
  const iTur = (await kommer(bord)).filter((h) => h.kind === kind);
  assert.equal(iTur.length, 1, `${kind} är i tur`);
  assert.equal((await bord.koordinator.tick(iTur[0]!)).outcome, 'applied');
  return iTur[0]!;
}
/** Platserna som släpptes, enligt kedjan. */
const slappta = (bord: Provbord) => bord.kontroll.audit().filter(({ type }) => type === 'seat.release')
  .map(({ payload, parent, roundId }) => ({ ...(JSON.parse(payload) as { playerId: string; boxes: number[]; reason: string; memberEnded: boolean }), parent, roundId }));

/** En runda där den ena bara har satsat på plats 3. De andra sitter kvar utan insats, så klockan startar den. */
async function rundaMedAskadare(bord: Provbord): Promise<void> {
  bord.laggSko(['10', '9', '10', '7', '9', '8']);
  await bord.satsa(ett, 3, 500);
  bord.tid = (await bord.lage()).deadline!;
  await bord.tomKlockan();
  assert.equal((await bord.lage()).phase, 'round');
}

test('upprepa ger den förra rundans insatser en gång, hur ofta den än skickas, på de egna platserna och aldrig på någon annans', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [2, 3]);
  await bord.anslut(tva, [4]);
  await nekas(bord.skicka(ett, 'repeat', { windowId: (await bord.lage()).windowId }), 'NO_REPEAT');
  bord.laggSko(['10', '10', '10', '9', '9', '9', '8', '8']);
  await bord.satsa(ett, 2, 2500);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(ett, 3, 500, { field: 'pp' });
  await bord.satsa(tva, 4, 10_000);
  await bord.klar(ett);
  await bord.klar(tva);
  const avraknad = await bord.spelaKlart();
  await bord.nasta(ett);
  const nytt = await bord.lage();
  assert.equal(nytt.phase, 'bets');
  assert.notEqual(nytt.windowId, avraknad.windowId);
  // Varje tryck har ett eget commandId, så kvittot skyddar inte: upprepa ska ersätta insatsen och aldrig lägga till.
  const upprepa = async (nar: string): Promise<void> => {
    const { snapshot, result } = await bord.skicka(ett, 'repeat', { windowId: nytt.windowId });
    assert.deepEqual([snapshot.bets[2], snapshot.bets[3]], [{ main: 2500, pp: 0, tp: 0 }, { main: 1000, pp: 500, tp: 0 }], nar);
    assert.equal(snapshot.bets[4]!.main, 0, 'aldrig någon annans plats');
    assert.equal((result as { reserved: number }).reserved, 4000, `${nar}: reserveras som en ny insats`);
    assert.deepEqual(bord.kontroll.reservations().map(({ amount }) => amount), [4000], `${nar}: en enda reservation`);
  };
  await upprepa('på tomma platser');
  await upprepa('ett tryck till');
  await bord.satsa(ett, 2, 500);
  await bord.satsa(ett, 3, 500, { field: 'pp' });
  const { snapshot: ovanpa } = await bord.satsa(ett, 3, 500, { field: 'tp' });
  assert.deepEqual([ovanpa.bets[2], ovanpa.bets[3]], [{ main: 3000, pp: 0, tp: 0 }, { main: 1000, pp: 1000, tp: 500 }]);
  await upprepa('ovanpå en större insats');
});

test('den som har lämnat kan sätta sig igen medan en annan hand spelas', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await lamna(bord, tva);
  assert.deepEqual((await bord.lage(tva)).me.seats, []);
  await bord.satsa(ett, 3, 500);
  await bord.klar(ett);
  assert.equal((await bord.lage()).phase, 'round');
  const { result, snapshot } = await bord.anslut(tva, [4]);
  assert.deepEqual((result as { seats: number[] }).seats, [4]);
  assert.equal(snapshot.me.active, true);
  assert.deepEqual((await bord.lage()).round!.hands.map(({ box }) => box), [3], 'den sena platsen får inga kort i rundan');
});

test('platsbyte under rundan: lediga platser fås genast, och en plats med en hand släpps efter rundan', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  bord.laggSko(['10', '9', '10', '7']);
  await bord.satsa(ett, 3, 500);
  await bord.klar(ett);
  assert.equal((await bord.lage()).phase, 'round');
  const { result } = await bord.anslut(ett, [4, 5]);
  assert.deepEqual((result as { seats: number[] }).seats, [3, 4, 5], 'plats 3 har en hand och står kvar rundan ut');
  assert.deepEqual((await tillstand(bord)).boxesAfterRound[ett], [4, 5]);
  await bord.spelaKlart();
  await bord.nasta(ett);
  const { me, owners } = await bord.lage();
  assert.deepEqual([me.seats, owners[3]], [[4, 5], null]);
  assert.deepEqual((await tillstand(bord)).boxesAfterRound, {});
});

test('den som har två platser och satsar på en kan släppa den andra mitt i rundan', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  bord.laggSko(['10', '9', '10', '7']);
  await bord.satsa(ett, 3, 500);
  await bord.klar(ett);
  const fore = await bord.lage();
  assert.deepEqual([fore.phase, fore.round!.hands.map(({ box }) => box)], ['round', [3]], 'platsen utan insats får inga kort');
  const { result, snapshot } = await bord.anslut(ett, [3]);
  assert.equal(snapshot.owners[4], null, 'den tomma platsen släpps genast');
  assert.deepEqual((result as { seats: number[] }).seats, [3]);
  assert.equal(snapshot.seatGen[4], fore.seatGen[4]! + 1, 'ett gammalt anspråk på platsen nekas');
});

test('den som sitter öppnar en ledig plats genom att satsa där; inte på någon annans insats, inte med en sidoinsats, inte utan plats', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [5]);
  const { snapshot } = await bord.satsa(ett, 2, 2500);
  assert.deepEqual([snapshot.me.seats, snapshot.bets[2]!.main], [[2, 3], 2500]);
  await bord.satsa(tva, 5, 500);
  await nekas(bord.satsa(ett, 5, 500), 'NOT_YOUR_BOX');
  await nekas(bord.satsa(ett, 6, 500, { field: 'pp' }), 'NOT_YOUR_BOX');
  assert.equal((await bord.lage()).owners[6], null, 'en ensam sidoinsats öppnar ingen plats');
  await nekas(bord.satsa(tre, 1, 500), 'NOT_SEATED');
  assert.equal((await bord.lage()).owners[1], null);
});

test('att sätta sig igen på samma platser behåller insats, reservation, en pågående hand och ett väntande platsbyte', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  await bord.anslut(tva, [6]);
  await bord.satsa(ett, 3, 500);
  const fore = await bord.lage();
  const igen = await bord.anslut(ett, [3, 4]);
  assert.deepEqual(igen.result, { op: 'join', memberGen: fore.me.memberGen, seats: [3, 4], seatGen: fore.seatGen, version: fore.version + 1 });
  assert.deepEqual([igen.snapshot.bets[3]!.main, igen.snapshot.me.available], [500, 99_500]);
  await lamna(bord, tva);
  bord.laggSko(['10', '9', '10', '7']);
  await bord.klar(ett);
  assert.equal((await bord.lage()).phase, 'round');
  const bytt = await bord.anslut(ett, [4, 5]);
  assert.deepEqual((await tillstand(bord)).boxesAfterRound[ett], [4, 5]);
  const samma = await bord.anslut(ett, [4, 5]);
  assert.deepEqual(samma.snapshot.round!.hands, bytt.snapshot.round!.hands, 'handen är orörd');
  assert.deepEqual((await tillstand(bord)).boxesAfterRound[ett], [4, 5], 'det väntande bytet står kvar');
  const [medlem] = (await bord.lager.read.members(BORD, { activeOnly: true }));
  assert.deepEqual([medlem!.actorId, medlem!.memberGen], [ett, 1]);
});

test('efter rundan släpps platserna utan insats, och en plats som togs under rundan står kvar', async () => {
  const bord = nyttBord();
  await bord.anslut(tre, [0, 1, 2]);
  await bord.anslut(tva, [6]);
  bord.laggSko(['10', '9', '10', '7']);
  await bord.satsa(tre, 1, 500);
  bord.tid = (await bord.lage()).deadline!; // en spelare sitter utan att satsa, så klockan startar
  await bord.tomKlockan();
  assert.deepEqual((await bord.lage()).round!.hands.map(({ box }) => box), [1]);
  await bord.anslut(ett, [5]); // sätter sig under rundan
  const avraknad = await bord.spelaKlart();
  assert.deepEqual(avraknad.owners, [tre, tre, tre, null, null, ett, tva], 'inget tas från en runda som pågår');
  await bord.nasta(tre);
  const lage = await bord.lage(tva);
  assert.deepEqual(lage.owners, [null, tre, null, null, null, ett, null], 'bara den spelade platsen och den som togs under rundan');
  const { seq: parent } = bord.kontroll.audit().findLast(({ type }) => type === 'player.next')!;
  const gemensamt = { reason: 'unplayed', parent, roundId: avraknad.roundId };
  assert.deepEqual(slappta(bord), [
    { ...gemensamt, playerId: tre, boxes: [0, 2], memberEnded: false }, { ...gemensamt, playerId: tva, boxes: [6], memberEnded: true },
  ], 'en rad per spelare, utlöst av kommandot som öppnade fönstret');
  assert.equal((await bord.lager.audit.verifyChain()).ok, true);
  for (const i of [0, 2, 6]) assert.equal(lage.seatGen[i], avraknad.seatGen[i]! + 1, `plats ${i}: ett gammalt anspråk nekas`);
  assert.deepEqual([lage.me.active, lage.me.memberGen], [false, 2], 'den som förlorar sin sista plats lämnar bordet');
  assert.deepEqual(antalAktiva(lage), [tre, ett].sort());
  await bord.anslut(tva, [6]);
  assert.deepEqual((await bord.lage(tva)).me.seats, [6], 'han kan sätta sig igen med den nya generationen');
  await bord.satsa(tre, 1, 500);
  assert.equal((await bord.lage()).bets[1]!.main, 500, 'den som spelade fortsätter på sin plats');
});

test('samma platser igen, under rundan eller när den är avräknad, behåller inte en plats utan insats', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  await bord.anslut(tva, [5, 6]);
  await rundaMedAskadare(bord);
  await bord.anslut(tva, [5, 6]);
  await bord.anslut(ett, [3, 4]);
  await bord.spelaKlart();
  await bord.anslut(tva, [5, 6]);
  await bord.nasta(ett);
  const { owners, me } = await bord.lage(tva);
  assert.deepEqual(owners, [null, null, null, ett, null, null, null], 'bara den spelade platsen står kvar');
  assert.deepEqual([me.active, me.memberGen], [false, 2]);
});

test('en plats utan insats som släpps och tas igen i samma runda står kvar: det är ett val under rundan', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  await rundaMedAskadare(bord);
  await bord.anslut(ett, [3]);
  assert.equal((await bord.lage()).owners[4], null, 'släppt genast');
  await bord.anslut(ett, [3, 4]);
  await bord.spelaKlart();
  await bord.nasta(ett);
  assert.deepEqual((await bord.lage()).me.seats, [3, 4]);
});

test('ett platsbyte under rundan behåller varje plats i listan, också när en plats med en hand väljs bort', async () => {
  const spela = async (...byten: number[][]) => {
    const bord = nyttBord();
    await bord.anslut(ett, [3, 4]);
    await rundaMedAskadare(bord);
    for (const platser of byten) await bord.anslut(ett, platser);
    await bord.spelaKlart();
    await bord.nasta(ett);
    return { seats: (await bord.lage()).me.seats, slappta: slappta(bord).map(({ boxes, reason, memberEnded }) => ({ boxes, reason, memberEnded })) };
  };
  assert.deepEqual(await spela([3, 4, 5]), { seats: [3, 4, 5], slappta: [] }, 'en plats till: plats 4 är vald igen');
  assert.deepEqual(await spela([4], [3, 4]), { seats: [3, 4], slappta: [] }, 'plats 4 valdes när plats 3 valdes bort');
  assert.deepEqual(await spela([4, 5]), { seats: [4, 5], slappta: [{ boxes: [3], reason: 'boxes changed', memberEnded: false }] });
  assert.deepEqual(await spela([3, 4]), { seats: [3], slappta: [{ boxes: [4], reason: 'unplayed', memberEnded: false }] }, 'samma platser är inget val');
});

test('ett bord som sparades utan listan över ospelade platser spelar klart sin runda och behåller varje plats', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  await bord.anslut(tva, [6]);
  await bord.anslut(tre, [0]);
  await rundaMedAskadare(bord);
  bord.kontroll.mutateRoom(BORD, (rad) => { delete rad.unplayed; });
  assert.equal(Object.hasOwn(await tillstand(bord), 'unplayed'), false);
  await bord.anslut(tva, [6]);
  await lamna(bord, tre);
  await bord.spelaKlart(); // klockan släpper också den som lämnade
  assert.equal((await bord.lage(tre)).me.active, false);
  await bord.nasta(ett);
  const { phase, owners } = await bord.lage();
  assert.deepEqual([phase, owners], ['bets', [null, null, null, ett, ett, null, tva]], 'varje plats står kvar');
  assert.deepEqual(slappta(bord), []);
  assert.deepEqual((await tillstand(bord)).unplayed, {}, 'nästa fönster har den nya formen');
});

test('den som inte har satsat och lämnar mitt i rundan släpps, och nästa öppnar ändå fönstret', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [6]);
  await rundaMedAskadare(bord);
  await lamna(bord, tva);
  assert.ok(await lamnar(bord, tva));
  const avraknad = await bord.spelaKlart();
  await bord.nasta(ett);
  const lage = await bord.lage(tva);
  assert.equal(lage.phase, 'bets');
  assert.notEqual(lage.windowId, avraknad.windowId);
  assert.deepEqual(lage.owners, [null, null, null, ett, null, null, null]);
  assert.deepEqual([lage.me.active, lage.me.memberGen], [false, 2], 'avslutad en gång och inte två');
});

test('den sista ägaren som klockan släpper öppnar nästa fönster utan att låsa någon annan', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3, 4]);
  await bord.anslut(tva, [6]);
  await rundaMedAskadare(bord);
  await lamna(bord, tva);
  const avraknad = await bord.spelaKlart();
  assert.deepEqual([avraknad.phase, avraknad.owners], ['settled', [null, null, null, ett, ett, null, null]]);
  bord.tid = (await bord.lager.read.presence(BORD, ett))! + 120_000;
  await bord.tomKlockan();
  const lage = await bord.lage();
  assert.equal(lage.phase, 'bets');
  assert.notEqual(lage.windowId, avraknad.windowId);
  assert.deepEqual(lage.owners, Array(7).fill(null));
  for (const vem of [ett, tva]) {
    const { me } = await bord.lage(vem);
    assert.deepEqual([me.active, me.memberGen], [false, 2], vem);
  }
  assert.deepEqual(bord.kontroll.ticks().filter(({ kind }) => kind === 'seat.release').map(({ outcome }) => outcome), ['applied', 'applied']);
  assert.equal(bord.kontroll.stats.lockRetries, 0, 'ingen händelse behövde ett lås utanför sin plan');
});

test('nästa låser bara dem som förlorar sin sista plats, aldrig den som behåller en', async () => {
  const bord = nyttBord();
  await bord.anslut(tre, [0, 1, 2]);
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [6]);
  await bord.satsa(tre, 1, 500);
  await rundaMedAskadare(bord);
  await bord.spelaKlart();
  const lasta: (readonly string[])[] = [], { runLocked } = bord.lager;
  bord.lager.runLocked = ((...arg: Parameters<typeof runLocked>) => {
    lasta.push(arg[0].players);
    return runLocked(...arg);
  }) as typeof runLocked;
  await bord.nasta(ett);
  assert.deepEqual(lasta, [[ett, tva]], 'den tredje behåller en plats, så bara den som går och den som bad låses');
  const { owners, me } = await bord.lage(tre);
  assert.deepEqual(owners, [null, tre, null, ett, null, null, null]);
  assert.equal(me.active, true);
  assert.equal((await bord.lage(tva)).me.active, false);
});

test('klockans läsning tar bara aktiva medlemmar och deras närvaro, och kör ändå bordet där det spelas', async () => {
  const stilla = Array.from({ length: 20 }, (_, i) => `00000000-0000-4000-8000-0000000006${String(i).padStart(2, '0')}`);
  const bord = nyttBord({ bord: [BORD, ...stilla].map((id) => ({ id, versioner: [provversion()] })) });
  for (const bordId of stilla) { // bord där någon en gång har suttit
    await bord.anslut(tre, [0], { bordId });
    await bord.skicka(tre, 'leave', { memberGen: 1 }, { bordId });
  }
  await bord.anslut(tva, [4]);
  await lamna(bord, tva);
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 500);
  const { deadline } = await bord.lage();
  const { read } = bord.lager, { members, presence } = read;
  const medlemmar: unknown[] = [], narvaro: string[][] = [];
  read.members = (bordId, val) => {
    medlemmar.push(val);
    return members(bordId, val);
  };
  read.presence = (bordId, vem) => {
    narvaro.push([bordId, vem]);
    return presence(bordId, vem);
  };
  assert.deepEqual(await kommer(bord, deadline! - 1), []);
  assert.deepEqual(medlemmar, Array(21).fill({ activeOnly: true }), 'aldrig de som har lämnat');
  assert.deepEqual(narvaro, [[BORD, ett]], 'närvaron bara för den som sitter');
  bord.tid = deadline!;
  assert.deepEqual((await kommer(bord)).map(({ roomId, kind }) => [roomId, kind]), [[BORD, 'window.close']]);
  await kor(bord, 'window.close');
  assert.equal((await bord.lage()).phase, 'round');
});

// Den som lämnar, eller är borta, får inga fler val. Bordet väntar aldrig på hans hand: den stannar när turen kommer dit,
// och ett svar om försäkring som bara sådana är skyldiga blir nej direkt. Den som är kvar har alltid hela sin tid.

/** Den andra har plats 6 och 2, den första plats 4. Turen går från höger: 6, 4 och 2. */
async function rundaDarEnLamnar(gar: boolean) {
  const bord = nyttBord();
  await bord.anslut(tva, [2, 6]);
  await bord.anslut(ett, [4]);
  await bord.satsa(tva, 2, 1000);
  await bord.satsa(tva, 6, 1000);
  await bord.satsa(ett, 4, 1000);
  bord.laggSko(['10', '10', '10', '9', '9', '9', '9', '8']); // varje plats har 19 och dealern stannar på 17
  await bord.klar(tva);
  await bord.klar(ett);
  const given = await bord.lage();
  bord.tid = given.plan!.turnAt;
  assert.equal(iTurPlats(given), 6);
  const stannade: number[] = [];
  if (gar) {
    await lamna(bord, tva);
    assert.ok(await lamnar(bord, tva));
    stannade.push((await kor(bord, 'turn.autostand')).scheduledAt);
  } else await bord.gor(tva, 'stand');
  const annans = await bord.lage();
  assert.equal(iTurPlats(annans), 4);
  assert.equal(annans.actionDeadline! - annans.plan!.turnAt, given.actionDeadline! - given.plan!.turnAt, 'den som är kvar har hela sin tid');
  assert.ok(!(await slagen(bord, annans.actionDeadline! - 1)).includes('turn.autostand'), 'inget stannar åt den som är kvar');
  bord.tid = annans.actionDeadline! - 1;
  await bord.gor(ett, 'stand');
  const sista = await bord.lage();
  assert.equal(iTurPlats(sista), 2);
  if (gar) {
    bord.tid = sista.plan!.turnAt;
    stannade.push((await kor(bord, 'turn.autostand')).scheduledAt);
  } else await bord.gor(tva, 'stand');
  const spelad = await bord.lage();
  assert.equal(spelad.round!.phase, 'settled');
  bord.tid = spelad.plan!.endAt;
  await kor(bord, 'round.settle');
  return { bord, given, sista, stannade, avraknad: await bord.lage(tva), hander: (await tillstand(bord)).lastSettlement[tva]!.hander };
}

test('den som lämnar under sitt beslut får varje hand stannad när turen kommer dit, utan att bordet väntar', async () => {
  const gick = await rundaDarEnLamnar(true), stannade = await rundaDarEnLamnar(false);
  assert.deepEqual(gick.stannade, [gick.given.plan!.turnAt, gick.sista.plan!.turnAt], 'vid turen och inte när tiden är slut');
  assert.ok(gick.stannade[0]! < gick.given.actionDeadline! && gick.stannade[1]! < gick.sista.actionDeadline!);
  // Kort, sko, utbetalning och saldo är precis som för den som själv stannade.
  assert.deepEqual(gick.hander, stannade.hander);
  const { insats, ater } = gick.avraknad.me.lastSettlement!;
  assert.deepEqual({ insats, ater }, { insats: 2000, ater: 4000 });
  assert.deepEqual(gick.avraknad.me.lastSettlement, stannade.avraknad.me.lastSettlement);
  assert.deepEqual([gick.avraknad.me.available, stannade.avraknad.me.available], [102_000, 102_000], 'två 19 mot 17');
  assert.deepEqual(gick.avraknad.shoe, stannade.avraknad.shoe);
  const pengar = (bord: Provbord) => bord.kontroll.ledger().filter(({ spelarId }) => spelarId === tva).map(({ slag, belopp }) => [slag, belopp]);
  assert.deepEqual(pengar(gick.bord), pengar(stannade.bord));
  assert.deepEqual(gick.bord.kontroll.ticks().filter(({ kind }) => kind === 'turn.autostand').map(({ outcome }) => outcome), ['applied', 'applied']);
  await gick.bord.nasta(ett);
  assert.equal((await gick.bord.lage(tva)).me.active, false, 'avskedet görs efter rundan');
});

async function tvaHander(val: Bordsval, kort: readonly Valor[]): Promise<Provbord> {
  const bord = nyttBord(val);
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(tva, 4, 1000);
  bord.laggSko(kort);
  await bord.klar(ett);
  await bord.klar(tva);
  return bord;
}

test('frånvaro under det egna beslutet stannar handen genast, och den som är kvar har sin tid', async () => {
  const bord = await tvaHander({ absentMs: 5000 }, ['10', '10', '9', '9', '9', '8']);
  const given = await bord.lage();
  assert.equal(iTurPlats(given), 4);
  bord.tid = (await bord.lager.read.presence(BORD, tva))! + 5000; // den andra är borta, den första är kvar
  assert.ok(bord.tid < given.actionDeadline!);
  await bord.koordinator.seen(BORD, ett);
  assert.deepEqual(await slagen(bord), ['seat.absent']);
  await kor(bord, 'seat.absent');
  assert.ok(await lamnar(bord, tva));
  await kor(bord, 'turn.autostand');
  const annans = await bord.lage();
  assert.equal(iTurPlats(annans), 3);
  const hand = annans.round!.hands.find(({ box }) => box === 4)!;
  assert.deepEqual([hand.done, hand.cards.length], [true, 2], 'handen stannade och tog inget kort');
  assert.equal(annans.actionDeadline! - annans.plan!.turnAt, given.actionDeadline! - given.plan!.turnAt);
  bord.tid = annans.actionDeadline! - 1;
  await bord.koordinator.seen(BORD, ett);
  assert.ok(!(await slagen(bord)).includes('turn.autostand'));
  await bord.gor(ett, 'stand');
  assert.equal((await bord.lage()).round!.phase, 'settled');
});

test('den som väntar på att få lämna nekas varje kommando utom lämna, paus och vänta', async () => {
  const bord = await tvaHander({}, ['10', '10', '9', '9', '9', '8']);
  const { plan, roundId, turnSeq, windowId, actionDeadline } = await bord.lage(tva);
  bord.tid = plan!.turnAt;
  await lamna(bord, ett); // medan det är den andras tur
  const tur = { roundId, turnSeq, box: 3, handIndex: 1 };
  for (const [op, falt] of [
    ['act', { ...tur, action: 'stand' }], ['act', { ...tur, action: 'hit' }], ['insurance', { take: false, roundId, phase: 'insurance' }],
    ['bet', { seat: 3, field: 'main', chip: 500, windowId }], ['clear', { windowId }], ['ready', { windowId }], ['refill', {}], ['next', { roundId }],
  ] as const) await nekas(bord.skicka(ett, op, falt), 'LEAVING');
  await nekas(bord.anslut(ett, [3]), 'LEAVING');
  assert.equal(((await bord.skicka(ett, 'wait')).result as { waiting: boolean }).waiting, false, 'han har kvar sin plats');
  await lamna(bord, ett); // en gång till går bra
  assert.ok(((await bord.skicka(ett, 'pause')).result as { pausedUntil: number }).pausedUntil > bord.tid);
  assert.ok(await lamnar(bord, ett));
  assert.equal(iTurPlats(await bord.lage()), 4, 'den andras tur är orörd');
  assert.ok(!(await slagen(bord, actionDeadline! - 1)).includes('turn.autostand'));
});

test('försäkring som bara de som lämnar är skyldiga ett svar om blir nej direkt, och den som är kvar har hela sin tid', async () => {
  const bord = await tvaHander({}, ['10', '10', 'A', '9', '9', '7']); // dealern visar ett ess men har inte blackjack
  const erbjuden = await bord.lage();
  bord.tid = erbjuden.plan!.turnAt;
  assert.equal(erbjuden.round!.phase, 'insurance');
  await lamna(bord, tva);
  assert.ok(!(await slagen(bord, erbjuden.actionDeadline! - 1)).includes('insurance.timeout'), 'den första är skyldig ett svar och har sin tid');
  await bord.forsakra(ett, true);
  assert.equal((await bord.lage()).round!.phase, 'insurance', 'den andras svar är öppet');
  assert.equal((await kor(bord, 'insurance.timeout')).scheduledAt, erbjuden.plan!.turnAt);
  const avgjord = await bord.lage(tva);
  assert.equal(avgjord.round!.phase, 'decisions');
  assert.equal(avgjord.round!.hands.find(({ box }) => box === 4)!.insured, 0);
  assert.equal(avgjord.me.available, 99_000, 'den andra betalar ingen försäkring');
  assert.deepEqual(bord.kontroll.ledger().filter(({ slag }) => slag === 'insurance').map((r) => [r.spelarId, r.belopp]), [[ett, -500]]);
  assert.equal(iTurPlats(avgjord), 4);
  bord.tid = avgjord.plan!.turnAt;
  await kor(bord, 'turn.autostand');
  assert.equal(iTurPlats(await bord.lage()), 3);
});

// Påfyllningen ----------------------------------------------------------------------------------------------------

const pafyllningar = (bord: Provbord): number[] => bord.kontroll.ledger().filter(({ slag }) => slag === 'refill').map(({ belopp }) => belopp);

test('påfyllningens belopp är det som står i fönstrets version', async () => {
  const bord = nyttBord({ bord: [{ id: BORD, versioner: [provversion({ granser: { ...provversion().granser, pafyllningMinor: 12_300 } })] }] });
  await bord.anslut(ett, [3]);
  bord.kontroll.publish(BORD, { granser: { ...provversion().granser, pafyllningMinor: 45_600 } });
  const { result, snapshot } = await bord.skicka(ett, 'refill');
  assert.equal((result as { ledgerId: string }).ledgerId, bord.kontroll.ledger()[0]!.ledgerId);
  assert.deepEqual([pafyllningar(bord), snapshot.me.available, snapshot.settings.refill], [[12_300], 112_300, 12_300]);
  await lamna(bord, ett);
  await bord.anslut(ett, [3]); // fönstret var orört och har bundit den nya versionen
  await bord.skicka(ett, 'refill');
  assert.deepEqual(pafyllningar(bord), [12_300, 45_600]);
});

test('ett belopp i kommandot tas aldrig emot', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  for (const amount of [1, -5000, 9_999_900, '100000']) await bord.skicka(ett, 'refill', { amount, belopp: amount, refill: amount, chip: amount, take: amount });
  assert.deepEqual(pafyllningar(bord), [100_000, 100_000, 100_000, 100_000]);
  assert.equal(bord.kontroll.balance(ett), 500_000);
});

test('en spärrad, en pausad och en som inte sitter vid bordet får ingen påfyllning', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  bord.kontroll.sattStatus(ett, 'blocked');
  await bord.skicka(tva, 'pause');
  const fore = await bord.helaLagret();
  await nekas(bord.skicka(ett, 'refill'), 'REFILL_REFUSED');
  await nekas(bord.skicka(tva, 'refill'), 'PAUSED');
  await nekas(bord.skicka(tre, 'refill'), 'NOT_SEATED');
  assert.deepEqual(await bord.helaLagret(), fore);
  bord.tid += 86_400_000;
  await bord.koordinator.seen(BORD, tva);
  await bord.skicka(tva, 'refill');
  assert.equal(bord.kontroll.balance(tva), 200_000, 'när pausen är slut går det igen');

  const utan = nyttBord({ bord: [{ id: BORD, versioner: [provversion({ granser: { ...provversion().granser, pafyllningMinor: 0 } })] }] });
  await utan.anslut(ett, [3]);
  await nekas(utan.skicka(ett, 'refill'), 'REFILL_REFUSED');
  assert.equal(utan.kontroll.balance(ett), 100_000, 'ett spel kan sakna påfyllning, och det är ett nej och inget fel');
});

test('samma commandId ger en påfyllning, också när det kommer två gånger samtidigt', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  const id = { commandId: kommandoId(70_001) };
  const svar = await Promise.all([bord.skicka(ett, 'refill', {}, id), bord.skicka(ett, 'refill', {}, id)]);
  assert.deepEqual(svar.map(({ replay }) => replay).sort(), [false, true]);
  assert.deepEqual(svar[0]!.result, svar[1]!.result);
  assert.equal((await bord.skicka(ett, 'refill', {}, id)).replay, true);
  assert.deepEqual([pafyllningar(bord), bord.kontroll.balance(ett)], [[100_000], 200_000]);
  await bord.skicka(ett, 'refill');
  assert.equal(bord.kontroll.balance(ett), 300_000, 'ett nytt id är en ny påfyllning');
});
