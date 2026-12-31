// Urvalen: det en spelare får se av läget och av presentationen. Rundorna spelas av den riktiga koordinatorn.
// Ett fall ur en gammal provfil har filen och raden i en kommentar. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import type { Utkorgsrad } from '@scout/grund-spelbord/portar';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Handelse } from '../kontrakt/handelser.ts';
import { synligPresentation } from '../kontrakt/handelser.ts';
import type { Atgard, Bordslage, Valor } from '../kontrakt/lage.ts';
import { KontraktFel, synligtLage } from '../kontrakt/lage.ts';
import { oversattPresentation } from '../spelbord/oversattare.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
const ANNAT_BORD = '00000000-0000-4000-8000-00000000f001';
const spelarnr = (nr: number): string => `00000000-0000-4000-a000-${nr.toString(16).padStart(12, '0')}`;

type Post = Record<string, any>;
const synligt = (ratt: unknown, spelareId: string = ett): Bordslage => synligtLage(ratt, { bordId: BORD, spelareId });
const nekas = (gor: () => unknown, vad?: string): void =>
  assert.throws(gor, (fel: unknown) => fel instanceof KontraktFel && fel.kod === 'lage_ogiltigt' && fel.message === 'lage_ogiltigt', vad);
const tillstand = async (bord: Provbord): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand;

/** Fryser på djupet, så att en ändring av indata kastar. */
function frys<T>(varde: T): T {
  if (typeof varde === 'object' && varde !== null) Object.values(Object.freeze(varde)).forEach(frys);
  return varde;
}
/** Varje objekt i värdet får ett fält till som aldrig får följa med ut. */
function medHemligt(varde: unknown): unknown {
  if (Array.isArray(varde)) return varde.map(medHemligt);
  if (typeof varde !== 'object' || varde === null) return varde;
  return { ...Object.fromEntries(Object.entries(varde).map(([namn, del]) => [namn, medHemligt(del)])), hemligt: { serial: 'hemligt' } };
}
/** Varje objekt i värdet, uppifrån och ned. */
function* objekten(varde: unknown): Generator<Post> {
  if (typeof varde !== 'object' || varde === null) return;
  if (!Array.isArray(varde)) yield varde;
  for (const del of Object.values(varde)) yield* objekten(del);
}

// Rundorna -------------------------------------------------------------------------------------------------------

type Scen = { namn: string; kort: readonly Valor[]; atgarder?: readonly Atgard[]; forsakrar?: readonly string[] };
/** ett har plats 2 och 3 med sidoinsats på båda, tva plats 5. Korten går till plats 5, 3, 2 och dealern, två varv. */
const SCENER: readonly Scen[] = [
  {
    namn: 'delning, dubbling, kort och dealerns extrakort', kort: ['10', '8', '5', '6', '9', '8', '6', '10', '3', '10', '10', '4', '2'],
    atgarder: ['stand', 'split', 'stand', 'double', 'hit', 'stand'],
  },
  { namn: 'försäkring som förlorar', kort: ['10', '9', '9', 'A', '9', '9', '8', '7'], forsakrar: [ett] },
  { namn: 'försäkring som vinner', kort: ['10', '9', '9', 'A', '9', '9', '8', 'K'], forsakrar: [ett] },
  { namn: 'dealerns blackjack direkt i given', kort: ['10', '9', '9', 'K', '9', '9', '8', 'A'] },
  { namn: 'alla spricker', kort: ['10', '10', '10', '6', '6', '6', '6', '9', '10', '10', '10'], atgarder: ['hit', 'hit', 'hit'] },
];

/** Spelar en runda. efter körs när allt är satsat och efter varje steg, till och med avräkningen. */
async function spela({ kort, atgarder = [], forsakrar = [] }: Scen, efter: (bord: Provbord) => Promise<void> = async () => {}): Promise<Provbord> {
  const bord = nyttBord();
  await bord.anslut(ett, [2, 3]);
  await bord.anslut(tva, [5]);
  for (const plats of [2, 3]) {
    await bord.satsa(ett, plats, 1000);
    for (const field of ['pp', 'tp'] as const) await bord.satsa(ett, plats, 500, { field });
  }
  await bord.satsa(tva, 5, 2500);
  bord.laggSko(kort);
  await efter(bord);
  await bord.klar(ett);
  await bord.klar(tva);
  await efter(bord);
  const kvar = [...atgarder];
  for (let steg = 0; steg < 50; steg++) {
    const { phase, round, owners, plan } = await bord.lage();
    if (phase === 'settled') return bord;
    assert.ok(phase === 'round' && round);
    if (round.phase === 'insurance') {
      for (const vem of [ett, tva]) {
        await bord.forsakra(vem, forsakrar.includes(vem));
        await efter(bord);
      }
    } else if (round.phase === 'decisions') {
      await bord.gor(owners[round.hands[round.active]!.box]!, kvar.shift() ?? 'stand');
      await efter(bord);
    } else {
      bord.tidigast(plan!.endAt);
      await bord.tomKlockan();
      await efter(bord);
    }
  }
  throw new Error('Rundan blev aldrig klar.');
}
/** Rundan är avgjord men pengarna är inte bokförda: läget precis före avräkningen. */
async function foreAvrakningen(scen: Scen): Promise<Post> {
  let ratt: Post | undefined;
  await spela(scen, async (bord) => {
    const lage = await bord.lage();
    if (lage.phase === 'round' && lage.round!.phase === 'settled') ratt = lage;
  });
  assert.ok(ratt, 'rundan väntade aldrig på avräkningen');
  return ratt;
}
/** Samma läge efter bokföringen, om rundan hade stått kvar i det. Då syns varje fält. */
const alltSyns = async (scen: Scen = SCENER[0]!): Promise<Post> => ({ ...(await foreAvrakningen(scen)), phase: 'settled' });
const presentationer = (bord: Provbord): unknown[] => bord.kontroll.outbox().map((rad: Utkorgsrad) => oversattPresentation(rad));

