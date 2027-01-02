// Vad som händer bakom Ladda upp en tagning, utan React: filmen prövas innan den laddas upp, och läses in när den är uppe.
// Servern avgör allt. Filens namn kan bära ett personnamn och lämnar aldrig webbläsaren härifrån.
import { Filmfel, lasFilmfil } from '@scout/innehall-filmklipp/filmfil';
import { provaTagningsfilm } from '@scout/innehall-filmklipp/tagningsjobb';
import { arObjekt, posta } from '../../../../delar/posta.ts';
import { studioadress } from '../../../../steg.ts';
import type { Tagningsfraga, Tagningssvar } from '../../../../tagningsrutter.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';

/** En mening när filmen inte duger, annars null. Kastar aldrig. Jobbet prövar om filmen, och är det som gäller. */
export async function provaFilmen(fil: Blob): Promise<string | null> {
  try {
    return provaTagningsfilm(await lasFilmfil(fil.size, async (fran, langd) => new Uint8Array(await fil.slice(fran, fran + langd).arrayBuffer())));
  } catch (fel) {
    return fel instanceof Filmfel ? fel.message : ord.gickInteAttLasa;
  }
}

/** borta: dealern eller filmen går inte att använda längre. pagar: den läses redan, med andra svar. oklart: ingen vet om servern tog emot frågan. */
export type Inlasningsfel = 'utloggad' | 'nekad' | 'samtycke' | 'borta' | 'pagar' | 'oklart' | 'gick_inte';
/** Precis ett av id:na är satt. */
export type Inlasningsutfall = { lage: 'klar'; jobb: string | null; tagning: string | null } | { lage: 'fel'; fel: Inlasningsfel };

const TID = 20_000;
/** Samma fråga ger samma svar, så ett tappat svar frågas om en gång av sig självt. */
const FORSOK = 2;

const FEL_FOR_KOD: Readonly<Record<string, Inlasningsfel>> = {
  ej_inloggad: 'utloggad', nekad: 'nekad', samtycke_saknas: 'samtycke', person_raderas: 'samtycke', raderad: 'samtycke', saknas: 'borta',
  pagar_redan: 'pagar',
};

/** Ber servern läsa en film som är uppladdad. Går att göra om hur många gånger som helst: det blir ändå en tagning. */
export async function begarInlasning(fraga: Tagningsfraga, hamta: typeof fetch = fetch): Promise<Inlasningsutfall> {
  for (let forsok = 1; ; forsok++) {
    const svar = await posta('/api/tagningar', fraga, lasSvaret, { tid: TID, hamta });
    if (svar.ok) return { lage: 'klar', jobb: 'jobb' in svar.data ? svar.data.jobb : null, tagning: 'tagning' in svar.data ? svar.data.tagning : null };
    if (svar.tappat && forsok < FORSOK) continue;
    if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
    const kod = svar.kod ?? '';
    return { lage: 'fel', fel: Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' };
  }
}

/** Ber ett jobb sluta. Jobbrad frågar själv hur det gick, så svaret behövs inte. */
export async function avbrytJobbet(id: string, hamta: typeof fetch = fetch): Promise<void> {
  await posta(`/api/jobb/${encodeURIComponent(id)}/avbryt`, {}, (ra) => (arObjekt(ra) ? ra : null), { tid: TID, hamta });
}

function lasSvaret(ra: unknown): Tagningssvar | null {
  if (!arObjekt(ra)) return null;
  if (typeof ra.jobb === 'string') return { jobb: ra.jobb };
  return typeof ra.tagning === 'string' ? { tagning: ra.tagning } : null;
}

/** Filmen och bilderna lämnas ut av studions egen rutt, bara till den som är inloggad. */
export const filadress = (id: string): string => studioadress(`/api/fil/${encodeURIComponent(id)}`);

/** Bara id:n står i adressen, aldrig ett namn. */
export const tagningsadress = (sok: { dealer?: string; jobb?: string; tagning?: string } = {}): `/${string}` => {
  const fragor = new URLSearchParams(sok);
  return `/3-rorelser/tagning${fragor.size > 0 ? `?${fragor}` : ''}`;
};
/** Dit sidan går när filmen är köad eller redan läst. */
export const lasningsadress = (dealer: string, { jobb, tagning }: Extract<Inlasningsutfall, { lage: 'klar' }>): `/${string}` =>
  tagningsadress({ dealer, ...(jobb !== null && { jobb }), ...(tagning !== null && { tagning }) });
/** Delen på tagningens sida där strecken flyttas, för en länk dit. */
export const STRECKEN = 'strecken';
/** Till en vanlig länk. Nexts egen navigering lägger själv till /studio. */
export const tagningslank = (sok?: Parameters<typeof tagningsadress>[0]): string => studioadress(tagningsadress(sok));
