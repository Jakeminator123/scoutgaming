// Bordets tider mot rörelsepaketets lista: talen i kontraktet ska rymma filmerna. Inget prov nämner ett antal ur paketet.
// Ett paket med kortare filmer fäller inget här. Då växer bara marginalen i utskriften.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN, grafUr, kedja, spela } from '@scout/innehall-rorelser/paket/graf';
import type { Graf, Spelning, Steg } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { KORT_MED_OVERLAPP_MS, ROOM_GAME_TIMERS, RORELSETIDER, speltider } from '../kontrakt/tider.ts';
import { steg } from './provrundor.ts';
import type { Handelse } from './provrundor.ts';
import { medOrd, pekaUt } from './tackning.ts';

type Tal = 'leadMs' | 'cardMs' | 'KORT_MED_OVERLAPP_MS';
type Tider = Readonly<Record<Tal, number>>;
type Matning = { readonly steg: Steg; readonly spelning: Spelning };

const KONTRAKTET: Tider = { ...RORELSETIDER, KORT_MED_OVERLAPP_MS };
const TALEN = Object.keys(KONTRAKTET) as Tal[];

const gar = ({ luckor, stopp }: Spelning): boolean => luckor.length === 0 && stopp === null;
const langst = <T extends { readonly spelning: Spelning }>(alla: readonly T[]): T | undefined =>
  alla.reduce<T | undefined>((vald, ny) => (vald && vald.spelning.rutor >= ny.spelning.rutor ? vald : ny), undefined);
const sekunder = (rutor: number, { bilderPerSekund }: Lista): string => (rutor / bilderPerSekund).toFixed(2);

/** Kedjorna som varje tal ska rymma. Korten och delningarna är de som listan har. */
function matningar(lista: Lista): Record<Tal, Matning[]> {
  const graf = grafUr(lista);
  // Utan vägarna in till skon går bara korten som har en film med överlapp. En för lång sådan film göms då inte av vägen över skon.
  const forbiSkon: Graf = { ...graf, ut: new Map([...graf.ut].map(([pos, ut]) => [pos, ut.filter(({ till }) => till !== SKON)])) };
  const kanter = [...graf.ut.values()].flat().filter(({ hemvag }) => !hemvag);
  const stegen = (handling: string): Steg[] => {
    const alla = kanter.filter((kant) => kant.handling === handling).map(({ mal, lagger }): Steg => ({
      handling, ...(mal ? { mal } : {}), ...(handling === 'ge-kort' && lagger ? { lagger } : {}),
    }));
    return [...new Map(alla.map((ett) => [JSON.stringify(ett), ett])).values()];
  };
  const mat = (fran: string, till: string, alla: readonly Steg[], i: Graf = graf): Matning[] =>
    alla.map((ett) => ({ steg: ett, spelning: kedja(i, { fran, till, steg: ett }) }));
  const handbyten = new Set(kanter.flatMap(({ handling, till }) => (handling === 'dra-kort' ? [till] : [])));
  const kort = stegen('ge-kort');
  return {
    leadMs: mat(VILAN, SKON, [{ handling: 'till-skon' }, { handling: 'vand-kort' }, ...stegen('dela')]),
    cardMs: mat(SKON, SKON, kort),
    KORT_MED_OVERLAPP_MS: [...handbyten].flatMap((bytet) => mat(bytet, bytet, kort, forbiSkon)),
  };
}

/** Korten som saknar film med överlapp. De går över skon och ryms i cardMs. */
function utanOverlapp(matta: Record<Tal, readonly Matning[]>): string[] {
  const med = new Set(matta.KORT_MED_OVERLAPP_MS.filter(({ spelning }) => gar(spelning)).map(({ steg: ett }) => medOrd(ett)));
  return matta.cardMs.map(({ steg: ett }) => medOrd(ett)).filter((vad) => !med.has(vad));
}

/** Den längsta kedjan som går, och filmen som gör steget i den. */
function langsta(lista: Lista, alla: readonly Matning[]): { rutor: number; vad: string; film: Rad } | undefined {
  const vald = langst(alla.filter(({ spelning }) => gar(spelning)));
  if (!vald) return undefined;
  const avtryck = vald.spelning.led.find(({ steg: nr }) => nr === 0)!.film.avtryck;
  return { rutor: vald.spelning.rutor, vad: medOrd(vald.steg), film: lista.rader.find((rad) => rad.avtryck === avtryck)! };
}