// Det dolda ------------------------------------------------------------------------------------------------------

for (const scen of SCENER) {
  test(`en hel runda, steg för steg: inget resultat och inget dolt kort före avräkningen, ${scen.namn}`, async () => {
    let [steg, vantade, resultat, sidoutfall, kvitton] = [0, 0, 0, 0, 0];
    await spela(scen, async (bord) => {
      const { game } = await tillstand(bord);
      for (const vem of [ett, tva, SPELARE.tre]) {
        const ratt = await bord.lage(vem);
        const lage = synligt(ratt, vem);
        for (const { serial } of objekten(lage)) assert.equal(serial, undefined, 'kortets plats före blandningen');
        for (const ord of ['holeCard', 'nonce', 'samples', 'proof', 'ledgerId']) assert.ok(!JSON.stringify(lage).includes(ord), ord);
        // Skons dragningar följer aldrig med. Ordet står bara i kvittots sidoresultat, och pekar där på spelarens egna kort och dealerns öppna.
        const kvitto = lage.me.lastSettlement;
        const sidor = (kvitto?.hands ?? []).flatMap(({ sideResults }) => Object.values(sideResults ?? {}));
        assert.deepEqual([...objekten(lage)].filter((en) => Object.hasOwn(en, 'draws')), sidor);
        const egna = [...(kvitto?.hands ?? []).flatMap(({ cards }) => cards), ...(kvitto?.dealer ?? []).slice(0, 1)].map(({ shoeDraw }) => shoeDraw);
        for (const { draws } of sidor) assert.ok(draws.every((drag) => egna.includes(drag)), `sidoresultatet pekar på ${draws.join(' ')}`);
        kvitton += sidor.length;
        if (lage.phase !== 'round') continue;
        steg++;

        for (const hand of [...lage.round!.hands, ...lage.round!.boxes]) {
          assert.deepEqual([hand.result, hand.sideReturn, hand.sideLabels, Object.hasOwn(hand, 'sideResults')], [null, 0, [], false]);
          assert.equal(Object.hasOwn(hand, 'insuranceReturn'), false);
        }
        const kort = [...objekten(lage)].filter((en) => Object.hasOwn(en, 'r')).map(({ r, s, shoeDraw }) => ({ r, s, shoeDraw }));
        const { hands, dealer, holeCard } = game.round!;
        const oppna = [...hands.flatMap(({ cards }) => cards), dealer[0]!].map(({ r, s, shoeDraw }) => ({ r, s, shoeDraw }));
        for (const visat of kort) assert.ok(oppna.some((en) => isDeepStrictEqual(en, visat)), `kort ${visat.shoeDraw} är inte öppet`);
        assert.deepEqual(lage.round!.dealer.map(({ shoeDraw }) => shoeDraw), [dealer[0]!.shoeDraw]);
        assert.equal(lage.round!.holeDraw, holeCard!.shoeDraw, 'platsen i skon säger inget om kortet');
        assert.notEqual(lage.me.lastSettlement?.roundId, lage.roundId);

        // Det provet ska dölja finns i det råa läget. Annars hade provet inget att fånga.
        sidoutfall += ratt.round!.hands.filter(({ sideResults }) => sideResults?.pp).length;
        if (ratt.round!.phase !== 'settled') continue;
        vantade++;
        resultat += ratt.round!.hands.filter(({ result }) => result !== null).length;
        assert.ok(ratt.round!.dealer.length > 1, 'dealerns dolda kort ligger i det råa läget');
        assert.deepEqual([lage.round!.phase, lage.round!.legalActions], ['dealer', []]);
      }
    });
    assert.ok(steg > 0 && vantade > 0 && resultat > 0 && sidoutfall > 0, `steg ${steg}, väntade ${vantade}, resultat ${resultat}, sidor ${sidoutfall}`);
    assert.equal(kvitton, 4, 'efter avräkningen bär kvittot båda sidoinsatserna på de två platserna');
  });
}

test('slumpade rundor på sju platser: varje läge och presentation går igenom, utan resultat före avräkningen', async () => {
  let [lagen, delade] = [0, 0];
  for (let fro = 0; fro < 20; fro++) {
    const bord = nyttBord({ random: deterministicRandom(`urvalen ${fro}`) });
    bord.kontroll.fund(ett, 10_000_000);
    await bord.anslut(ett, [0, 1, 2, 3, 4, 5, 6]);
    for (let plats = 0; plats < 7; plats++) for (const field of ['main', 'pp', 'tp'] as const) await bord.satsa(ett, plats, 500, { field });
    await bord.klar(ett);
    for (let steg = 0; ; steg++) {
      const ratt = await bord.lage();
      const { phase, round, plan, me } = synligt(ratt);
      lagen++;
      if (phase === 'settled') break;
      assert.ok(round!.hands.every((hand) => hand.result === null && hand.sideReturn === 0) && round!.dealer.length === 1, `frö ${fro}, steg ${steg}`);
      delade = Math.max(delade, round!.hands.length);
      if (me.insuranceDue) await bord.forsakra(ett, fro % 2 === 0);
      // Delar så ofta det går, och annars ett val som beror på fröet och steget.
      else if (round!.phase === 'decisions') await bord.gor(ett, round!.legalActions.includes('split') ? 'split' : round!.legalActions[(fro + steg) % round!.legalActions.length]!);
      else {
        bord.tidigast(plan!.endAt);
        await bord.tomKlockan();
      }
    }
    for (const ratt of presentationer(bord)) assert.ok(synligPresentation(ratt, BORD));
  }
  assert.ok(lagen > 200 && delade > 8, `${lagen} lägen och högst ${delade} händer`);
});

