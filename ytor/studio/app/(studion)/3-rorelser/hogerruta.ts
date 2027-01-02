// Ordningen i kartans högerruta: vilket läge som visas, vilken knapp som är fylld, vad som står bredvid och vad som ligger under
// Mer. Ren kod, så att en ny knapp får ett prov som säger var den hamnar. hogerruta.tsx ritar det som står här.
import { farUnderkannas } from '../../../delar/klippforsok.ts';
import { forstaVagen } from './grannar.ts';
import { farJusteras } from './justering.ts';
import { arNytt, dealernsVagar, harFil, type Klipp, type Ruta, type Urval, type Vag } from './karta.ts';

/**
 * `valen` är Förval, Variant, Välj bort och Ångra, och `tagningen` de bilder som klippen är gjorda av. `underkann` hör till ett nytt
 * klipp och `underkann-igen` till ett filmklipp som redan är godkänt. `andra-vagar` är listans vägar som dealern inte har klipp på.
 * `direktiv` är fälten för hur dealern gör, som hör till kortet och inte till ett klipp. `flytta` är listan Flytta till …, som lägger ett
 * klipp på ett annat kort.
 */
export type Knapp = 'godkann' | 'underkann' | 'valen' | 'spela' | 'justera' | 'tagningen' | 'underkann-igen' | 'andra-vagar' | 'direktiv' | 'flytta';
export type Lage = 'hal' | 'nytt' | 'granskat' | 'justera';
/** Varje knapp står på högst en plats. Det som inte står med visas inte. */
export type Ordning = {
  readonly lage: Lage; readonly fylld: Knapp | null; readonly bredvid: readonly Knapp[]; readonly mer: readonly Knapp[];
  /** Klippet som Spela gäller. Null när knappen inte finns. */
  readonly spelas: Klipp | null;
};

/**
 * Vägen som visas innan någon har valt en. Har dealern klipp på rutan är det en av hennes, också när allt är bortvalt: annars hade
 * kortet bytt väg när det sista klippet valdes bort, och förklaringen hamnat vid fel klipp.
 */
export const vagenAttVisa = (ruta: Ruta, urval: Urval): Vag | null => forstaVagen({ ...ruta, vagar: dealernsVagar(ruta.vagar) }, urval);

/** Ett underkänt filmklipp går inte att välja förrän någon godkänner det. En dockas rörelse som är bortvald går att välja igen. */
const arUnderkandFilm = ({ rad }: Klipp): boolean => rad?.klipp.slag === 'film' && rad.granskning === 'underkand';
const garAttValja = (klipp: Klipp): boolean => klipp.rad !== undefined && !arNytt(klipp) && !arUnderkandFilm(klipp);

/**
 * `vag` är kortet som visas, och null när rutan inte har något klipp. `justerar` är sant när läget Justera är begärt, och `harSpar`
 * när kortets rörelse har ett spår. `harDirektiv` är sant när en dealer är vald och servern har gett rutan ett kort att skriva på.
 *
 * - **Justera öppnas bara för en rörelse med spår.** Knappen står kvar utan spår, och säger då att det kommer.
 * - **Spela gäller klippet som ska granskas,** alltså det första nya som har en egen fil, och annars kortets första klipp.
 * - **Justera gäller alltid kortets första klipp.** Utan egen fil hade Spela och Justera visat en annan rörelse, så då är de borta.
 * - **Valen** finns när något klipp är inlagt och går att välja, också bredvid ett nytt.
 * - **Godkänn** är fylld bara för ett nytt klipp. Ett underkänt filmklipp har den utan fyllning.
 * - **Direktivet** står sist bredvid, också på ett hål. I Justera finns det inte.
 * - **Ett hål har ingen fylld knapp än.** Platsen är Beställ:s, som kommer i 6.4-2.
 * - **Under Mer** ligger det man sällan behöver: också att ta tillbaka ett godkännande, och vägarna där inget går att välja.
 * - **Flytta till …** ligger sist under Mer, när något klipp går att välja. Handtaget på klippets rad öppnar samma lista.
 */
