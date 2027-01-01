// Vad som händer bakom Spara i steg 4, utan React. Servern avgör allt. Regeln för krocken står i utkast.ts.
//
// Scenens namn går till servern och ingen annanstans: inte i ett fel, en adress eller en logg.
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Sparadscen } from '@scout/innehall-scener/format';
import { arObjekt, hamta as hamtaSvar, posta } from '../../../delar/posta.ts';
import type { NyScenfraga, Sparfraga } from '../../../scenrutter.ts';
import { VALEN } from '../../../valen.ts';
import { ettITaget } from '../../(skapa-dealer)/1-input/personforsok.ts';
import { jamka, samma, urSparad, type Utkast } from './utkast.ts';

/** Den sparning som utkastet bygger på. `bas` är null när det inte går att veta vad den innehöll. */
export type Grund = { readonly id: string; readonly revision: number; readonly bas: Utkast | null };

/** oklart: inget svar kom fram. andrades: en annan flik sparade en gång till medan vi lade ihop. saknas: scenen finns inte längre. */
export type Sparfel = 'namnet' | 'personens_namn' | 'saknas' | 'ogiltigt' | 'utloggad' | 'nekad' | 'oklart' | 'andrades' | 'gick_inte';
/** olast: scenen finns kanske, men gick inte att läsa. */
export type Lasfel = Extract<Sparfel, 'saknas' | 'utloggad' | 'nekad'> | 'olast';

/**
 * klar: `scen` är det sparade, och `jamkat` säger att en annan fliks ändring också kom med. krock: inget är sparat, och `grund` är
 * det som utkastet bygger på. pagar: ett annat tryck håller redan på, och det är det som får svaret.
 */
export type Sparutfall =
  | { lage: 'klar'; scen: Sparadscen; jamkat: boolean }
  | { lage: 'krock'; scen: Sparadscen; grund: Grund }
  | { lage: 'fel'; fel: Sparfel }
  | { lage: 'pagar' };

/** andrad: någon annan har sparat sedan `revision`, och `scen` är det sparade. */
type Svar = Extract<Sparutfall, { lage: 'klar' | 'fel' }> | { lage: 'andrad'; scen: Sparadscen };

const TID = 20_000;

const FEL_FOR_KOD: Readonly<Record<string, Exclude<Sparfel, 'namnet' | 'oklart' | 'andrades'>>> = {
  personens_namn: 'personens_namn',
  saknas: 'saknas',
  ogiltigt: 'ogiltigt',
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
};
const felet = (kod: string | null) => (kod !== null && Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte');

/** Scenen ur { scen }, men bara när det är den som frågan gällde. null för allt annat. */
function lasScenen(ra: unknown, id: string): Sparadscen | null {
  const scen = arObjekt(ra) ? ra.scen : null;
  if (!arObjekt(scen) || scen.id !== id || typeof scen.namn !== 'string' || !Number.isSafeInteger(scen.revision)) return null;
  const { utkast } = scen;
  if (utkast !== null && !(arObjekt(utkast) && VALEN.every((namn) => typeof utkast[namn] === 'string'))) return null;
  return scen as Sparadscen;
}

/** Scenen som adressen pekar på, så som den är sparad nu. */
export async function hamtaSparad(
  id: string, { hamta = fetch, avbrott }: { hamta?: typeof fetch; avbrott?: AbortSignal } = {},
): Promise<{ scen: Sparadscen } | { fel: Lasfel }> {
  const svar = await hamtaSvar(`/api/scener/${id}/sparad`, (ra) => lasScenen(ra, id), { tid: TID, hamta, avbrott });
  if (svar.ok) return { scen: svar.data };
  const fel = svar.tappat ? 'olast' : felet(svar.kod);
  return { fel: fel === 'saknas' || fel === 'utloggad' || fel === 'nekad' ? fel : 'olast' };
}

/**
 * Sparar utkastet. Utan `grund` är det en ny scen, som behåller sitt id tills servern har sagt ja: tappas svaret blir det ändå bara
 * en scen. Har en annan flik sparat under tiden läggs ändringarna ihop när det går, och sparas en gång till, högst en gång.
 */
export function skapaSparforsok({ hamta = fetch, nyttId = () => crypto.randomUUID() }: { hamta?: typeof fetch; nyttId?: () => string } = {}) {
  let nytt: string | null = null;
  /** Det som skickades utan att svaret kom fram, och utkastet då. Är det sparade ett av dem är det vår egen sparning. */
  let tappade: { skickat: Utkast; mitt: Utkast }[] = [];

  const skicka = async (id: string, revision: number | null, skickat: Utkast, mitt: Utkast): Promise<Svar> => {
    const { namn, val: utkast } = skickat;
    const krock: { scen: Sparadscen | null } = { scen: null };
    const las = (ra: unknown) => lasScenen(ra, id);
    const nej = (status: number, ra: unknown): void => {
      if (status === 409 && arObjekt(ra) && ra.kod === 'krock') krock.scen = las(ra);
    };
    const svar = revision === null
      ? await posta('/api/scener', { id, namn, utkast } satisfies NyScenfraga, las, { tid: TID, hamta, nej })
      : await posta(`/api/scener/${id}`, { namn, utkast, revision } satisfies Sparfraga, las, { tid: TID, hamta, nej, metod: 'PUT' });
    if (svar.ok) {
      nytt = null;
      tappade = [];
      return { lage: 'klar', scen: svar.data, jamkat: false };
    }
    if (krock.scen) return { lage: 'andrad', scen: krock.scen };
    if (!svar.tappat) return { lage: 'fel', fel: felet(svar.kod) };
    tappade.push({ skickat, mitt });
    return { lage: 'fel', fel: 'oklart' };
  };

  return ettITaget(async (grund: Grund | null, utkast: Utkast): Promise<Sparutfall> => {
    const namn = renatNamn(utkast.namn);
    if (namn === null) return { lage: 'fel', fel: 'namnet' };
    const mitt: Utkast = { namn, val: utkast.val };
    // En ny scen efter den här ska få ett eget id.
    if (grund) nytt = null;
    const id = grund?.id ?? (nytt ??= nyttId());
    const forst = await skicka(id, grund?.revision ?? null, mitt, mitt);
    if (forst.lage !== 'andrad') return forst;

    const sparat = urSparad(forst.scen, mitt.val);
    const bas = tappade.find(({ skickat }) => samma(skickat, sparat))?.mitt ?? grund?.bas ?? null;
    const { utkast: ihop, krockar } = jamka(bas, mitt, sparat);
    if (krockar.length > 0) return { lage: 'krock', scen: forst.scen, grund: { id, revision: forst.scen.revision, bas } };
    const sedan = await skicka(id, forst.scen.revision, ihop, mitt);
    if (sedan.lage === 'andrad') return { lage: 'fel', fel: 'andrades' };
    return sedan.lage === 'klar' ? { ...sedan, jamkat: !samma(ihop, mitt) } : sedan;
  });
}