test('efter avräkningen syns det spelaren satsade och fick tillbaka, och saldot är bokfört', async () => {
  const bord = await spela(SCENER[0]!);
  for (const vem of [ett, tva]) {
    const lage = synligt(await bord.lage(vem), vem);
    const rad = bord.kontroll.settlements().find(({ spelarId }) => spelarId === vem)!;
    assert.equal(lage.phase, 'settled');
    const { hands, dealer, ...tal } = lage.me.lastSettlement!;
    assert.deepEqual(tal, { roundId: lage.roundId, insats: rad.insats, ater: rad.ater });
    assert.equal(lage.me.available, 100_000 - rad.insats + rad.ater);
    // Rundan är betald, och koordinatorn lämnar den aldrig efter det. Utfallet per hand och dealerns kort står i kvittot.
    assert.equal(lage.round, null);
    assert.deepEqual([hands!.map(({ box }) => box), dealer!.length], [vem === ett ? [2, 3, 3] : [5], 3]);
    assert.equal(hands!.reduce((n, { result, sideReturn }) => n + result! + sideReturn, 0), rad.ater);
  }
});

test('ett bokfört resultat döljs inte: handens utfall, sidoinsatserna och dealerns alla kort följer med', async () => {
  for (const scen of SCENER) {
    const ratt = await alltSyns(scen);
    for (const phase of ['settled', 'bets']) {
      const { round } = synligt({ ...ratt, phase });
      assert.equal(round!.phase, 'settled');
      assert.deepEqual(round!.dealer.map(({ shoeDraw }) => shoeDraw), ratt.round.dealer.map((kort: Post) => kort.shoeDraw));
      for (const lista of ['hands', 'boxes'] as const) {
        const utfall = (hander: readonly Post[]) => hander.map(({ result, sideReturn, sideLabels, sideResults }) => ({ result, sideReturn, sideLabels, sideResults }));
        assert.deepEqual(utfall(round![lista]), utfall(ratt.round[lista]));
      }
    }
  }
});

test('rundan som väntar på avräkningen visas som dealerns tur, utan val och utan kort från det dolda och framåt', async () => {
  const ratt = await foreAvrakningen(SCENER[0]!);
  assert.equal(ratt.round.dealer.length, 3);
  const { round } = synligt({ ...ratt, round: { ...ratt.round, legalActions: ['hit', 'stand'] } });
  assert.deepEqual([round!.phase, round!.legalActions, round!.dealer.length, round!.holeDraw], ['dealer', [], 1, ratt.round.holeDraw]);
  const utanPlats = structuredClone(ratt);
  delete utanPlats.round.holeDraw;
  assert.deepEqual(synligt(utanPlats).round!.dealer, [], 'utan det dolda kortets plats visas inget av dealerns kort');
});

test('dealerns dolda kort före rundans slut fäller läget, i varje fas av rundan', async () => {
  const ratt = await foreAvrakningen(SCENER[0]!);
  const { round } = ratt;
  for (const phase of ['dealing', 'insurance', 'decisions', 'dealer']) {
    const med = (dealer: unknown, andrat: Post = {}): Post => ({ ...ratt, round: { ...round, phase, dealer, ...andrat } });
    assert.equal(synligt(med(round.dealer.slice(0, 1))).round!.dealer.length, 1);
    nekas(() => synligt(med(round.dealer.slice(0, 2))), `${phase}: det dolda kortet`);
    nekas(() => synligt(med([round.dealer[0], round.dealer[2]])), `${phase}: ett kort efter det dolda`);
    nekas(() => synligt(med(round.dealer.slice(0, 1), { holeDraw: undefined })), `${phase}: okänt vilket som är dolt`);
    nekas(() => synligt({ ...med(round.dealer.slice(0, 2)), phase: 'settled' }), `${phase}: bordets fas ändrar inget`);
  }
});

// Kvittot --------------------------------------------------------------------------------------------------------

/** Kvittot som det ska se ut när rundan i läget är bokförd: händerna på platserna och dealerns alla kort, som de sparas. */
const kvittoFor = (ratt: Post, platser: readonly number[] = [2, 3]): Post => {
  const hands = ratt.round.hands.filter(({ box }: Post) => platser.includes(box));
  return {
    roundId: ratt.roundId, insats: hands.reduce((n: number, h: Post) => n + h.stake + h.pp + h.tp + h.insured, 0),
    ater: hands.reduce((n: number, h: Post) => n + h.result + h.sideReturn, 0), hands, dealer: ratt.round.dealer,
  };
};
const medKvitto = (ratt: Post, kvitto: unknown): Post => ({ ...ratt, me: { ...ratt.me, lastSettlement: kvitto } });

test('kvittot bär spelarens händer med utfallet och dealerns alla kort, som en avräknad runda och utan kortens plats före blandningen', async () => {
  for (const scen of SCENER) {
    const ratt = await alltSyns(scen);
    const kvitto = kvittoFor(ratt);
    assert.ok(kvitto.hands.length >= 2 && kvitto.dealer.length >= 2 && kvitto.dealer[0].serial > 0, 'det råa kvittot har händer, dolt kort och serial');
    const { round, me } = synligt(medKvitto(ratt, medHemligt(kvitto)));
    // Samma form som rundan: klienten ritar en avräknad hand med samma kod som en pågående.
    assert.deepEqual(me.lastSettlement, {
      roundId: ratt.roundId, insats: kvitto.insats, ater: kvitto.ater, hands: round!.hands.filter(({ box }) => box !== 5), dealer: round!.dealer,
    });
    assert.ok(me.lastSettlement!.hands!.every(({ result }) => result !== null));
    for (const { serial, hemligt } of objekten(me.lastSettlement)) assert.deepEqual([serial, hemligt], [undefined, undefined]);
  }
});

