// Ordningen i kartans högerruta: vilket läge som visas, vilken knapp som är fylld, vad som står bredvid och vad som ligger under
// Mer. Ren kod, så att en ny knapp får ett prov som säger var den hamnar. hogerruta.tsx ritar det som står här.
import { farUnderkannas } from '../../../delar/klippforsok.ts';
import { forstaVagen } from './grannar.ts';
import { farJusteras } from './justering.ts';
import { arEgetOgjort, arNytt, arOgjort, dealernsVagar, harFil, type Klipp, type Ruta, type Urval, type Vag } from './karta.ts';

/**
 * `valen` är Förval, Variant, Välj bort och Ångra, och `tagningen` de bilder som klippen är gjorda av. `underkann` hör till ett nytt
 * klipp och `underkann-igen` till ett filmklipp som redan är godkänt. `andra-vagar` är listans vägar som dealern inte har klipp på.
 * `direktiv` är fälten för hur dealern gör, som hör till kortet och inte till ett klipp. `bestall` öppnar rutan Beställ ett klipp på
 * ett hål, och `gor-klar` samma ruta för ett klipp som inte är färdigt för dockan.
 */
export type Knapp =
  | 'godkann' | 'underkann' | 'valen' | 'spela' | 'justera' | 'tagningen' | 'underkann-igen' | 'andra-vagar' | 'direktiv' | 'bestall' | 'gor-klar';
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
const garAttValja = (klipp: Klipp): boolean => klipp.rad !== undefined && !arNytt(klipp) && !arUnderkandFilm(klipp) && !arEgetOgjort(klipp);

/**
 * `vag` är kortet som visas, och null när rutan inte har något klipp. `justerar` är sant när läget Justera är begärt, och `harSpar`
 * när kortets rörelse har ett spår. `harDirektiv` är sant när en dealer är vald och servern har gett rutan ett kort att skriva på.
 * `bestall` är sant när dealern är en docka och rutan har ett kort att beställa på.
 *
 * - **Justera öppnas bara för en rörelse med spår.** Knappen står kvar utan spår, och säger då att det kommer.
 * - **Spela gäller klippet som ska granskas,** alltså det första nya som har en egen fil, och annars kortets första klipp.
 * - **Justera gäller alltid kortets första klipp.** Utan egen fil hade Spela och Justera visat en annan rörelse, så då är de borta.
 * - **Valen** finns när något klipp är inlagt och går att välja, också bredvid ett nytt.
 * - **Godkänn** är fylld bara för ett nytt klipp. Ett underkänt filmklipp har den utan fyllning.
 * - **Direktivet** står sist bredvid, också på ett hål. I Justera finns det inte.
 * - **Beställ** är hålets fyllda knapp, när dealern är en docka.
 * - **Gör klar** finns när ett klipp inte är färdigt för dockan. Den är fylld bara när inget går att spela, och aldrig före Godkänn.
 *   Ett eget klipp som inte är färdigt går varken att granska eller att välja.
 * - **Under Mer** ligger det man sällan behöver: också att ta tillbaka ett godkännande, och vägarna där inget går att välja.
 */
export function hogerruta({ ruta, vag, justerar, harSpar, harDirektiv, bestall = false }: {
  ruta: Ruta; vag: Vag | null; justerar: boolean; harSpar: boolean; harDirektiv: boolean; bestall?: boolean;
}): Ordning {
  const klippen = vag && ruta.vagar.some(({ id }) => id === vag.id) ? vag.klipp : [];
  const [forsta] = klippen;
  const utanKnappar = { fylld: null, bredvid: [], mer: [], spelas: null } as const;
  const direktiv: readonly Knapp[] = harDirektiv ? ['direktiv'] : [];
  if (!forsta) return { lage: 'hal', ...utanKnappar, fylld: bestall ? 'bestall' : null, bredvid: direktiv };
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
  ];
  const mer = underMer.flatMap(([knapp, finns]) => (finns ? [knapp] : []));
  const gorKlar: readonly Knapp[] = klippen.some(arOgjort) ? ['gor-klar'] : [];
  if (klippen.some(arNytt)) return { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann', ...valen, ...spela, ...gorKlar, ...direktiv], mer, spelas };
  const fylld = spelas ? 'spela' : (gorKlar[0] ?? null);
  return { lage: 'granskat', fylld, bredvid: [...valen, ...igen, ...(fylld === 'gor-klar' ? [] : gorKlar), ...direktiv], mer, spelas };
}
