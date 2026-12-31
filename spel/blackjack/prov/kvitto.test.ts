// Kvittot efter rundan, me.lastSettlement: spelarens händer och dealerns kort, och att beloppen är de som bokfördes.
// Rundorna spelas av den riktiga koordinatorn mot minneslagret. Urvalets egna regler prövas i lage.test.ts.
// Belopp är hela ören och skrivna för hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Atgard, Bordshand, Bordslage, Kort, Valor } from '../kontrakt/lage.ts';
import { synligtLage } from '../kontrakt/lage.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kvittotal, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva, tre } = SPELARE;
type Kvitto = NonNullable<Bordslage['me']['lastSettlement']>;
type Val = { atgarder?: readonly Atgard[]; take?: boolean; efter?: () => Promise<void> };

const tillstand = async (bord: Provbord): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand;
const synligt = async (bord: Provbord, vem: string): Promise<Bordslage> => synligtLage(await bord.lage(vem), { bordId: BORD, spelareId: vem });
const utanSerial = ({ r, s, shoeDraw }: Kort): Kort => ({ r, s, shoeDraw });
const valorer = (kort: readonly Kort[]): string => kort.map(({ r }) => r).join(' ');
/** En rad per hand: plats, nummer, kort, insats, försäkring, det handen gav tillbaka och det sidoinsatserna gav. */
const rader = ({ hands }: Kvitto): unknown[] =>
  hands!.map(({ box, handNr, cards, stake, insured, result, sideReturn }) => [box, handNr, valorer(cards), stake, insured, result, sideReturn]);

/** Spelar rundan som är satsad till avräkningen: åtgärderna i tur och ordning, sedan stanna. efter körs efter varje steg. */
async function spelaRundan(bord: Provbord, { atgarder = [], take = false, efter = async () => {} }: Val = {}): Promise<void> {
  const kvar = [...atgarder];
  await efter();
  for (let steg = 0; steg < 50; steg++) {
    const { phase, round, owners, plan } = await bord.lage();
    if (phase === 'settled') return;
    assert.ok(phase === 'round' && round);
    if (round.phase === 'insurance') {
      for (const vem of [ett, tva]) if ((await bord.lage(vem)).me.insuranceDue) await bord.forsakra(vem, take);
    } else if (round.phase === 'decisions') {
      await bord.gor(owners[round.hands[round.active]!.box]!, kvar.shift() ?? 'stand');
    } else {
      bord.tidigast(plan!.endAt);
      await bord.tomKlockan();
    }
    await efter();
  }
  throw new Error('Rundan blev aldrig avräknad.');
}
/** ett spelar ensam på plats 3 med 1000. Korten går till spelaren, dealern, spelaren och dealerns dolda, sedan i den ordning de dras. */
async function ensam(kort: readonly Valor[], { sidor = false, ...val }: Val & { sidor?: boolean } = {}): Promise<Provbord> {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  if (sidor) for (const field of ['pp', 'tp'] as const) await bord.satsa(ett, 3, 500, { field });
  bord.laggSko(kort);
  await bord.klar(ett);
  await spelaRundan(bord, val);
  return bord;
}

/**
 * Kvittot säger samma sak som bokföringen: avräkningens rad, kedjans rad och saldot. Händerna är de som kedjan bär, och
 * deras belopp ger tillsammans det som drogs och det som kom tillbaka. Dealerns kort är alla kärnans, också det som var dolt.
 * Det spelaren får genom urvalet är samma kvitto utan kortens plats före blandningen.
 */