test('kvittot för rundan på bordet fäller läget tills pengarna är bokförda, med eller utan händer', async () => {
  const ratt = await foreAvrakningen(SCENER[0]!);
  assert.equal(ratt.phase, 'round');
  const kvitto = kvittoFor(ratt);
  const forra = { ...kvitto, roundId: spelarnr(7) };
  nekas(() => synligt(medKvitto(ratt, kvitto)), 'resultatet och dealerns dolda kort före bokföringen');
  nekas(() => synligt(medKvitto(ratt, { roundId: ratt.roundId, insats: kvitto.insats, ater: kvitto.ater })), 'bara summan säger också hur det gick');
  assert.equal(synligt(medKvitto(ratt, forra)).me.lastSettlement!.dealer!.length, 3, 'den förra rundans kvitto står kvar under nästa');
  for (const phase of ['settled', 'bets']) assert.equal(synligt({ ...medKvitto(ratt, kvitto), phase }).me.lastSettlement!.roundId, ratt.roundId);
});

test('ett läge som sparades innan kvittot bar händer och kort går att läsa, och en hand utan utfall fäller det', async () => {
  const ratt = await alltSyns();
  const { hands, dealer, ...gammalt } = kvittoFor(ratt);
  assert.deepEqual(synligt(medKvitto(ratt, gammalt)).me.lastSettlement, gammalt);
  assert.deepEqual(synligt(medKvitto(ratt, { ...gammalt, hands: [], dealer: [] })).me.lastSettlement, { ...gammalt, hands: [], dealer: [] });
  assert.equal(Object.hasOwn(synligt(medKvitto(ratt, { ...gammalt, dealer })).me.lastSettlement!, 'hands'), false);
  for (const trasigt of [
    { hands: [{ ...hands[0], result: null }] }, { hands: null }, { dealer: null }, { hands: {} }, { dealer: [{ r: 'A', s: '♠' }] },
    { hands: Array.from({ length: 29 }, () => hands[0]) }, { dealer: Array.from({ length: 33 }, () => dealer[0]) },
  ]) nekas(() => synligt(medKvitto(ratt, { ...gammalt, hands, dealer, ...trasigt })), JSON.stringify(trasigt).slice(0, 60));
});

test('en annan spelares kvitto syns aldrig: varken i listan över spelare eller för den som läget inte gäller', async () => {
  const ratt = await alltSyns();
  const annans = kvittoFor(ratt, [5]);
  const players = ratt.players.map((en: Post) => ({ ...en, lastSettlement: annans, me: { lastSettlement: annans } }));
  const lage = synligt({ ...medKvitto(ratt, kvittoFor(ratt)), players, lastSettlement: annans, settlements: { [tva]: annans } });
  assert.deepEqual(lage.me.lastSettlement!.hands!.map(({ box }) => box).sort(), [2, 3, 3]);
  assert.deepEqual(lage.players.map((en) => Object.keys(en).sort()), ratt.players.map(() => ['id', 'leaving', 'online', 'ready', 'seats']));
  assert.deepEqual(Object.keys(lage).filter((namn) => /settle/i.test(namn)), []);
  nekas(() => synligt(medKvitto(ratt, annans), tva), 'läget gäller en annan spelare');
});

// Ångra och försäkringen ------------------------------------------------------------------------------------------

const VINNER = SCENER.find(({ namn }) => namn === 'försäkring som vinner')!;
/** Halva insatsen på varje egen ruta, som spelservern reserverar den. */
const MITT_SVAR = [{ box: 2, insats: 500 }, { box: 3, insats: 500 }];
/** Fälten som en äldre spelserver inte skickar, tillagda på varje plats där de får stå. gav är det varje försäkring gav tillbaka. */
function medNya(ratt: Post, me: Post = {}, gav = 0): Post {
  const med = (hands: Post[]): Post[] => hands.map((hand) => ({ ...hand, insuranceReturn: hand.insured > 0 ? gav : 0 }));
  const { round, me: jag } = ratt, kvitto = jag.lastSettlement;
  return {
    ...ratt, round: round && { ...round, hands: med(round.hands), boxes: med(round.boxes) },
    me: { ...jag, lastSettlement: kvitto && { ...kvitto, hands: med(kvitto.hands) }, ...me },
  };
}
/** Samma värde utan de fälten, på varje nivå. */
const utanNya = <T>(varde: T): T =>
  JSON.parse(JSON.stringify(varde, (namn, del: unknown) => (['kanAngra', 'insurance', 'insuranceReturn'].includes(namn) ? undefined : del))) as T;
/** Lägena där jag har tackat ja till försäkring och den andra inte har svarat, för oss båda. */
async function mittIFragan(): Promise<{ mitt: Post; andras: Post }> {
  let lagen: { mitt: Post; andras: Post } | undefined;
  await spela(VINNER, async (bord) => {
    const [mitt, andras] = [await bord.lage(ett), await bord.lage(tva)];
    if (mitt.round?.phase === 'insurance' && !mitt.me.insuranceDue && andras.me.insuranceDue) lagen = { mitt, andras };
  });
  return lagen ?? assert.fail('ingen väntade på den andras svar');
}

test('läget säger om det finns något att ångra, och bara ja eller nej duger', async () => {
  const bord = nyttBord();
  await bord.anslut(ett, [2]);
  const ratt = await bord.lage() as Post;
  for (const kanAngra of [true, false]) assert.equal(synligt(medNya(ratt, { kanAngra })).me.kanAngra, kanAngra);
  for (const kanAngra of [null, 0, 1, 'true', []]) nekas(() => synligt(medNya(ratt, { kanAngra })), String(kanAngra));
});

