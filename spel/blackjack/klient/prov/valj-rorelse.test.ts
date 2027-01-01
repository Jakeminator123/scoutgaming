import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Scenrorelse } from '@scout/innehall-scener/format';
import type { Handelse, Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Kort } from '@scout/spel-blackjack/kontrakt/lage';
import { KORT_MED_OVERLAPP_MS, RORELSETIDER } from '@scout/spel-blackjack/kontrakt/tider';
import { KAST_MS, type Klipprad } from '@scout/visning-klippvaljare';
import { korttider } from '../klocka.ts';
import { type Steg, valjRorelser } from '../valj-rorelse.ts';
import { ANNAN, giv, nyHand, nyPresentation, nyttLage, rundlage, vandning } from './lage.ts';

const { leadMs, cardMs } = RORELSETIDER;
const kort = (...dragna: number[]): Kort[] => dragna.map((shoeDraw) => ({ r: '8', s: '♥', shoeDraw }));
const TITT: Handelse = { type: 'peek', dealerBlackjack: false };
const tur = (box: number): Handelse => ({ type: 'turn', box, handIndex: 0, handNr: 1, legalActions: ['hit', 'stand'] });

/** En påhittad rad med 30 bilder i sekunden. Rutorna är räknade för hand. */
const rad = (handling: string, fran: string, till: string, rutor: number, mer: Partial<Klipprad> = {}): Klipprad => ({
  handling, mal: {}, kravs: true, fran: { namn: fran, version: '1' }, till: { namn: till, version: '1' }, rutor,
  val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false, ...mer,
});
const VAGAR = [rad('till-skon', 'A1', 'A2.3', 30), rad('fran-skon', 'A2.3', 'A1', 15, { kravs: false }), rad('dra-kort', 'A2.3', 'A2M', 15)];
const ANNAT = [rad('titta', 'A1', 'A1', 60, { kravs: false }), rad('peka', 'A1', 'A1', 30, { kravs: false, mal: { plats: 4 } }), rad('vand-kort', 'A1', 'A1', 90)];
const PLATSER = [4, 5].flatMap((plats) => [1, 2, 3].map((nr) => ({ plats, hand: 1, kort: nr })));
const MAL = [...PLATSER, ...[1, 2, 3].map((nr) => ({ kort: nr }))];
const GIVAR = MAL.map((mal) => rad('ge-kort', 'A2.3', 'A2.3', 60, { mal }));
/** Bara spelarnas kort har film från handbytet, som i listan: en med överlapp och en till skon. */
const OVERLAPP = PLATSER.flatMap((mal) => ['A2M', 'A2.3'].map((till) => rad('ge-kort', 'A2M', till, 45, { mal })));
const RADER = [...VAGAR, ...ANNAT, ...GIVAR, ...OVERLAPP];

// Ruta 3 och 2 är plats 4 och 5.
const LAGE = rundlage([nyHand(2, { cards: kort(3, 6) }), nyHand(3, { cards: kort(2, 5) })]);
const planen = (events: readonly Handelse[], over: Partial<Presentation> = {}): Presentation =>
  nyPresentation(events, { startAt: 1_000, endAt: 1_000 + leadMs + events.filter(({ type }) => type === 'deal').length * cardMs, ...over });
const KORTEN = [giv(2, 3), giv(3, 2), giv(4, null), giv(5, 3), giv(6, 2), giv(7, null, true)];
const GIVEN = planen([...KORTEN, TITT, tur(3)]);