async function stammerMedBokforingen(bord: Provbord, vem: string, saldoFore = 100_000): Promise<Kvitto> {
  const lage = await bord.lage(vem);
  const kvitto = lage.me.lastSettlement!;
  assert.deepEqual([lage.phase, lage.round, kvitto.roundId], ['settled', null, lage.roundId]);
  const avrakning = bord.kontroll.settlements().find(({ spelarId, rundaId }) => spelarId === vem && rundaId === kvitto.roundId)!;
  assert.deepEqual([kvitto.insats, kvitto.ater], [avrakning.insats, avrakning.ater], 'avräkningens rad');
  const kedjan = bord.kontroll.audit().filter(({ type, roundId }) => type === 'wallet.settlement' && roundId === kvitto.roundId)
    .map(({ payload }) => JSON.parse(payload) as { playerId: string; staked: number; returned: number; hands: Bordshand[] })
    .find(({ playerId }) => playerId === vem)!;
  assert.deepEqual([kvitto.insats, kvitto.ater, kvitto.hands], [kedjan.staked, kedjan.returned, kedjan.hands], 'kedjans rad');
  assert.equal(kvitto.hands!.reduce((n, h) => n + h.stake + h.pp + h.tp + h.insured, 0), kvitto.insats, 'händernas insatser');
  assert.equal(kvitto.hands!.reduce((n, h) => n + h.result! + h.sideReturn, 0), kvitto.ater, 'händernas belopp tillbaka');
  assert.equal(bord.kontroll.balance(vem), saldoFore - kvitto.insats + kvitto.ater, 'saldot');
  assert.ok(kvitto.hands!.length > 0 && kvitto.hands!.every(({ box }) => lage.owners[box] === vem || lage.owners[box] === null));

  const { dealer, holeCard } = (await tillstand(bord)).game.round!;
  assert.deepEqual(kvitto.dealer, dealer);
  assert.deepEqual(kvitto.dealer![1], holeCard, 'det dolda kortet är vänt');

  const visat = (await synligt(bord, vem)).me.lastSettlement!;
  const utan = { ...kvitto, hands: kvitto.hands!.map((hand) => ({ ...hand, cards: hand.cards.map(utanSerial) })), dealer: kvitto.dealer!.map(utanSerial) };
  assert.deepEqual(visat, utan);
  assert.ok(!JSON.stringify(visat).includes('serial') && JSON.stringify(kvitto).includes('serial'));
  return visat;
}

test('en delad hand: kvittot bär båda händerna med nummer, kort och utfall, och dealerns alla kort', async () => {
  // Två åttor mot en sexa. Delningen ger 18 och 17, och dealern drar till 17: den ena vinner och den andra får sin insats.
  const bord = await ensam(['8', '6', '8', '10', 'K', '9', 'A'], { atgarder: ['split'] });
  const kvitto = await stammerMedBokforingen(bord, ett);
  assert.deepEqual(kvittotal(kvitto), { roundId: kvitto.roundId, insats: 2000, ater: 3000 });
  assert.deepEqual(rader(kvitto).sort(), [[3, 1, '8 K', 1000, 0, 2000, 0], [3, 2, '8 9', 1000, 0, 1000, 0]]);
  assert.deepEqual(kvitto.hands!.map(({ splitFrom, done }) => [splitFrom, done]), [[3, true], [3, true]]);
  assert.equal(valorer(kvitto.dealer!), '6 10 A');
});

test('försäkring: kvittot bär den i handen, vunnen med dealerns blackjack och förlorad utan', async () => {
  const vunnen = await stammerMedBokforingen(await ensam(['8', 'A', '8', 'K'], { take: true }), ett);
  assert.deepEqual([kvittotal(vunnen), rader(vunnen), valorer(vunnen.dealer!)], [
    { roundId: vunnen.roundId, insats: 1500, ater: 1500 }, [[3, 1, '8 8', 1000, 500, 1500, 0]], 'A K',
  ]);
  const forlorad = await stammerMedBokforingen(await ensam(['10', 'A', '10', '8'], { take: true }), ett);
  assert.deepEqual([kvittotal(forlorad), rader(forlorad), valorer(forlorad.dealer!)], [
    { roundId: forlorad.roundId, insats: 1500, ater: 2000 }, [[3, 1, '10 10', 1000, 500, 2000, 0]], 'A 8',
  ]);
  const utan = await stammerMedBokforingen(await ensam(['10', 'A', '10', '8']), ett);
  assert.deepEqual(rader(utan), [[3, 1, '10 10', 1000, 0, 2000, 0]]);
});