/** Ett fel per tal som är för kort, och ett per rörelse som inte går att spela. Tomt betyder att talen rymmer listan. */
function tidsfel(lista: Lista, tider: Tider): string[] {
  const matta = matningar(lista);
  return TALEN.flatMap((tal) => {
    // Överlapp är inget krav: ett kort får sakna det, och alla får det. Då används inte talet.
    const kravs = tal !== 'KORT_MED_OVERLAPP_MS';
    const stannar = kravs ? matta[tal].filter(({ spelning }) => !gar(spelning)) : [];
    const fel = stannar.map(({ steg: ett, spelning }) => `${tal}: ${medOrd(ett)} ${spelning.luckor.length ? 'har ingen film' : 'har film men går inte att nå'}`);
    const mest = langsta(lista, matta[tal]);
    if (!mest) return kravs ? [...fel, `${tal}: ingen kedja går att mäta`] : [];
    if (mest.rutor * 1000 <= tider[tal] * lista.bilderPerSekund) return fel;
    return [...fel, `${tal} är ${tider[tal]} ms, men ${mest.vad} tar ${sekunder(mest.rutor, lista)} s: ${pekaUt(mest.film)}`];
  });
}

/** Händelsens längsta följd bland varianterna, från vilan. Efter sista kortet slutar den vid skon, annars i vilan. */
function rorelserna(graf: Graf, varianter: readonly (readonly Handelse[])[], medOverlapp: boolean): { rutor: number; kort: number; stannar: string[] } {
  const spelade = varianter.map((handelser) => {
    const alla = steg(handelser).filter(({ vantar }) => !vantar)
      .map((ett): Steg => (ett.handling === 'ge-kort' && !medOverlapp ? { ...ett, sedan: SKON } : ett));
    const hela = alla.with(-1, { sedan: VILAN, ...alla.at(-1)! });
    return { alla: hela, spelning: spela(graf, hela) };
  });
  const mest = langst(spelade)!;
  return {
    rutor: mest.spelning.rutor,
    kort: mest.alla.filter(({ handling }) => handling === 'ge-kort').length,
    stannar: spelade.flatMap(({ alla, spelning: { luckor, stopp } }) => [...luckor, ...(stopp === null ? [] : [stopp])].map((i) => medOrd(alla[i]!))),
  };
}
/** Så länge bordet väntar på händelsen. */
const vantan = (kort: number, tider: Tider, medOverlapp: boolean): number =>
  tider.leadMs + kort * (medOverlapp ? tider.KORT_MED_OVERLAPP_MS : tider.cardMs);
/** Mer än 1,5 gånger filmens egen fart, räknat i hela tal. */
const forFort = (rutor: number, ms: number, bilderPerSekund: number): boolean => rutor * 1000 * 2 > ms * bilderPerSekund * 3;

// Kärnan ger korten från höger till vänster, så plats 7 står först.
const PLATSER = [7, 6, 5, 4, 3, 2, 1] as const;
type Plats = (typeof PLATSER)[number];
/** Alla sätt att välja så många platser, i kärnans ordning. */
function urval(antal: number, bland: readonly Plats[] = PLATSER): Plats[][] {
  if (antal === 0) return [[]];
  return bland.flatMap((plats, i) => urval(antal - 1, bland.slice(i + 1)).map((resten) => [plats, ...resten]));
}
const EXTRAKORT = [3, 4, 5, 6, 7] as const;
const given = (antal: number): Handelse[] => urval(antal).map((platser) => ({ typ: 'given', platser }));
const KORT = PLATSER.flatMap((plats) => EXTRAKORT.map((kort): Handelse => ({ typ: 'kort', plats, hand: 1, kort })));
const DELNING = PLATSER.map((plats): Handelse => ({ typ: 'delning', plats, ur: 1, till: 2 }));
const TITT: Handelse = { typ: 'kontroll' };
const VANDNING: Handelse = { typ: 'vandning' };
const dealerkort = (kort: number): Handelse => ({ typ: 'dealerkort', kort });
const foljt = (forst: readonly Handelse[], ...sedan: Handelse[]): Handelse[][] => forst.map((en) => [en, ...sedan]);

