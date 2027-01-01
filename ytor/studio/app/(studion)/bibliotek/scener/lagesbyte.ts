// Vad som händer bakom Lägg undan och Ta tillbaka, utan React. Samma fråga igen ger samma läge, så ett tappat svar är ofarligt.
import { arObjekt, posta } from '../../../../delar/posta.ts';
import type { Lagesfraga } from '../../../../scenrutter.ts';

export type Lagesfel = 'utloggad' | 'nekad' | 'borta' | 'oklart' | 'gick_inte';

const TID = 20_000;
const FEL_FOR_KOD: Readonly<Record<string, Lagesfel>> = { ej_inloggad: 'utloggad', nekad: 'nekad', saknas: 'borta' };

/** Null är ett ja: servern säger att scenen har just det läget. */
export async function bytLage(id: string, undanlagd: boolean, hamta: typeof fetch = fetch): Promise<Lagesfel | null> {
  const fraga: Lagesfraga = { undanlagd };
  const svar = await posta(
    `/api/scener/${encodeURIComponent(id)}/lage`,
    fraga,
    (ra) => (arObjekt(ra) && ra.undanlagd === undanlagd ? true : null),
    { tid: TID, hamta },
  );
  if (svar.ok) return null;
  if (svar.tappat) return 'oklart';
  const kod = svar.kod ?? '';
  return Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte';
}