test('spelaren förlorar allt: kvittot har handen, sidoinsatserna och dealerns vända kort, med noll tillbaka', async () => {
  // 16 som drar en kung. Dealern vänder sitt dolda kort men drar inget. Ingen av sidoinsatserna ger något.
  const bord = await ensam(['10', '10', '6', '9', 'K'], { sidor: true, atgarder: ['hit'] });
  const kvitto = await stammerMedBokforingen(bord, ett);
  assert.deepEqual(kvittotal(kvitto), { roundId: kvitto.roundId, insats: 2000, ater: 0 });
  assert.deepEqual(rader(kvitto), [[3, 1, '10 6 K', 1000, 0, 0, 0]]);
  const [hand] = kvitto.hands!;
  assert.deepEqual([hand!.busted, hand!.pp, hand!.tp, hand!.sideResults!.pp!.returned, hand!.sideResults!.tp!.returned], [true, 500, 500, 0, 0]);
  assert.equal(valorer(kvitto.dealer!), '10 9');
  assert.equal(bord.kontroll.balance(ett), 98_000);
});

test('sidoinsatsen som vinner står i handen, och summan är den som bokfördes', async () => {
  // Två åttor i olika färg ger 6:1 på 500. Handen förlorar med 16 mot 19.
  const kvitto = await stammerMedBokforingen(await ensam(['8', '9', '8', 'K'], { sidor: true }), ett);
  assert.deepEqual([kvittotal(kvitto), rader(kvitto)], [{ roundId: kvitto.roundId, insats: 2000, ater: 3500 }, [[3, 1, '8 8', 1000, 0, 0, 3500]]]);
});

test('före bokföringen når inget ur rundan kvittot: det förra står kvar orört genom nästa runda, också medan den väntar på avräkningen', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  let forra: Record<string, Kvitto | null> = { [ett]: null, [tva]: null, [tre]: null };
  let [steg, vantade] = [0, 0];
  /** Varje läge under rundan: kvittot är det som stod där när rundan började, rått och genom urvalet. */
  const efter = async (): Promise<void> => {
    for (const vem of [ett, tva, tre]) {
      const ratt = await bord.lage(vem);
      if (ratt.phase !== 'round') continue;
      steg++;
      assert.deepEqual(ratt.me.lastSettlement, forra[vem], `steg ${steg}`);
      assert.notEqual(ratt.me.lastSettlement?.roundId, ratt.roundId);
      const { holeCard } = (await tillstand(bord)).game.round!;
      const visat = (await synligt(bord, vem)).me.lastSettlement;
      for (const { shoeDraw } of visat?.dealer ?? []) assert.notEqual(shoeDraw, holeCard!.shoeDraw, 'rundans dolda kort');
      // Rundan är avgjord och det dolda kortet ligger bland dealerns kort i tillståndet, men pengarna är inte bokförda.
      if (ratt.round!.phase === 'settled' && ratt.round!.dealer.length > 1) vantade++;
    }
  };
  for (const [insats, kort] of [[1000, ['10', '10', '9', '6', '10', 'A']], [2500, ['9', '10', '10', '7', '10', '5']]] as const) {
    await bord.satsa(ett, 3, insats);
    await bord.satsa(tva, 4, insats);
    bord.laggSko(kort);
    const saldon = [ett, tva].map((vem) => bord.kontroll.balance(vem));
    await bord.klar(ett);
    await bord.klar(tva);
    await spelaRundan(bord, { efter });
    await stammerMedBokforingen(bord, ett, saldon[0]);
    await stammerMedBokforingen(bord, tva, saldon[1]);
    forra = { [ett]: (await bord.lage(ett)).me.lastSettlement, [tva]: (await bord.lage(tva)).me.lastSettlement, [tre]: null };
    assert.equal(forra[ett]!.roundId, (await bord.lage()).roundId);
    bord.tidigast((await bord.lage()).plan!.endAt);
    await bord.nasta(ett);
    // I nästa insatsfönster står kvittot kvar, med händerna och dealerns kort.
    assert.deepEqual([(await bord.lage(ett)).phase, (await bord.lage(ett)).me.lastSettlement], ['bets', forra[ett]]);
  }
  assert.ok(steg > 12 && vantade >= 6, `${steg} lägen under rundorna, ${vantade} väntade på avräkningen`);
});