export function hogerruta({ ruta, vag, justerar, harSpar, harDirektiv }: {
  ruta: Ruta; vag: Vag | null; justerar: boolean; harSpar: boolean; harDirektiv: boolean;
}): Ordning {
  const klippen = vag && ruta.vagar.some(({ id }) => id === vag.id) ? vag.klipp : [];
  const [forsta] = klippen;
  const utanKnappar = { fylld: null, bredvid: [], mer: [], spelas: null } as const;
  const direktiv: readonly Knapp[] = harDirektiv ? ['direktiv'] : [];
  // Beställ (6.4-2) blir hålets fyllda knapp.
  if (!forsta) return { lage: 'hal', ...utanKnappar, bredvid: direktiv };
  const kanJusteras = harFil(forsta) && farJusteras(forsta) === 'ja';
  // Läget har sina egna knappar, i justera.tsx.
  if (justerar && harSpar && kanJusteras) return { lage: 'justera', ...utanKnappar };

  const spelas = klippen.find((klipp) => arNytt(klipp) && harFil(klipp)) ?? (harFil(forsta) ? forsta : null);
  const spela: readonly Knapp[] = spelas ? ['spela'] : [];
  const valen: readonly Knapp[] = klippen.some(garAttValja) ? ['valen'] : [];
  const igen: readonly Knapp[] = klippen.some(arUnderkandFilm) ? ['godkann'] : [];
  const underMer: readonly (readonly [Knapp, boolean])[] = [
    ['justera', kanJusteras], ['tagningen', klippen.some(({ tagning }) => tagning.length > 0)],
    ['underkann-igen', klippen.some(({ rad }) => rad !== undefined && farUnderkannas(rad))],
    ['andra-vagar', dealernsVagar(ruta.vagar).length < ruta.vagar.length],
    ['flytta', klippen.some(garAttValja)],
  ];
  const mer = underMer.flatMap(([knapp, finns]) => (finns ? [knapp] : []));
  if (klippen.some(arNytt)) return { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann', ...valen, ...spela, ...direktiv], mer, spelas };
  return { lage: 'granskat', fylld: spelas ? 'spela' : null, bredvid: [...valen, ...igen, ...direktiv], mer, spelas };
}

// Listan Flytta till … och Mer ---------------------------------------------------------------------------------------------------

/** `klipp` är nyckeln till klippet vars lista är öppen, och `bett` hur många gånger ett handtag har bett om listan. */
export type Flyttlista = { readonly klipp: string | null; readonly bett: number };
export type Listhandelse =
  | { readonly slag: 'handtag'; readonly klipp: string }
  | { readonly slag: 'knapp'; readonly klipp: string | null }
  | { readonly slag: 'mer-stangd' };

/**
 * Handtaget på ett klipp ber om listan varje gång, också för klippet som redan är valt: då öppnas Mer igen och fokus går dit.
 * Knappen i listan öppnar och stänger den. Stängs Mer för hand stängs listan också, så att kartan slutar lysa för klippet.
 */
export function flyttlistan({ bett }: Flyttlista, hande: Listhandelse): Flyttlista {
  if (hande.slag === 'handtag') return { klipp: hande.klipp, bett: bett + 1 };
  return { klipp: hande.slag === 'knapp' ? hande.klipp : null, bett };
}

/** `oppen` är sant när något under Mer ska synas: listan Flytta till …, eller knappen Justera när läget just har stängts. */
export type Merlage = { readonly oppen: boolean; readonly bett: number };
/** Mer öppnas när något där inne just har blivit öppet, och varje gång ett handtag ber om listan. Den stängs bara för hand. */
export const merOppnas = (forra: Merlage, nu: Merlage): boolean => (nu.oppen && !forra.oppen) || nu.bett !== forra.bett;
