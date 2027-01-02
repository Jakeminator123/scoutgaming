// Kropparna till rutterna för tagningar: exakt fälten i tagningsrutter.ts. Ett nej säger aldrig vad som stod i dem.
import { KontoFel } from '@scout/grund-konton';
import { arPost } from '@scout/innehall-bord/kontroll';
import { avtryckFor } from '@scout/innehall-filmklipp/foljdval';
import { LANGSTA_FOLJD, lasTagningsjobb, type Tagningsjobb } from '@scout/innehall-filmklipp/tagningsjobb';
import type { Klippfraga, Raderingsfraga, Snittfraga } from '../../../tagningsrutter.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const harFalten = (ra: unknown, falt: string): ra is Readonly<Record<string, unknown>> => arPost(ra) && Object.keys(ra).sort().join() === falt;
const arTal = (v: unknown, minst: number): v is number => Number.isSafeInteger(v) && (v as number) >= minst;
/** Ett snitt har högst 150 led, och ett streck mer än så. */
const FLEST_STRECK = 151;

/** Jobbets uppgift, med följdens id:n bytta mot filmernas avtryck. Ett id som inte finns nekas, som varje annat fel. */
export function lasTagningsfraga(ra: unknown): Tagningsjobb | null {
  if (!arPost(ra) || !Array.isArray(ra.foljd)) return null;
  const foljd = avtryckFor(ra.foljd);
  return foljd && lasTagningsjobb({ ...ra, foljd });
}

/** Strecken, eller följden med sina id:n bytta mot filmernas avtryck. Om strecken ryms i filmen avgörs mot det sparade snittet. */
export function lasSnittfraga(ra: unknown): Snittfraga | null {
  if (harFalten(ra, 'dealer,sedd,strecken')) {
    const { dealer, sedd, strecken } = ra;
    if (!arId(dealer) || !arTal(sedd, 1) || !Array.isArray(strecken) || strecken.length < 2 || strecken.length > FLEST_STRECK) return null;
    return strecken.every((ruta) => arTal(ruta, 0)) ? { dealer, sedd, strecken: strecken as number[] } : null;
  }
  if (!harFalten(ra, 'dealer,foljd,sedd')) return null;
  const { dealer, sedd, foljd } = ra;
  if (!arId(dealer) || sedd !== 0 || !Array.isArray(foljd) || foljd.length === 0 || foljd.length > LANGSTA_FOLJD) return null;
  const avtryck = avtryckFor(foljd);
  return avtryck && { dealer, sedd, foljd: avtryck };
}

/** Bara dealern och versionen på skärmen. Vad klippen blir står i tagningen och snittet. */
export const lasKlippfraga = (ra: unknown): Klippfraga | null =>
  (harFalten(ra, 'dealer,sedd') && arId(ra.dealer) && arTal(ra.sedd, 1) ? { dealer: ra.dealer, sedd: ra.sedd } : null);

export const lasRadering = (ra: unknown): Raderingsfraga | null => (harFalten(ra, 'dealer') && arId(ra.dealer) ? { dealer: ra.dealer } : null);

/** Tagningens id ur vägen. Fel form får samma svar som en okänd tagning. */
export function kravTagningsId({ id }: Readonly<Record<string, string>>): string {
  if (!arId(id)) throw new KontoFel('saknas');
  return id;
}