const vad = ({ moment }: Steg<Klipprad>): string => moment.map(({ handling }) => handling).join('+');
const slut = ({ klipp, kast, tidigast, fart }: Steg<Klipprad>): number => tidigast + (klipp ? (klipp.rutor * 1000) / 30 / fart : kast ? KAST_MS : 0);
/** Varje kort i planen ligger en gång och i tid, leden överlappar inte, och inget går fortare än 1,5. */
function kravHelPlan(plan: Presentation, steg: readonly Steg<Klipprad>[]): void {
  let nu = 0;
  for (const ett of steg) {
    // Tiden är hela millisekunder, avrundad nedåt.
    assert.ok(ett.tidigast >= nu - 1.01 && ett.fart >= 1 && ett.fart <= 1.5, `${vad(ett)} ${ett.tidigast} ${nu} ${ett.fart}`);
    nu = slut(ett);
  }
  for (const { shoeDraw, vand, syns } of korttider(plan)) {
    const lagger = steg.filter(({ moment, lagger: har }) => har && moment.some((ett) => ett.kort?.shoeDraw === shoeDraw && ett.handling === (vand ? 'vand-kort' : 'ge-kort')));
    assert.equal(lagger.length, 1, `kort ${shoeDraw}`);
    assert.ok(slut(lagger[0]!) <= syns - plan.startAt + 1, `kort ${shoeDraw} ligger ${slut(lagger[0]!)}, syns ${syns - plan.startAt}`);
  }
}

test('tiden för överlapp gäller bara kortet som fick en sådan film. Dealerns kort har hela sin tid', () => {
  const plan = planen(KORTEN);
  const { steg } = valjRorelser({ presentation: plan, lage: LAGE, rader: RADER });
  kravHelPlan(plan, steg);
  const korten = steg.filter(({ lagger }) => lagger).map(({ klipp, tidigast }, i) => [klipp!.till.namn, leadMs + (i + 1) * cardMs - tidigast]);
  // Kort 2 på plats 5 följs av dealerns, som saknar film från handbytet. Då är nästa kort inte säkert.
  assert.deepEqual(korten, [['A2M', KORT_MED_OVERLAPP_MS], ['A2.3', cardMs], ['A2.3', cardMs], ['A2M', KORT_MED_OVERLAPP_MS], ['A2.3', cardMs], ['A2.3', cardMs]]);
  const utan = valjRorelser({ presentation: plan, lage: LAGE, rader: [...VAGAR, ...GIVAR] }).steg;
  kravHelPlan(plan, utan);
  assert.ok(utan.every(({ klipp }) => klipp?.till.namn !== 'A2M'));
});

test('räcker tiden inte utgår först det som inte krävs, sedan kastas kort. Varje kort ligger ändå i tid', () => {
  const satt = (del: number): { titt: boolean; filmade: number; kast: number } => {
    const plan = { ...GIVEN, endAt: GIVEN.startAt + Math.round((GIVEN.endAt - GIVEN.startAt) * del) };
    const { steg } = valjRorelser({ presentation: plan, lage: LAGE, rader: RADER });
    kravHelPlan(plan, steg);
    const korten = steg.filter(({ moment }) => moment.some(({ handling }) => handling === 'ge-kort'));
    return { titt: steg.some((ett) => vad(ett) === 'titta' && ett.klipp), filmade: korten.filter(({ klipp }) => klipp).length, kast: korten.filter(({ kast }) => kast).length };
  };
  const alla = Array.from({ length: 100 }, (_, i) => satt((100 - i) / 100));
  assert.deepEqual(alla[0], { titt: true, filmade: 6, kast: 0 });
  assert.ok(alla.some(({ titt, filmade }) => !titt && filmade === 6), 'titten utgår före det första kortet');
  assert.ok(alla.every(({ titt, filmade }) => !titt || filmade === 6), 'inget kort kastas så länge titten är kvar');
  assert.ok(alla.some(({ filmade, kast }) => filmade > 0 && kast > 0), 'bara så många kort som behövs');
  // Till sist hinner inte ens kasten: då läggs kortet direkt, på sin tid.
  assert.deepEqual(alla.at(-1), { titt: false, filmade: 0, kast: 0 });
});

