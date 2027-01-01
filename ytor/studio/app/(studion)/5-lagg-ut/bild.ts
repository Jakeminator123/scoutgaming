// Scenen i 3D i steg 5, och bilden av den vid trycket, utan React. Det är samma 3D-scen som i steg 4, med dockan i vila.
//
// Bilden får aldrig hindra något: går den inte att ta eller skicka läggs scenen ut ändå. Den går inte att rätta efteråt, så det tas
// hellre ingen bild än en där dealern, rummet eller bordet saknas.
import type { Scenutkast } from '@scout/innehall-scener/format';
import type { Uppspelare } from '@scout/visning-scen3d';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Scenpekare } from '../../../scenadress.ts';
import { STILLBILD, type Stillbildsfraga } from '../../../scenrutter.ts';
import type { Utbud } from '../../../utbud.ts';
import { visningen } from '../../../valen.ts';
import { ettITaget } from '../../(skapa-dealer)/1-input/personforsok.ts';
import { VILANS_FIL } from '../3-rorelser/leden.ts';
import { delarna, forstaScenen } from '../4-gra-studio/delarna.ts';
import { lasRorelse } from '../4-gra-studio/dockan.ts';
import { type Laggutfall, type Sett, skapaLaggforsok } from './laggforsok.ts';

/** Adressen till bordets fil, och början på adressen till dockan. Null när de inte går att nå härifrån. */
export type Scenfiler = { readonly bord: string | null; readonly docka: string | null };
/** Bilden, eller null när scenen inte kom fram hel. Nekas aldrig. */
export type TaBild = () => Promise<Blob | null>;
/** ingen: scenen går inte att visa i 3D, och då ritas den ur valen. */
export type Scenlage = { readonly slag: 'hamtar' | 'klar'; readonly ta: TaBild } | { readonly slag: 'ingen' };

/** Så länge får vilan hämtas, i ms. */
const VILANS_TID = 15_000;
/** Så länge får bilden och svaret ta tillsammans vid trycket, i ms. Sedan läggs scenen ut utan den. */
export const BILDTID = 8_000;

/** Allt som är valt finns och går att visa. Ett förval i stället hade gett bilden av en annan scen. */
export function garAttVisa({ dealer, bakgrund, bord, sko, slask }: Scenutkast, utbud: Utbud): boolean {
  const finns = (lista: readonly { readonly id: string }[], id: string): boolean => lista.some((rad) => rad.id === id);
  return dealer === 'docka' && visningen(bakgrund, utbud) !== null && finns(utbud.bord, bord) && finns(utbud.skor, sko) && finns(utbud.slaskar, slask);
}

type Underlag = { readonly utkast: Scenutkast; readonly utbud: Utbud; readonly filer: { readonly bord: string; readonly docka: string } };
type Val = { hamta?: typeof fetch; ladda?: () => Promise<Pick<typeof import('@scout/visning-scen3d'), 'skapaUppspelare'>> };

/**
 * Öppnar scenen på ytan. Läget blir `klar` först när bordet, rummet och dockan syns, och `ingen` så fort något av dem uteblir eller
 * går sönder. Svaret stänger scenen, och sedan sägs inget mer. `hamta` och `ladda` är till för provet: nätet och 3D-koden.
 */
export function oppnaScenen(
  yta: HTMLCanvasElement, { utkast, utbud, filer }: Underlag, vidLage: (lage: Scenlage) => void,
  { hamta = fetch, ladda = () => import('@scout/visning-scen3d') }: Val = {},
): () => void {
  let oppen: Uppspelare | null = null;
  let slut = false;
  const stang = (): void => {
    slut = true;
    const den = oppen;
    oppen = null;
    den?.stang();
  };
  const geUpp = (): void => {
    if (slut) return;
    stang();
    vidLage({ slag: 'ingen' });
  };

  const oppna = async (): Promise<void> => {
    const { visning, bord, sko, slask } = delarna(utkast, utbud);
    const [{ skapaUppspelare }, vila] = await Promise.all([
      ladda(), lasRorelse(filer.docka + VILANS_FIL, AbortSignal.timeout(VILANS_TID), hamta),
    ]);
    if (slut) return;
    // Utan vilan syns dockan inte förrän hon rör sig.
    if (!vila) throw new Error('Dealerns vila gick inte att hämta.');
    const denna = skapaUppspelare({ yta, scen: forstaScenen({ bord, sko, slask }), filer: { bord: filer.bord }, niva: 'dator', fel: geUpp });
    oppen = denna;
    denna.bytTillbehor({ sko, slask });
    await denna.klar;
    await Promise.all([
      denna.bytBakgrund(visning, visning.slag === 'rum' ? visning.bild : undefined),
      denna.docka({ fil: `${filer.docka}docka.glb`, vila }),
    ]);
  };
  const framme = oppna().catch(geUpp);

  const ta: TaBild = async () => {
    await framme;
    return oppen ? oppen.stillbild({ bredd: STILLBILD.bredd, hojd: STILLBILD.hojd }) : null;
  };
  vidLage({ slag: 'hamtar', ta });
  void framme.then(() => {
    if (!slut) vidLage({ slag: 'klar', ta });
  });
  return stang;
}

// Trycket ----------------------------------------------------------------------------------------------------------

/** I bitar, för en funktion tar inte emot en hel bild som argument. */
async function somBase64(bild: Blob): Promise<string> {
  const byte = new Uint8Array(await bild.arrayBuffer());
  let text = '';
  for (let i = 0; i < byte.length; i += 0x8000) text += String.fromCharCode(...byte.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Tar bilden och skickar den. Klar senast efter `tid`, hur det än gick, och nekas aldrig. Ett sent svar läser ingen. */
export async function skickaBilden({ id, revision }: Scenpekare, ta: TaBild, { hamta, tid = BILDTID }: { hamta?: typeof fetch; tid?: number } = {}): Promise<void> {
  const styr = new AbortController();
  let klocka: ReturnType<typeof setTimeout> | undefined;
  const skicka = async (): Promise<void> => {
    const bild = await ta();
    if (!bild || bild.size > STILLBILD.storst) return;
    const fraga: Stillbildsfraga = { revision, bild: await somBase64(bild) };
    if (styr.signal.aborted) return;
    await posta(`/api/scener/${id}/stillbild`, fraga, (ra) => (arObjekt(ra) && ra.sparad === true ? true : null), { tid, avbrott: styr.signal, ...(hamta && { hamta }) });
  };
  try {
    // Inte Promise.withResolvers, som saknas i äldre webbläsare.
    const forSent = new Promise<void>((klar) => {
      klocka = setTimeout(() => {
        styr.abort();
        klar();
      }, tid);
    });
    await Promise.race([skicka(), forSent]);
  } catch {
    // Scenen läggs ut utan bilden.
  } finally {
    clearTimeout(klocka);
  }
}

/** Hela trycket: bilden först, för den hör till versionen som Lägg ut skriver. Utan `ta` skickas ingen. Ett tryck till under tiden gör inget. */
export function skapaTrycket(val: { hamta?: typeof fetch; tid?: number } = {}) {
  const laggUt = skapaLaggforsok(val);
  return ettITaget(async (sett: Sett, valda: readonly string[], ta: TaBild | null): Promise<Laggutfall> => {
    if (ta) await skickaBilden(sett.scen, ta, val);
    return laggUt(sett, valda);
  });
}