/** Det som servern gör i ett svep, med alla platser och kort som det kan gälla. */
const HANDELSER: readonly (readonly [string, readonly (readonly Handelse[])[]])[] = [
  ['Giv, 1 plats', foljt(given(1))],
  ['Giv, 3 platser', foljt(given(3))],
  ['Giv, 7 platser', foljt(given(7))],
  ['Ett kort till', foljt(KORT)],
  ['Delning och två kort', foljt(DELNING)],
  ['Vändning och fem dealerkort', [[VANDNING, ...EXTRAKORT.map(dealerkort)]]],
  ['Giv till 1 plats, titt och vändning', foljt(given(1), TITT, VANDNING)],
  ['Titt och vändning, inget kort', [[TITT, VANDNING]]],
  ['Kort och vändning', foljt(KORT, VANDNING)],
  ['Kort, vändning och ett dealerkort', foljt(KORT, VANDNING, dealerkort(3))],
  ['Delning och vändning', foljt(DELNING, VANDNING)],
];

test('spelaren har 20 sekunder att satsa och 15 att välja', () => {
  assert.deepEqual(ROOM_GAME_TIMERS, { betMs: 20000, actionMs: 15000 });
});

test('speltider ger spelversionens fyra tider, var och en ur sitt eget tal', () => {
  assert.deepEqual(speltider(), { insatsMs: 20000, beslutMs: 15000, ledMs: RORELSETIDER.leadMs, kortMs: RORELSETIDER.cardMs });
  assert.notEqual(RORELSETIDER.leadMs, RORELSETIDER.cardMs, 'är talen lika syns inte om de byter plats');
});

test('rörelsernas tider är två, och alla tre talen är hela hundratal', () => {
  assert.deepEqual(Object.keys(RORELSETIDER), ['leadMs', 'cardMs']);
  for (const tal of TALEN) {
    const ms = KONTRAKTET[tal];
    assert.ok(Number.isSafeInteger(ms) && ms > 0 && ms % 100 === 0, `${tal} är ${ms}`);
  }
});

test('rörelsernas tider rymmer den längsta kedjan i paketets lista, i varje läge', (t) => {
  const matta = matningar(LISTA);
  for (const tal of TALEN) {
    const mest = langsta(LISTA, matta[tal]);
    if (!mest) {
      t.diagnostic(`${tal} är ${KONTRAKTET[tal]}. Ingen kedja går att mäta`);
      continue;
    }
    const ms = (mest.rutor * 1000) / LISTA.bilderPerSekund;
    t.diagnostic(`${tal} är ${KONTRAKTET[tal]}. Längsta kedjan ${sekunder(mest.rutor, LISTA)} s: ${mest.vad}, ${pekaUt(mest.film)}`);
    t.diagnostic(`  Marginal ${Math.floor(KONTRAKTET[tal] - ms)} ms. Uppåt till hela hundratal: ${Math.ceil(ms / 100) * 100}`);
  }
  t.diagnostic(`Utan överlapp, över skon (utan plats är det dealerns kort): ${utanOverlapp(matta).join('; ') || 'inget'}`);
  assert.deepEqual(tidsfel(LISTA, KONTRAKTET), []);
});

test('ingen rörelse behöver spelas fortare än 1,5 gånger', (t) => {
  const graf = grafUr(LISTA), fel: string[] = [];
  for (const [namn, varianter] of HANDELSER) {
    const lagen = [false, true].map((medOverlapp) => {
      const { rutor, kort, stannar } = rorelserna(graf, varianter, medOverlapp), ms = vantan(kort, KONTRAKTET, medOverlapp);
      const lage = medOverlapp ? 'med överlapp' : 'utan överlapp';
      const fart = (rutor * 1000) / LISTA.bilderPerSekund / ms;
      fel.push(...stannar.map((vad) => `${namn}, ${lage}: ${vad} går inte att spela`));
      if (forFort(rutor, ms, LISTA.bilderPerSekund)) fel.push(`${namn}, ${lage}: fart ${fart.toFixed(2)}`);
      return `${lage} ${sekunder(rutor, LISTA)} s, bordet väntar ${(ms / 1000).toFixed(1)} s, fart ${fart.toFixed(2)}`;
    });
    t.diagnostic(`${namn}: ${lagen.join('. ')}`);
  }
  assert.deepEqual(fel, []);
});