test('utan ett enda klipp: varje kort kastas, det dolda vänds på sin tid och dealern rör sig aldrig', () => {
  const plan = planen([giv(8, 3), vandning(7), giv(9, null)]);
  const lage = rundlage([nyHand(3, { cards: kort(2, 5, 8) })]);
  const { bord, steg } = valjRorelser({ presentation: plan, lage, rader: [] });
  kravHelPlan(plan, steg);
  assert.deepEqual(bord.kort.map(({ id }) => id), ['P4H1C1', 'P4H1C2', 'DC1', 'DC2']);
  assert.deepEqual(steg.map((ett) => [vad(ett), ett.satt, ett.kast, ett.lagger?.id, ett.tar]), [
    ['ge-kort', 'kast', true, 'P4H1C3', []], ['vand-kort', 'direkt', false, 'DC2', ['DC2']], ['ge-kort', 'kast', true, 'DC3', []],
  ]);
  assert.ok(steg.every(({ moment }) => moment.every(({ fran, till }) => fran === till)));
});

test('saknar ett kort film går dealern aldrig till skon för det, och korten runt om får sin', () => {
  const utan = (...borta: number[]): Klipprad[] => RADER.filter(({ handling, mal }) => handling !== 'ge-kort' || mal.plats !== 4 || !borta.includes(mal.kort!));
  const given = valjRorelser({ presentation: GIVEN, lage: LAGE, rader: utan(1) }).steg;
  kravHelPlan(GIVEN, given);
  assert.deepEqual(given.filter(({ lagger }) => lagger).map(({ lagger, satt }) => [lagger!.id, satt]).slice(0, 3), [['P4H1C1', 'kast'], ['P5H1C1', 'klipp'], ['DC1', 'klipp']]);
  // Ett enda kort utan film: ingen väg till skon och ingen hem.
  const ett = planen([giv(8, 3), tur(3)]);
  assert.deepEqual(valjRorelser({ presentation: ett, lage: rundlage([nyHand(3, { cards: kort(2, 5, 8) })]), rader: utan(3) }).steg.map(vad), ['ge-kort', 'peka']);
});

test('utan svep går hon den vanliga vägen till skon, och med svep ligger det i samma väntan som given', () => {
  const vagen = (rader: readonly Klipprad[]) => valjRorelser({ presentation: GIVEN, lage: LAGE, rader }).steg[0]!;
  assert.deepEqual([vad(vagen(RADER)), vagen(RADER).klipp!.handling], ['till-skon', 'till-skon']);
  const svep = vagen([...RADER, rad('svep', 'A1', 'A2.3', 80, { kravs: false })]);
  assert.deepEqual([vad(svep), svep.klipp!.handling, svep.tidigast], ['svep', 'svep', 0]);
  assert.ok(slut(svep) <= leadMs);
});

const VARIANTER = (['ett', 'tva', 'tre'] as const).map((slutord) =>
  rad('peka', 'A1', 'A1', 30, { kravs: false, mal: { plats: 4 }, val: 'variant', hurOfta: 'ofta', slutord, ...(slutord === 'ett' ? {} : { stamning: 'glad' }), styrs: slutord === 'tva' }));
const MED_VARIANTER = [...RADER, ...VARIANTER];

test('slumpen: samma klipp för alla vid bordet, aldrig ur ett kort, ett belopp, ett saldo eller ett namn', () => {
  const vald = (ver: number, lage = LAGE, presentation: Presentation = GIVEN): string =>
    JSON.stringify(valjRorelser({ presentation: { ...presentation, ver }, lage, rader: MED_VARIANTER }).steg.map(({ klipp }) => klipp && [klipp.handling, klipp.slutord]));
  const andra = rundlage(LAGE.round!.hands.map((hand) => ({ ...hand, stake: 9_000, cards: hand.cards.map((ett) => ({ ...ett, r: 'K' as const, s: '♣' as const })) })), {
    andras: [2, 3], me: { id: ANNAN, available: 7 }, serverNow: 12_000, version: 44,
  });
  const annatKort = { ...GIVEN, events: GIVEN.events.map((h) => (h.type === 'deal' && h.card ? { ...h, card: { r: 'K' as const, s: '♣' as const } } : h)) };
  const alla = Array.from({ length: 60 }, (_, ver) => vald(ver));
  assert.deepEqual(alla.map((_, ver) => vald(ver, andra, annatKort)), alla);
  // Sändningens nummer, rundan och spelversionen ger var sitt val.
  assert.equal(new Set(alla).size, 4);
  assert.notDeepEqual(alla.map((_, ver) => vald(ver, { ...LAGE, roundId: 'runda-2' })), alla);
  assert.notDeepEqual(alla.map((_, ver) => vald(ver, LAGE, { ...GIVEN, configVersion: 2 })), alla);
});