test('en annan spelares avräkning syns aldrig i mitt läge: bara mina händer, och ingenting åt den som inte spelade', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4, 5]);
  await bord.anslut(tre, [0]);
  await bord.satsa(ett, 3, 1000);
  for (const plats of [4, 5]) await bord.satsa(tva, plats, 2500);
  // Korten går till plats 5, 4, 3 och dealern: 20, 19 och 18 mot dealerns 19.
  bord.laggSko(['10', '10', '10', '10', 'K', '9', '8', '9']);
  await bord.klar(ett);
  await bord.klar(tva);
  await spelaRundan(bord);
  const mitt = await stammerMedBokforingen(bord, ett);
  const hans = await stammerMedBokforingen(bord, tva);
  assert.deepEqual([rader(mitt), rader(hans)], [[[3, 1, '10 8', 1000, 0, 0, 0]], [[4, 1, '10 9', 2500, 0, 2500, 0], [5, 1, '10 K', 2500, 0, 5000, 0]]]);
  assert.deepEqual(mitt.dealer, hans.dealer);
  // Inget av den andres kort, belopp eller kvitto står någonstans i mitt läge, varken rått eller genom urvalet.
  const andras = hans.hands!.flatMap(({ cards }) => cards.map(({ shoeDraw }) => shoeDraw));
  for (const lage of [await bord.lage(ett), await synligt(bord, ett)]) {
    const text = JSON.stringify(lage);
    for (const drag of andras) assert.ok(!text.includes(`"shoeDraw":${drag}}`) && !text.includes(`"shoeDraw":${drag},`), `kort ${drag}`);
    assert.deepEqual([text.split('"lastSettlement"').length, text.split('"hands"').length], [2, 2]);
  }
  for (const vem of [tre, SPELARE.fyra]) assert.equal((await synligt(bord, vem)).me.lastSettlement, null);
});

test('ett bord som sparades innan kvittot bar dealerns kort går att läsa, och nästa runda går att spela', async () => {
  const bord = await ensam(['10', '10', '9', '8']);
  const { hands, dealer, ...tal } = (await bord.lage(ett)).me.lastSettlement!;
  assert.equal(dealer!.length, 2);
  bord.kontroll.mutateRoom(BORD, (rad) => {
    for (const kvitto of Object.values((rad as unknown as Bordstillstand).lastSettlement)) delete (kvitto as { dealer?: unknown }).dealer;
  });
  bord.starta();
  assert.deepEqual((await bord.lage(ett)).me.lastSettlement, { ...tal, hands, dealer: [] });
  const visat = (await synligt(bord, ett)).me.lastSettlement!;
  assert.deepEqual([kvittotal(visat), visat.hands!.length, visat.dealer], [tal, 1, []]);

  bord.tidigast((await bord.lage()).plan!.endAt);
  await bord.nasta(ett);
  await bord.satsa(ett, 3, 1000);
  bord.laggSko(['10', '10', '9', '7']);
  await bord.klar(ett);
  await spelaRundan(bord);
  const nytt = await stammerMedBokforingen(bord, ett, 101_000);
  assert.deepEqual([nytt.roundId === tal.roundId, valorer(nytt.dealer!)], [false, '10 7']);
});

test('slumpade rundor på sju platser med delningar och sidoinsatser: varje kvitto stämmer med bokföringen', async () => {
  let [hander, delade] = [0, 0];
  for (let fro = 0; fro < 12; fro++) {
    const bord = nyttBord({ random: deterministicRandom(`kvittot ${fro}`) });
    bord.kontroll.fund(ett, 10_000_000);
    const saldo = bord.kontroll.balance(ett);
    await bord.anslut(ett, [0, 1, 2, 3, 4, 5, 6]);
    for (let plats = 0; plats < 7; plats++) for (const field of ['main', 'pp', 'tp'] as const) await bord.satsa(ett, plats, 500, { field });
    await bord.klar(ett);
    for (let steg = 0; ; steg++) {
      const { phase, round, plan, me } = await bord.lage();
      if (phase === 'settled') break;
      if (me.insuranceDue) await bord.forsakra(ett, fro % 2 === 0);
      else if (round!.phase === 'decisions') await bord.gor(ett, round!.legalActions.includes('split') ? 'split' : round!.legalActions[(fro + steg) % round!.legalActions.length]!);
      else {
        bord.tidigast(plan!.endAt);
        await bord.tomKlockan();
      }
    }
    const kvitto = await stammerMedBokforingen(bord, ett, saldo);
    hander += kvitto.hands!.length;
    delade += kvitto.hands!.filter(({ handNr }) => handNr > 1).length;
  }
  assert.ok(hander > 84 && delade > 3, `${hander} händer, varav ${delade} delade`);
});
