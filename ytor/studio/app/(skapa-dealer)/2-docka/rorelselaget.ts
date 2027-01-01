// Vad kortet Rörelserna visar, och frågan bakom Gör klara rörelserna, Gör om och Försök igen. Utan React. Alla tal kommer från servern.
import type { Framsteg } from '@scout/grund-jobb/typer';
import type { Baksteg } from '@scout/innehall-dockor/bakjobb';
import type { Jobbuppgift, Matare } from '../../../delar/jobblage.ts';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Gorklarsvar } from '../../../dockrutter.ts';
import { rorelserna as ord } from '../../../texter/rorelserna.ts';

/** Så som sidan läste det. alla är 0 när listan över rörelserna inte är inlagd. jobb är det senaste för dockans version. */
export type Rorelselaget = { dealer: string; klara: number; alla: number; kanGoras: boolean; jobb: Jobbuppgift | null };
/**
 * klart: inget saknas, och inget gick fel när de gjordes om. jobb är null när rad säger hur det gick. knapp är null medan jobbet
 * visas, och omRad hör till Gör om. underlag är orden när jobbet inte kunde göra någon av dem som det skulle.
 */
export type Kortet = { rad: string; klart: boolean; jobb: Jobbuppgift | null; knapp: 'gor' | 'om' | null; omRad: string; underlag: string };

export function kortet({ klara, alla, kanGoras, jobb }: Rorelselaget): Kortet {
  // Ett jobb som gick bra kan ändå sakna rörelser. Bara de sparade raderna säger att alla är klara.
  const saknas = Math.max(alla - klara, 0);
  const omRad = saknas === 0 ? ord.omAllaKlara : ord.omRad;
  const underlag = klara === 0 ? ord.underlag.ingen : saknas > 0 ? ord.underlag.saknade : ord.underlag.om;
  if (alla === 0) return { rad: ord.ingenLista, klart: false, jobb: null, knapp: null, omRad, underlag };

  const gickBra = jobb?.lage === 'succeeded';
  // En rörelse som inte gick att göra om har sin gamla rad kvar, så den räknas som klar. Bara jobbet vet om den.
  const gamla = gickBra ? Math.max((jobb.framsteg?.tal.gickInte ?? 0) - saknas, 0) : 0;
  const misslyckat = jobb?.lage === 'failed';
  // Avbröts Gör om när inget saknas är läget detsamma som före trycket, och då finns inget att försöka igen med.
  const visat = gickBra || (jobb?.lage === 'cancelled' && saknas === 0) ? null : jobb;
  const rad = saknas > 0 ? (gickBra ? ord.medSaknade(klara, alla) : ord.nagra(klara, alla)) : ord.allaKlara(alla);
  return {
    rad: gamla > 0 ? `${rad} ${ord.gamla(gamla)}` : misslyckat && saknas === 0 ? `${rad} ${ord.inteOm(alla)}` : rad,
    klart: saknas === 0 && gamla === 0 && !misslyckat,
    jobb: visat,
    knapp: visat !== null || !kanGoras ? null : saknas === 0 || gickBra ? 'om' : 'gor',
    omRad,
    underlag,
  };
}

const STEGEN: readonly string[] = ['bakar', 'klar'] satisfies readonly Baksteg[];

/** Jobbets framsteg som en mätare. null: framsteget är ett annat än sidan känner. */
export function mataren({ steg, tal: { klara, alla } }: Framsteg): Matare | null {
  return STEGEN.includes(steg) && klara !== undefined && alla !== undefined && alla > 0 ? { klara, alla, rad: ord.avAlla(klara, alla) } : null;
}

// Frågan -----------------------------------------------------------------------------------------------------------------

/**
 * samtycke: personens ja saknas eller gäller inte. pagar_redan: ett annat urval görs för samma docka. avbryts: det förra har inte
 * slutat än. inaktuell: dockan går inte att göra klar längre. oklart: svaret kom inte fram.
 */
export type Rorelsefel = 'utloggad' | 'nekad' | 'samtycke' | 'pagar_redan' | 'avbryts' | 'inaktuell' | 'oklart' | 'gick_inte';
export type Rorelseutfall = { lage: 'klar' } | { lage: 'fel'; fel: Rorelsefel };

const TID = 20_000;

const FEL_FOR_KOD: Readonly<Record<string, Rorelsefel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  samtycke_saknas: 'samtycke',
  person_raderas: 'samtycke',
  raderad: 'samtycke',
  pagar_redan: 'pagar_redan',
  avbryts: 'avbryts',
  inaktuell: 'inaktuell',
  saknas: 'inaktuell',
};

/** Ber servern göra rörelserna klara. Medan jobbet väntar eller går ger samma fråga samma jobb. */
export async function gorKlara(dealer: string, hamta: typeof fetch = fetch): Promise<Rorelseutfall> {
  const svar = await posta(`/api/dealrar/${encodeURIComponent(dealer)}/gor-klara`, {}, lasSvaret, { tid: TID, hamta });
  if (svar.ok) return { lage: 'klar' };
  if (svar.tappat) return { lage: 'fel', fel: 'oklart' };
  const kod = svar.kod ?? '';
  return { lage: 'fel', fel: Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : 'gick_inte' };
}

const lasSvaret = (ra: unknown): Gorklarsvar | null =>
  arObjekt(ra) && arObjekt(ra.jobb) && typeof ra.jobb.id === 'string' ? { jobb: { id: ra.jobb.id } } : null;
