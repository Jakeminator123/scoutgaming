// Serverns händelser blir moment: det dealern ska göra, i ordning, och korten som låg på bordet före planen. Ren kod.
//
// Momenten räknas bara ur presentationen och läget, aldrig ur klippen eller dealerns slag. Samma kort ger därför samma moment
// med docka och med film. Saknas rundan eller kortet blir det inget moment, och aldrig ett fel. Ett moment bär bara kortets
// dragnummer: vad kortet är står i `lagger`, och ett dolt kort har inget motiv.
import type { KortId } from '@scout/innehall-bord/format';
import type { Ankarnamn, Klippmal } from '@scout/innehall-rorelsescheman/format';
import type { Handelse, Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Bordslage, Bordsrunda, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import type { Bordskort } from '@scout/visning-klippvaljare';
import type { Moment } from './index.ts';
import { korttider } from './klocka.ts';

/** Vilan. Där börjar och slutar varje plan. */
export const VILAN: Ankarnamn = 'A1';
const SKON: Ankarnamn = 'A2.3';
/** Kortet går över till andra handen. Slutar ett kort här har handen dragit nästa kort på hemvägen. */
export const HANDBYTET: Ankarnamn = 'A2M';
const VID_KORTET: Ankarnamn = 'A3';
const INSAMLINGEN: Ankarnamn = 'S1';

/**
 * En händelse som dealern gör något vid, eller som ändrar korten på bordet. `syns` är när kortets summa får synas, på serverns
 * klocka: då ska det senast ligga. `tar` är kort som lämnar sin plats.
 */
export type Sak = {
  readonly handling: Handling; readonly mal: Klippmal; readonly till: Ankarnamn;
  readonly drag?: number | undefined; readonly syns?: number | undefined; readonly lagger?: Bordskort; readonly tar?: readonly KortId[];
};
/** `sak` är null för vägarna emellan. `still`: dealern rör sig inte. */
export type Momentrad = { readonly moment: Moment; readonly sak: Sak | null; readonly still: boolean };

/** Ruta 6 i läget är plats 1, närmast skon. */
const platsen = (box: number): number => 7 - box;
const kortId = ({ plats, hand, kort }: Klippmal): KortId => (plats === undefined ? `DC${kort}` : `P${plats}H${hand}C${kort}`) as KortId;
const lagt = (mal: Klippmal, kort: Kort | null): Bordskort => ({ id: kortId(mal), motiv: kort && { r: kort.r, s: kort.s } });

/** Numren som dealerns kort drogs på, i ordning. Läget bär inte extrakorten förrän pengarna är bokförda, så de läses ur planen. */
function dealerdrag({ dealer, holeDraw }: Bordsrunda, events: Presentation['events']): readonly number[] {
  const ur = events.flatMap((h) => (h.type === 'deal' && h.to === 'dealer' ? h.shoeDraw : []));
  return [...new Set([...dealer.map(({ shoeDraw }) => shoeDraw), holeDraw, ...ur])].filter((drag) => drag !== undefined).sort((a, b) => a - b);
}

/** Ett insatsfönster öppnas: platserna från 7 till 1, och sist dealerns kort på vägen hem. */
function insamlingen(ligger: readonly Bordskort[]): readonly Sak[] {
  if (ligger.length === 0) return [];
  const korten = (forst: string): KortId[] => ligger.flatMap(({ id }) => (id.startsWith(forst) ? id : []));
  const samla = (mal: Klippmal, till: Ankarnamn, tar: readonly KortId[]): Sak => ({ handling: 'samla-in', mal, till, tar });
  return [
    samla({}, INSAMLINGEN, []),
    ...[7, 6, 5, 4, 3, 2, 1].flatMap((plats) => (korten(`P${plats}`).length > 0 ? samla({ plats }, INSAMLINGEN, korten(`P${plats}`)) : [])),
    samla({}, VILAN, korten('D')),
  ];
}

/** Det som händer i planen, i serverns ordning, utan vägarna emellan. `bord` är korten som låg före planen. */
export function sakerUr(presentation: Presentation, { round }: Bordslage, ligger: readonly Bordskort[] = []): { bord: readonly Bordskort[]; saker: readonly Sak[] } {
  const { events } = presentation;
  // Bordet töms först när nästa insatsfönster öppnas, och då bär läget inga kort. Till dess ligger de kvar.
  const oppnas = events.some(({ type }) => type === 'idle');
  if (!round || oppnas) return { bord: ligger, saker: oppnas ? insamlingen(ligger) : [] };
  const drag = dealerdrag(round, events);
  const tider = korttider(presentation);
  const synsVid = (nr: number, vands: boolean): number | undefined => tider.find(({ shoeDraw, vand }) => shoeDraw === nr && vand === vands)?.syns;
  const handen = (box: number | null, nr: number | null) => round.hands.find((hand) => hand.box === box && hand.handNr === nr);
  const vid = (handling: Handling, mal: Klippmal = {}): Sak => ({ handling, mal, till: VILAN });
  const blackjack = events.some((h) => h.type === 'peek' && h.dealerBlackjack);

  function sakerna(h: Handelse): Sak | readonly Sak[] {
    switch (h.type) {
      case 'deal': {
        const nr = (h.to === 'dealer' ? drag.indexOf(h.shoeDraw) : (handen(h.box, h.handNr)?.cards ?? []).findIndex(({ shoeDraw }) => shoeDraw === h.shoeDraw)) + 1;
        if (nr === 0) return [];
        const mal = h.to === 'dealer' ? { kort: nr } : { plats: platsen(h.box!), hand: h.handNr!, kort: nr };
        return { handling: 'ge-kort', mal, till: VID_KORTET, drag: h.shoeDraw, syns: synsVid(h.shoeDraw, false), lagger: lagt(mal, h.card) };
      }
      case 'reveal': {
        const mal = { kort: drag.indexOf(h.shoeDraw) + 1 };
        if (mal.kort === 0) return [];
        return { ...vid('vand-kort'), drag: h.shoeDraw, syns: synsVid(h.shoeDraw, true), lagger: lagt(mal, h.card), tar: [kortId(mal)] };
      }
      case 'peek': {
        const mal = { kort: drag.indexOf(round!.holeDraw ?? -1) + 1 };
        return mal.kort === 0 ? vid('titta') : { ...vid('titta'), drag: round!.holeDraw, lagger: lagt(mal, null), tar: [kortId(mal)] };
      }
      // Handens andra kort blir den nya handens första. Källan sägs bara när den inte är handen närmast före, som i listan: annars
      // hade dealern tagit kortet ur fel hand på bilden.
      case 'split': {
        const kort = handen(h.box, h.nyttHandNr)?.cards[0];
        if (!kort) return [];
        const [plats, hand] = [platsen(h.box), h.nyttHandNr];
        return {
          handling: 'dela', mal: { plats, hand, ...(h.handNr === hand - 1 ? {} : { franHand: h.handNr }) }, till: SKON, drag: kort.shoeDraw,
          lagger: lagt({ plats, hand, kort: 1 }, kort), tar: [kortId({ plats, hand: h.handNr, kort: 2 })],
        };
      }
      case 'insurance':
        if (h.steg === 'erbjuden') return vid('erbjud-forsakring');
        return h.steg === 'avgjord' && h.box !== null ? vid('forsakring', { plats: platsen(h.box), riktning: blackjack ? 'ut' : 'in' }) : [];
      case 'turn': return vid('peka', { plats: platsen(h.box) });
      // Serverns ord för varje hand. synligPresentation tar bort resultatet, så klienten får det inte i dag.
      case 'settle':
        return h.hands.flatMap(({ box, outcome }) => (outcome === 'push' ? [] : vid('marker', { plats: platsen(box), riktning: outcome === 'lose' ? 'in' : 'ut' })));
      case 'double': case 'idle': return [];
    }
  }

  const iPlanen = new Set(events.flatMap((h) => (h.type === 'deal' ? h.shoeDraw : [])));
  const delning = events.find((h) => h.type === 'split');
  const vands = events.some((h) => h.type === 'reveal');
  const spelarnas = round.hands.flatMap(({ box, handNr, cards }) => cards.flatMap((kort, i) => {
    if (iPlanen.has(kort.shoeDraw ?? -1)) return [];
    // Före delningen låg det delade kortet på den gamla handen. Alla andra kort ligger där de låg.
    const delat = i === 0 && delning?.box === box && delning.nyttHandNr === handNr;
    return lagt(delat ? { plats: platsen(box), hand: delning.handNr, kort: 2 } : { plats: platsen(box), hand: handNr, kort: i + 1 }, kort);
  }));
  const dealerns = drag.flatMap((nr, i) => {
    if (iPlanen.has(nr)) return [];
    const kort = round.dealer.find(({ shoeDraw }) => shoeDraw === nr) ?? null;
    // Baksidan tills planen vänder det, också om läget redan bär kortet.
    return lagt({ kort: i + 1 }, nr === round.holeDraw && vands ? null : kort);
  });
  return { bord: [...spelarnas, ...dealerns], saker: events.flatMap(sakerna) };
}

/**
 * Sakerna med vägarna emellan. Ett kort är upp till tre moment: draget, given och handen hem. Handen går hem till handbytet bara
 * när nästa sak är ett kort, annars till skon. Allt annat än kort görs från vilan. Svepet går i stället för vägen till skon i
 * rundans första plan, i samma väntan som given.
 *
 * `still` är sakerna som görs utan att dealern rör sig: de räknas inte när vägarna väljs.
 */
export function kedjan(saker: readonly Sak[], { startAt, endAt, events }: Presentation, still: ReadonlySet<Sak> = new Set(), svep = true): readonly Momentrad[] {
  type Utkast = Pick<Sak, 'handling' | 'mal' | 'till' | 'drag' | 'syns'> & Pick<Momentrad, 'sak' | 'still'> & { readonly fran: Ankarnamn };
  const utkast: Utkast[] = [];
  let star = VILAN;
  // Bara rundans första plan ger ett kort med baksidan upp.
  let svepa = svep && events.some((h) => h.type === 'deal' && h.faceDown);
  const ga = (handling: Handling, till: Ankarnamn, mer: Partial<Utkast> = {}): void => {
    utkast.push({ handling, mal: {}, fran: star, till, sak: null, still: false, ...mer });
    star = till;
  };
  for (const [i, sak] of saker.entries()) {
    const { handling, mal, till, drag, syns } = sak;
    if (still.has(sak)) {
      ga(handling, star, { mal, sak, still: true, drag, syns });
      continue;
    }
    if (handling !== 'ge-kort') {
      if (star === SKON) ga('fran-skon', VILAN);
      ga(handling, till, { mal, sak, drag, syns });
      continue;
    }
    if (star === VILAN) {
      ga(svepa ? 'svep' : 'till-skon', SKON);
      svepa = false;
    }
    if (star === SKON) ga('dra-kort', HANDBYTET, { drag, syns });
    ga(handling, till, { mal, sak, drag, syns });
    const nasta = saker.slice(i + 1).find((en) => !still.has(en));
    ga('hand-hem', nasta?.handling === 'ge-kort' ? HANDBYTET : SKON, { mal, syns });
  }
  if (star === SKON) ga('fran-skon', VILAN);

  // Ett moment är över när nästa kort ska ligga, och börjar tidigast när kortet före det låg.
  const klara: number[] = [];
  for (const { syns } of utkast.toReversed()) klara.unshift(Math.min(klara[0] ?? endAt, syns ?? Infinity));
  let [tidigast, slut] = [startAt, klara[0] ?? endAt];
  return utkast.map(({ handling, mal, fran, till, sak, still: stilla, drag }, nr) => {
    const klar = klara[nr]!;
    if (klar > slut) [tidigast, slut] = [slut, klar];
    const kort = drag === undefined ? {} : { kort: { shoeDraw: drag } };
    return { sak, still: stilla, moment: { nr, handling, mal, fran, till, tidigast, klar, ...kort } };
  });
}

/** `ligger` är korten på bordet när ett insatsfönster öppnas. Då samlas de in. */
export function momentUr(presentation: Presentation, lage: Bordslage, ligger: readonly Bordskort[] = []): readonly Moment[] {
  return kedjan(sakerUr(presentation, lage, ligger).saker, presentation).map(({ moment }) => moment);
}