test('mitt svar om försäkring står i mitt läge medan de andra väntar: beloppet per ruta, och en tom lista för nej', async () => {
  const { mitt } = await mittIFragan();
  assert.ok(mitt.round.hands.every(({ insured }: Post) => insured === 0), 'handen bär det först när alla har svarat');
  const svaret = (insurance: unknown) => synligt(medNya(mitt, { insurance })).me.insurance;
  assert.deepEqual(svaret(medHemligt(MITT_SVAR)), MITT_SVAR);
  assert.deepEqual(svaret([]), []);
  for (const trasigt of [
    null, true, 500, {}, [500], [{ box: 2 }], [{ insats: 500 }], [{ box: 7, insats: 500 }], [{ box: 2, insats: 0 }], [{ box: 2, insats: -500 }],
    [{ box: 2, insats: 0.5 }], [MITT_SVAR[0], MITT_SVAR[0]], Array.from({ length: 8 }, () => MITT_SVAR[0]),
  ]) nekas(() => svaret(trasigt), JSON.stringify(trasigt));
});

test('en annan spelares svar når mig aldrig förrän alla har svarat', async () => {
  const { mitt, andras } = await mittIFragan();
  nekas(() => synligt(medNya(mitt, { insurance: [...MITT_SVAR, { box: 5, insats: 1250 }] })), 'den andras ruta i mitt svar');
  nekas(() => synligt(medNya(andras, { insurance: MITT_SVAR }), tva), 'mitt svar i den andras läge');
  for (const lista of ['hands', 'boxes'] as const) {
    const round = { ...andras.round, [lista]: andras.round[lista].map((hand: Post) => ({ ...hand, insured: [2, 3].includes(hand.box) ? 500 : 0 })) };
    nekas(() => synligt({ ...andras, round }, tva), `mitt svar på handen i ${lista}, som alla ser`);
    // När alla har svarat visar servern beloppen för alla.
    const visat = synligt({ ...andras, round: { ...round, phase: 'decisions' } }, tva).round![lista];
    assert.deepEqual(visat.flatMap(({ box, insured }) => (insured > 0 ? [{ box, insats: insured }] : [])), MITT_SVAR);
  }
  const overallt = { insurance: { [ett]: true }, players: andras.players.map((en: Post) => ({ ...en, insurance: MITT_SVAR })) };
  assert.deepEqual(synligt({ ...andras, ...overallt }, tva), synligt(andras, tva), 'ett svar utanför me läses aldrig');
});

test('kvittot säger vad försäkringen gav för varje hand, och före bokföringen syns det aldrig', async () => {
  const avgjord = await foreAvrakningen(VINNER);
  const kvitto = kvittoFor(avgjord);
  assert.deepEqual(kvitto.hands.map(({ insured, result }: Post) => [insured, result]), [[500, 1500], [500, 1500]], 'handen förlorade och försäkringen vann');
  const gav = (hands: readonly Post[]): unknown[] => hands.map(({ insuranceReturn }) => insuranceReturn);
  const lage = synligt(medNya(medKvitto({ ...avgjord, phase: 'settled' }, kvitto), {}, 1500));
  assert.deepEqual([gav(lage.me.lastSettlement!.hands!), gav(lage.round!.hands)], [[1500, 1500], [1500, 1500, 0]]);

  const fore = synligt(medNya(avgjord, {}, 1500));
  assert.ok(!JSON.stringify(fore).includes('insuranceReturn'), 'beloppet säger att dealern har blackjack');
  for (const insuranceReturn of [null, -1, 0.5, '1500']) {
    nekas(() => synligt(medKvitto(avgjord, { ...kvitto, roundId: spelarnr(7), hands: [{ ...kvitto.hands[0], insuranceReturn }] })), String(insuranceReturn));
  }
});

test('webben och spelservern rullas ut var för sig: de nya fälten får saknas, och ändrar inget för den som inte läser dem', async () => {
  const { mitt } = await mittIFragan();
  const avgjord = await alltSyns(VINNER);
  for (const [namn, ratt, me] of [
    ['insatser', await nyttBord().lage(), { kanAngra: true }], ['frågan', mitt, { kanAngra: false, insurance: MITT_SVAR }],
    ['avräknad', medKvitto(avgjord, kvittoFor(avgjord)), { kanAngra: false }],
  ] as const) {
    // En ny webb mot en gammal spelserver: fälten saknas helt, och inget är påhittat.
    const gammalt = utanNya(ratt) as Post, utan = synligt(gammalt);
    assert.deepEqual(utanNya(utan), utan, namn);
    // En gammal webb mot en ny spelserver: varje fält den läser har samma värde, och ett fält utanför dess lista fäller inget.
    const nytt = medNya(gammalt, me, 1500), med = synligt(nytt);
    assert.notDeepEqual(med, utan, namn);
    assert.deepEqual(utanNya(med), utan, namn);
    assert.deepEqual(synligt(medHemligt(nytt)), med, namn);
    assert.deepEqual(synligt(JSON.parse(JSON.stringify(med))), med, `${namn}: klienten kör samma urval en gång till`);
  }
});

// Vem läget gäller och vad som står i det ------------------------------------------------------------------------