test('önskan gör bara rader med stämningen som får styras vanligare, och ingen önskan är som förut', () => {
  const antal = (onskan?: { stamning: 'glad' | 'lugn' } | null): Record<string, number> => {
    const ut: Record<string, number> = { forval: 0, ett: 0, tva: 0, tre: 0 };
    for (let i = 0; i < 300; i += 1) {
      const { steg } = valjRorelser({ presentation: GIVEN, lage: LAGE, rader: MED_VARIANTER, slump: () => (i + 0.5) / 300, ...(onskan === undefined ? {} : { onskan }) });
      ut[steg.find((ett) => vad(ett) === 'peka')!.klipp!.slutord ?? 'forval']! += 1;
    }
    return ut;
  };
  const utan = antal();
  assert.deepEqual(antal(null), utan);
  assert.deepEqual(antal({ stamning: 'lugn' }), utan);
  assert.equal(utan.tva, utan.tre);
  const glad = antal({ stamning: 'glad' });
  assert.ok(glad.tva! > utan.tva! * 1.5, JSON.stringify(glad));
  // De andra delar på resten i samma förhållande som förut, också den glada som inte får styras.
  assert.ok(Math.abs(glad.tre! - glad.ett!) <= 1 && glad.tre! < utan.tre!, JSON.stringify(glad));
});

test('insamlingen har ingen tid att hålla: varje led i sin egen fart, direkt efter varandra', () => {
  const plan = nyPresentation([{ type: 'idle' }], { kind: 'window', startAt: 9_000, endAt: 9_000 });
  const ligger = (['P4H1C1', 'P4H1C2', 'DC1'] as const).map((id) => ({ id, motiv: null }));
  const rader = [rad('samla-in', 'A1', 'S1', 15), rad('samla-in', 'S1', 'S1', 30, { mal: { plats: 4 } }), rad('samla-in', 'S1', 'A1', 60)];
  const { bord, steg } = valjRorelser({ presentation: plan, lage: nyttLage(), rader, ligger });
  assert.deepEqual(bord.kort, ligger);
  assert.deepEqual(steg.map(({ tidigast, fart, tar }) => [tidigast, fart, tar]), [[0, 1, []], [500, 1, ['P4H1C1', 'P4H1C2']], [1_500, 1, ['DC1']]]);
  assert.deepEqual(valjRorelser({ presentation: plan, lage: nyttLage(), rader: [], ligger }).steg.flatMap(({ tar }) => tar), ['P4H1C1', 'P4H1C2', 'DC1']);
});

test('scenens rader ger samma val som schemats, och filens adress följer med i steget', () => {
  const rader = FORSTA_RADERNA.map(({ handling, mal, kravs, fran, till, rutor, val, hurOfta, slutord, stamning, styrs }, i): Scenrorelse => ({
    handling, mal, kravs, fran, till, rutor, val, hurOfta, slutord, stamning, styrs, fil: `https://lager.invalid/rorelse-${i}.json`,
  }));
  // Klippet som sin plats i listan. Resten av steget ska vara lika.
  const valda = <R extends Klipprad>(lista: readonly R[]) =>
    valjRorelser({ presentation: GIVEN, lage: LAGE, rader: lista }).steg.map(({ klipp, ...steg }) => ({ ...steg, klipp: klipp && lista.indexOf(klipp) }));
  const facit = valda(FORSTA_RADERNA);
  assert.equal(facit.filter(({ klipp, lagger }) => klipp !== null && lagger).length, KORTEN.length);
  assert.deepEqual(valda(rader), facit);
  const filer = valjRorelser({ presentation: GIVEN, lage: LAGE, rader }).steg.map(({ klipp }) => klipp?.fil ?? null);
  assert.deepEqual(filer, facit.map(({ klipp }) => (klipp === null ? null : `https://lager.invalid/rorelse-${klipp}.json`)));
});