// Ett litet påhittat paket med 25 bilder i sekunden, alltså 40 ms per ruta. Rutorna är räknade för hand.
const BYTET = 'BYTET';
const film = (avtryck: string, handling: string, fran: string, rutor: number, till: string, mer: Partial<Rad> = {}): Rad => ({
  avtryck, kategori: 'prov', mapp: 'L1', niva: 1, fran, till, rutor, handling, segment: [`bilder-${avtryck}`], ...mer,
});
const tillPlats = (plats: 1 | 2): Partial<Rad> => ({ mal: { plats, hand: 1, kort: 1 }, kort: [{ rutor: [0, 6], lagger: `P${plats}H1C1` }] });
const tillDealern = (kort: 2 | 3): Partial<Rad> => ({ mal: { kort }, kort: [{ rutor: [0, 6], lagger: `DC${kort}` }] });
const LITET: Lista = {
  bilderPerSekund: 25,
  bild: { bredd: 16, hojd: 9 },
  poser: Object.fromEntries([VILAN, SKON, BYTET].map((namn) => [namn, { ankare: namn, version: `version-${namn}` }])),
  rader: [
    film('vagen', 'till-skon', VILAN, 10, SKON),
    film('draget', 'dra-kort', SKON, 8, BYTET),
    film('vandningen', 'vand-kort', VILAN, 30, VILAN),
    film('delningen', 'dela', VILAN, 25, VILAN, { mal: { plats: 1, hand: 2 } }),
    film('ett-skon', 'ge-kort', BYTET, 14, SKON, tillPlats(1)),
    film('ett-bytet', 'ge-kort', BYTET, 18, BYTET, tillPlats(1)),
    film('tva-skon', 'ge-kort', BYTET, 16, SKON, tillPlats(2)),
    film('tva-bytet', 'ge-kort', BYTET, 15, BYTET, tillPlats(2)),
    // Dealerns andra kort börjar vid skon och går inte att nå från handbytet. Det tredje har bara en film till skon.
    film('dealern-tva', 'ge-kort', SKON, 12, SKON, tillDealern(2)),
    film('dealern-tre', 'ge-kort', BYTET, 13, SKON, tillDealern(3)),
  ],
};
/** Precis så långa som det lilla paketets längsta kedjor. */
const PRECIS: Tider = { leadMs: 1560, cardMs: 920, KORT_MED_OVERLAPP_MS: 720 };
const LANGST: Readonly<Record<Tal, string>> = { leadMs: 'vandningen', cardMs: 'tva-skon', KORT_MED_OVERLAPP_MS: 'ett-bytet' };
const medLangd = (avtryck: string, mer: number): Lista => ({
  ...LITET, rader: LITET.rader.map((rad) => (rad.avtryck === avtryck ? { ...rad, rutor: rad.rutor + mer } : rad)),
});
const utanFilm = (...borta: string[]): Lista => ({ ...LITET, rader: LITET.rader.filter(({ avtryck }) => !borta.includes(avtryck)) });

test('räkningen: rätt film är längst i varje läge, och skarvrutan räknas en gång per följd', () => {
  const matta = matningar(LITET);
  const rutor = (tal: Tal): [string, number | null][] => matta[tal].map(({ steg: ett, spelning }) => [medOrd(ett), gar(spelning) ? spelning.rutor : null]);
  // Vägen till skon är 10 rutor. En vändning på 30 och vägen är 30 + 10 - 1.
  assert.deepEqual(rutor('leadMs'), [['till-skon', 10], ['vand-kort', 39], ['dela, plats 1, hand 2', 34]]);
  // Draget är 8 rutor och går före varje kort utom dealerns andra: 8 + 14 - 1, 8 + 16 - 1, 12 och 8 + 13 - 1.
  const NAMN = ['ge-kort, plats 1, hand 1, kort 1', 'ge-kort, plats 2, hand 1, kort 1', 'ge-kort, kort 2', 'ge-kort, kort 3'];
  assert.deepEqual(new Map(rutor('cardMs')), new Map([[NAMN[0], 21], [NAMN[1], 23], [NAMN[2], 12], [NAMN[3], 20]]));
  // Med överlapp är draget med i filmen. Dealerns kort har ingen sådan film här, så de går över skon och mäts inte.
  assert.deepEqual(new Map(rutor('KORT_MED_OVERLAPP_MS')), new Map([[NAMN[0], 18], [NAMN[1], 15], [NAMN[2], null], [NAMN[3], null]]));
  assert.deepEqual(new Set(utanOverlapp(matta)), new Set([NAMN[2], NAMN[3]]));
  for (const tal of TALEN) assert.equal(langsta(LITET, matta[tal])?.film.avtryck, LANGST[tal], tal);
});