test('urvalet behåller skons öppna tal, och inget utanför listan följer med på någon nivå', async () => {
  // shared-room-channel.mjs:196
  const ratt = await alltSyns();
  // Kvittot gäller en tidigare runda: läget prövas också som en runda som pågår, och då får det aldrig gälla den.
  const kvitto = { roundId: spelarnr(7), insats: 4000, ater: 1000 };
  Object.assign(ratt, { me: { ...ratt.me, lastSettlement: { ...kvittoFor(ratt), ...kvitto } }, actionDeadline: 5, deadline: 5 });
  const lage = synligt(ratt);
  const { id, total, remaining, dealt, cutAfter, cutReached, commitment, shufflePending, decks, burn } = ratt.shoe;
  assert.deepEqual(lage.shoe, { id, total, remaining, dealt, cutAfter, cutReached, commitment, shufflePending, decks, burn });
  assert.equal(lage.round!.hands[0]!.cards[0]!.shoeDraw, ratt.round.hands[0].cards[0].shoeDraw);
  assert.deepEqual(lage.me.lastSettlement, { ...kvitto, hands: lage.round!.hands.filter(({ box }) => box !== 5), dealer: lage.round!.dealer });
  assert.deepEqual(synligt(medHemligt(ratt)), lage);
  for (const phase of ['round', 'settled']) assert.ok(!JSON.stringify(synligt(medHemligt({ ...ratt, phase }))).includes('hemligt'));

  nekas(() => synligt({ ...ratt, roomId: ANNAT_BORD }), 'ett annat bord');
  nekas(() => synligtLage(ratt, { bordId: ANNAT_BORD, spelareId: ett }), 'bindningen gäller ett annat bord');
  nekas(() => synligt(ratt, tva), 'en annan spelares läge');
  nekas(() => synligt({ ...ratt, me: { ...ratt.me, id: tva } }), 'en annan spelare i läget');
  nekas(() => synligt({ ...ratt, me: null }), 'ett läge utan spelare');
  // Ett öppet kort som ska ligga med baksidan upp fäller presentationen.
  const given = { type: 'deal', to: 'dealer', box: null, handIndex: null, handNr: null, card: { r: 'A', s: '♠' }, faceDown: true, shoeDraw: 5 };
  const presentation = { roomId: BORD, ver: 1, kind: 'plan', windowId: ratt.windowId, configVersion: 1, startAt: 1, endAt: 2 };
  nekas(() => synligPresentation({ ...presentation, events: [given] }, BORD));
  assert.deepEqual(synligPresentation({ ...presentation, events: [{ ...given, card: null }] }, BORD)!.events, [{ ...given, card: null }]);
});

test('spelets val med trasiga pengar, tider, språk eller version nekas innan de visas', async () => {
  // shared-room-channel.mjs:359. Halva ören godtas inte längre, och ett spel får vara utan påfyllning.
  const val = {
    configVersion: 1, language: 'en', betMs: 20_000, actionMs: 15_000, limits: { min: 100, max: 200_000, sideMax: 0 }, chips: [100, 500], refill: 100_000,
  };
  const ratt = { ...(await nyttBord().lage()), settings: val };
  assert.equal(ratt.unopened, true);
  assert.deepEqual(synligt(ratt).settings, val);
  assert.equal(synligt({ ...ratt, settings: { ...val, refill: 0 } }).settings.refill, 0);
  for (const andrat of [
    { configVersion: 2 }, { language: 'de' }, { betMs: 0 }, { betMs: 1.5 }, { actionMs: -1 }, { refill: -1 }, { refill: null }, { limits: null },
    { limits: { min: 0, max: 1000, sideMax: 500 } }, { limits: { min: 1000, max: 500, sideMax: 500 } }, { limits: { min: 100, max: 1000, sideMax: -1 } },
    { limits: { min: 0.5, max: 1000, sideMax: 0 } }, { chips: [] }, { chips: [null] }, { chips: [100, -100] }, { chips: [100, 100] }, { chips: [0.5] },
  ]) nekas(() => synligt({ ...ratt, settings: { ...val, ...andrat } }), JSON.stringify(andrat));
  nekas(() => synligt({ ...ratt, settings: null }));
  nekas(() => synligt({ ...ratt, unopened: 'false' }));
});

test('valutan är bara spelarens egen, och aldrig en gissning', async () => {
  // shared-room-channel.mjs:571. Kvittot har ingen egen valuta längre, för en spelare har bara en.
  const bord = nyttBord();
  await bord.anslut(ett, [0]);
  const ratt = (await bord.lage()) as Post;
  for (const currency of ['USD', 'EUR', 'SEK']) {
    const kvitto = { roundId: spelarnr(1), insats: 1000, ater: 2500, currency: 'EUR', privat: 'dolt' };
    const lage = synligt({ ...ratt, me: { ...ratt.me, currency, lastSettlement: kvitto }, players: [{ ...ratt.players[0], currency: 'SEK' }] });
    assert.equal(lage.me.currency, currency);
    assert.deepEqual(lage.me.lastSettlement, { roundId: spelarnr(1), insats: 1000, ater: 2500 });
    assert.equal(Object.hasOwn(lage.players[0]!, 'currency'), false);
  }
  for (const currency of ['usd', 'SE', '<script>', '', null, 123, undefined]) nekas(() => synligt({ ...ratt, me: { ...ratt.me, currency } }), String(currency));
});

test('listan över spelare är de som har en plats och spelaren själv, genom övertaganden, omstart och återtagen plats', async () => {
  // shared-table-client-snapshot.mjs:257, mot minnet. Samma lista mot databasen prövas i lasning-databas.test.ts.
  const alla = Array.from({ length: 12 }, (_, nr) => spelarnr(nr));
  const askadare = spelarnr(99);
  const bord = nyttBord({ spelare: [...alla, askadare].map((id) => ({ id, saldo: 100_000 })) });
  for (const vem of alla) await bord.anslut(vem, [0]);
  for (let plats = 1; plats < 7; plats++) await bord.anslut(alla[plats]!, [plats]);
  const fore = { rad: await bord.lager.read.room(BORD), medlemmar: await bord.lager.read.members(BORD) };
  assert.equal(fore.medlemmar.filter(({ active }) => active).length, 12);
  const agare = [...new Set((await tillstand(bord)).owners)] as string[];
  const visat = async (vem: string): Promise<Bordslage> => synligt(await bord.lage(vem), vem);
  const namn = ({ players }: Bordslage): string[] => players.map(({ id }) => id).sort();

  const forsta = await visat(alla[0]!);
  assert.equal((await bord.lage(alla[0])).players.length, 12, 'det råa läget har alla som är med');
  assert.deepEqual(namn(forsta), [...agare, alla[0]!].sort());
  assert.equal(forsta.players.length, 8);
  assert.deepEqual(forsta.players.find(({ id }) => id === alla[0]), { id: alla[0], seats: [], ready: false, leaving: false, online: true });
  assert.equal(forsta.me.active, true);
  for (const vem of [alla[1]!, askadare]) {
    const lage = await visat(vem);
    assert.deepEqual(namn(lage), [...agare].sort());
    assert.equal(lage.me.active, vem !== askadare);
  }
  assert.deepEqual({ rad: await bord.lager.read.room(BORD), medlemmar: await bord.lager.read.members(BORD) }, fore, 'urvalet ändrar inget');

  // Ett gammalt tillstånd: klar och på väg utan plats. Flaggorna för spelaren själv står kvar.
  const flaggor = (vilka: string[]): void => bord.kontroll.mutateRoom(BORD, (rad) => Object.assign(rad, { ready: [...vilka], leaving: [...vilka] }));
  flaggor([alla[0]!]);
  bord.tid += 30_000;
  bord.starta();
  const ater = await visat(alla[0]!);
  assert.deepEqual(ater.players.find(({ id }) => id === alla[0]), { id: alla[0], seats: [], ready: true, leaving: true, online: false });
  assert.equal(ater.me.memberGen, forsta.me.memberGen);
  flaggor([]);
  await bord.koordinator.seen(BORD, alla[0]!);
  await bord.satsa(alla[0]!, 0, 500);
  const tagen = await visat(alla[0]!);
  assert.deepEqual([tagen.players.length, tagen.me.seats, tagen.me.memberGen], [7, [0], forsta.me.memberGen]);
  assert.equal((await visat(alla[11]!)).players.length, 8, 'den som blev av med platsen ser sig själv');
  await bord.skicka(alla[11]!, 'leave', { memberGen: (await bord.lage(alla[11])).me.memberGen });
  const borta = await visat(alla[11]!);
  assert.deepEqual([borta.me.active, borta.players.length, namn(borta).includes(alla[11]!)], [false, 7, false]);
});

test('varje fält i läget prövas: fel sort, eller borttaget, fäller läget', async () => {
  const spelad = await alltSyns();
  const ratt = medNya(medKvitto(spelad, kvittoFor(spelad)), { kanAngra: true, insurance: MITT_SVAR });
  const hela = synligt(ratt);
  assert.deepEqual(synligt(structuredClone(ratt)), hela);
  let fall = 0;
  const vandra = (del: unknown, stig: readonly string[]): void => {
    if (typeof del !== 'object' || del === null) return;
    for (const [namn, varde] of Object.entries(del)) {
      const hit = [...stig, namn];
      const kopia = structuredClone(ratt);
      const over = stig.reduce((nu: Post, steg) => nu[steg], kopia);
      // Ett objekt där ett objekt ska stå fälls först när dess fält läses, och det gör vandringen längre ned.
      over[namn] = typeof varde === 'object' && varde !== null && !Array.isArray(varde) ? [] : { annat: true };
      nekas(() => synligt(kopia), hit.join('.'));
      if (!Array.isArray(del)) {
        delete over[namn];
        // De här får saknas. Utan holeDraw i en avräknad runda finns inget att dölja, ett äldre kvitto har inga händer, och en
        // äldre spelserver skickar inte de tre sista.
        const valfritt = ['busted', 'sideResults', 'holeDraw', 'kanAngra', 'insurance', 'insuranceReturn'].includes(namn) || stig.at(-1) === 'sideResults'
          || (stig.at(-1) === 'lastSettlement' && ['hands', 'dealer'].includes(namn));
        if (valfritt) assert.doesNotThrow(() => synligt(kopia), hit.join('.'));
        else nekas(() => synligt(kopia), `utan ${hit.join('.')}`);
      }
      fall++;
      vandra(varde, hit);
    }
  };
  vandra(hela, []);
  assert.ok(fall > 300, `bara ${fall} fält`);
});

test('listor och texter har tak, och bara ett vanligt objekt är ett läge', async () => {
  const ratt = await alltSyns();
  const { round } = ratt;
  const hand = round.hands[0];
  const forManga = (n: number, post: unknown): unknown[] => Array.from({ length: n }, () => post);
  const medRunda = (andrat: Post): Post => ({ ...ratt, round: { ...round, ...andrat } });
  assert.equal(synligt(medRunda({ hands: forManga(28, hand) })).round!.hands.length, 28);
  for (const trasigt of [
    medRunda({ hands: forManga(29, hand) }), medRunda({ boxes: forManga(8, hand) }), medRunda({ dealer: forManga(33, round.dealer[0]) }),
    medRunda({ hands: [{ ...hand, sideLabels: ['x'.repeat(257)] }] }), medRunda({ hands: [{ ...hand, sideLabels: forManga(5, 'x') }] }),
    medRunda({ hands: [{ ...hand, box: 7 }] }), medRunda({ hands: [{ ...hand, handNr: 5 }] }), medRunda({ hands: [{ ...hand, stake: 0.5 }] }),
    { ...ratt, owners: forManga(8, null) }, { ...ratt, owners: forManga(6, null) }, { ...ratt, windowId: '<b>' }, { ...ratt, contract: 'annat/1' },
    { ...ratt, phase: 'betting' }, { ...ratt, version: -1 }, { ...ratt, me: { ...ratt.me, seats: [3, 3] } },
    { ...ratt, players: Array.from({ length: 9 }, (_, nr) => ({ ...ratt.players[0], id: spelarnr(nr) })) }, { ...ratt, players: {} },
    null, undefined, 'läge', [], new Date(0), Object.assign(Object.create({}) as object, ratt),
  ]) nekas(() => synligt(trasigt));
});