test('fälls: 1 ms för lite, i vart och ett av talen', () => {
  assert.deepEqual(tidsfel(LITET, PRECIS), []);
  for (const tal of TALEN) {
    const fel = tidsfel(LITET, { ...PRECIS, [tal]: PRECIS[tal] - 1 });
    assert.equal(fel.length, 1, tal);
    assert.ok(fel[0]!.startsWith(`${tal} är ${PRECIS[tal] - 1} ms`) && fel[0]!.includes(LANGST[tal]), fel[0]);
  }
});

test('fälls: en film som blir en ruta längre. En som blir kortare fäller inte', () => {
  for (const tal of TALEN) {
    const fel = tidsfel(medLangd(LANGST[tal], 1), PRECIS);
    assert.equal(fel.length, 1, tal);
    assert.ok(fel[0]!.startsWith(`${tal} är `), fel[0]);
    assert.deepEqual(tidsfel(medLangd(LANGST[tal], -5), PRECIS), [], tal);
  }
});

test('fälls: en rörelse utan film, eller med film som inte går att nå', () => {
  assert.deepEqual(tidsfel(utanFilm('vandningen'), PRECIS), ['leadMs: vand-kort har ingen film']);
  assert.ok(tidsfel(utanFilm('vagen'), PRECIS).includes('leadMs: till-skon har ingen film'));
  assert.ok(tidsfel(utanFilm('draget'), PRECIS).includes('cardMs: ge-kort, kort 3 har film men går inte att nå'));
});

test('överlapp får saknas för ett spelarkort och för alla: då går kortet över skon och ryms i cardMs', () => {
  const ETT = 'ge-kort, plats 1, hand 1, kort 1', TVA = 'ge-kort, plats 2, hand 1, kort 1';
  // Över skon tar kortet 14 + 8 - 1 rutor, 840 ms. Det är mer än tiden för överlapp, men ingen film är för lång.
  const utanEn = utanFilm('ett-bytet'), utanAlla = utanFilm('ett-bytet', 'tva-bytet');
  assert.deepEqual(tidsfel(utanEn, PRECIS), []);
  assert.deepEqual(tidsfel(utanAlla, PRECIS), []);
  assert.ok(utanOverlapp(matningar(utanEn)).includes(ETT) && !utanOverlapp(matningar(utanEn)).includes(TVA));
  assert.ok([ETT, TVA].every((vad) => utanOverlapp(matningar(utanAlla)).includes(vad)));
  assert.equal(langsta(utanEn, matningar(utanEn).KORT_MED_OVERLAPP_MS)?.film.avtryck, 'tva-bytet');
  assert.equal(langsta(utanAlla, matningar(utanAlla).KORT_MED_OVERLAPP_MS), undefined);
});

test('fälls: en film med överlapp som är längre än vägen över skon', () => {
  // 18 + 10 rutor mot 21 över skon. Den kortaste vägen går över skon, men filmen är för lång ändå.
  const fel = tidsfel(medLangd('ett-bytet', 10), PRECIS);
  assert.equal(fel.length, 1);
  assert.ok(fel[0]!.startsWith('KORT_MED_OVERLAPP_MS är 720 ms') && fel[0]!.includes('tar 1.12 s: ett-bytet'), fel[0]);
});

test('fälls: en händelse som måste spelas fortare än 1,5 gånger', () => {
  // Vändningen till vilan är 30 rutor, 1 200 ms. På 800 ms är farten precis 1,5.
  const { rutor, kort, stannar } = rorelserna(grafUr(LITET), [[VANDNING]], false);
  assert.deepEqual([rutor, kort, stannar], [30, 0, []]);
  assert.equal(forFort(rutor, vantan(kort, { ...PRECIS, leadMs: 800 }, false), 25), false);
  assert.equal(forFort(rutor, vantan(kort, { ...PRECIS, leadMs: 799 }, false), 25), true);
  // Varje kort ger bordet sin tid, i det läge som gäller.
  assert.deepEqual([false, true].map((medOverlapp) => vantan(3, PRECIS, medOverlapp)), [1560 + 3 * 920, 1560 + 3 * 720]);
  // Dealerns tredje kort: med vägen 10 + 8 + 13 - 2 rutor. Utan vändningens film stannar händelsen inte tyst.
  assert.equal(rorelserna(grafUr(LITET), [[dealerkort(3)]], true).rutor, 29);
  assert.deepEqual(rorelserna(grafUr(utanFilm('vandningen')), [[VANDNING]], false).stannar, ['vand-kort']);
});