// Presentationen -------------------------------------------------------------------------------------------------

const typerna = (handelser: readonly Handelse[]): string[] => handelser.map(({ type }) => type);

test('presentationen bär varken resultatet eller försäkringens belopp tillbaka, men det vända kortet och dealerns extrakort', async () => {
  let [resultat, tillbaka, vanda, extra] = [0, 0, 0, 0];
  for (const scen of SCENER) {
    for (const ratt of presentationer(await spela(scen)) as { events: Handelse[] }[]) {
      const synlig = synligPresentation(ratt, BORD)!;
      const utan = ratt.events.filter(({ type }) => type !== 'settle').map((h) => (h.type === 'insurance' ? { ...h, ater: null } : h));
      assert.deepEqual(synlig, { ...ratt, events: utan });
      assert.ok(!typerna(synlig.events).includes('settle'));
      for (const text of ['returned', 'outcome', 'dealerTotal']) assert.ok(!JSON.stringify(synlig).includes(text), text);
      resultat += ratt.events.length - synlig.events.length;
      tillbaka += ratt.events.filter((h) => h.type === 'insurance' && h.ater !== null).length;
      const vand = synlig.events.find((h) => h.type === 'reveal');
      if (vand) vanda++;
      extra += synlig.events.filter((h) => h.type === 'deal' && h.to === 'dealer' && vand !== undefined && h.shoeDraw > vand.shoeDraw).length;
    }
  }
  assert.deepEqual({ resultat, tillbaka, vanda }, { resultat: SCENER.length, tillbaka: 4, vanda: SCENER.length });
  assert.ok(extra > 0, 'ingen runda hade ett extrakort');
});

test('presentationen: null är null, bara bordets egen, bara kända händelser och inget utanför listan', async () => {
  assert.equal(synligPresentation(null, BORD), null);
  const alla = presentationer(await spela(SCENER[0]!)) as Post[];
  const ratt = alla.find(({ events }) => events.length > 3)!;
  assert.deepEqual(synligPresentation(medHemligt(ratt), BORD), synligPresentation(ratt, BORD));
  nekas(() => synligPresentation(ratt, ANNAT_BORD), 'ett annat bords presentation');
  const deal = ratt.events[0];
  for (const andrat of [
    { roomId: ANNAT_BORD }, { ver: -1 }, { ver: '1' }, { kind: 'annat' }, { kind: null }, { windowId: '' }, { configVersion: null },
    { startAt: 2, endAt: 1 }, { startAt: null }, { events: null }, { events: [{ type: 'speak', line: 'win' }] }, { events: [null] },
    { events: [{ ...deal, box: 7 }] }, { events: [{ ...deal, card: { r: '1', s: '♠' } }] }, { events: [{ ...deal, card: null }] },
    { events: [{ ...deal, to: 'annan' }] }, { events: [{ type: 'reveal', to: 'player', card: deal.card, shoeDraw: 5 }] },
    { events: Array.from({ length: 129 }, () => ({ type: 'idle' })) },
  ]) nekas(() => synligPresentation({ ...ratt, ...andrat }, BORD), JSON.stringify(andrat).slice(0, 80));
  for (const trasig of [undefined, [], 'text', 1]) nekas(() => synligPresentation(trasig, BORD));
});

test('kortet i en händelse bär aldrig sin plats före blandningen', async () => {
  const [ratt] = (presentationer(await spela(SCENER[0]!)) as Post[]).filter(({ events }) => events.length > 3);
  const events = ratt!.events.map((h: Post) => (h.card ? { ...h, card: { ...h.card, serial: 900, shoeDraw: 2 } } : h));
  assert.deepEqual(synligPresentation({ ...ratt, events }, BORD), synligPresentation(ratt, BORD));
});

// Båda urvalen ---------------------------------------------------------------------------------------------------

test('båda urvalen är idempotenta och ändrar aldrig indata', async () => {
  let provade = 0;
  for (const scen of SCENER) {
    const bord = await spela(scen, async (nu) => {
      for (const vem of [ett, SPELARE.fyra]) {
        const ratt = frys(structuredClone(await nu.lage(vem)));
        const en = synligt(ratt, vem);
        assert.deepEqual(synligt(frys(structuredClone(en)), vem), en);
        assert.deepEqual(synligt(JSON.parse(JSON.stringify(en)), vem), en, 'också efter vägen över nätet');
        provade++;
      }
    });
    for (const ratt of presentationer(bord)) {
      const en = synligPresentation(frys(structuredClone(ratt)), BORD);
      assert.deepEqual(synligPresentation(frys(structuredClone(en)), BORD), en);
    }
    // Svaret är en egen kopia: den som får det kan inte ändra det sparade.
    const ratt = (await bord.lage()) as Post;
    const en = synligt(ratt) as Post;
    en.owners[0] = tva;
    en.settings.chips.push(1);
    en.me.seats.push(6);
    assert.deepEqual([ratt.owners[0], ratt.settings.chips.includes(1), ratt.me.seats], [null, false, [2, 3]]);
  }
  assert.ok(provade > 20);
});
