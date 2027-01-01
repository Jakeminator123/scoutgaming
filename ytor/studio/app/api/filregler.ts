// Det som rutterna för filer prövar likadant: lagret, grinden, personens ja och vilken fil som får lämnas ut.
import type { Las, Tx } from '@scout/grund-databas';
import { type Fil, FilFel, type Filpost, lasFil, type Slag } from '@scout/grund-filer';
import { KontoFel } from '@scout/grund-konton';
import { PersonFel } from '@scout/innehall-personer/fel';
import { kravPerson, lasFilensPersonlage, raderingsfoljd, taPersonlas } from '@scout/innehall-personer/lagring';
import { type Klarsvar, TILLATNA } from '../../filrutter.ts';
import { personfilerOppna } from '../../grind.ts';
import { lagret, type Studiolager } from '../../lager.ts';

/** Lika för varje fil, så att svaret aldrig säger om just den finns. */
export function kravLager(): Studiolager {
  const lager = lagret();
  if (lager === null) throw new FilFel('lagring');
  return lager;
}

/** Med stängd grind nekas varje fil med en person, också beviset för samtycket. En fil utan person berörs inte. */
export function kravGrind(personId: string | null): void {
  if (personId !== null && !personfilerOppna()) throw new KontoFel('nekad');
}

/** Grinden, och sedan personens ja, låst till transaktionens slut. */
export async function kravPersonfil(tx: Tx, personId: string | null, nu: Date): Promise<void> {
  kravGrind(personId);
  if (personId !== null) await kravPerson(tx, { personId, andamal: 'bygga', nu });
}

/** Som kravPersonfil, för beviset: den enda filen som tas emot före personens ja. Personen ska finnas och vara aktiv. */
export async function kravBevisperson(tx: Tx, personId: string | null): Promise<void> {
  if (personId === null) throw new FilFel('felformad');
  kravGrind(personId);
  await taPersonlas(tx, personId, 'delat');
  const { lage } = await raderingsfoljd(tx, personId);
  if (lage !== 'active') throw new PersonFel(lage === 'erasing' ? 'person_raderas' : 'raderad');
}

/** Det enda som en uppladdning får veta om sin fil. */
export const klarsvar = ({ id, sha256, bytes, contentType: typ }: Fil): Klarsvar => ({ fil: { id, sha256, bytes, typ } });

const SLAPPS_UT: readonly Slag[] = ['dockor', 'personer', 'filmklipp', 'rorelser'];
/** Av slaget rorelser: en uppladdad, och en bakad, som rörelseprovet spelar. Den bakade gör dealerworkern, så den går inte att ladda upp. */
const RORELSETYPER: readonly string[] = [...TILLATNA.rorelser.typer, 'application/gzip'];

/**
 * Filen, när den får lämnas ut. Allt annat ger samma saknas: ett okänt id, fel form, ett annat slag, en rörelse som varken är uppladdad
 * eller bakad, en fil utanför det privata lagret, en som är begärd bort och en vars person inte är aktiv.
 */
export async function lasUtlamnad(db: Las, id: string): Promise<Filpost> {
  const fil = await lasFil(db, id).catch((fel: unknown) => {
    throw fel instanceof FilFel ? new FilFel('saknas') : fel;
  });
  const { store } = fil;
  if (store !== 'blob' || !SLAPPS_UT.includes(fil.slag)) throw new FilFel('saknas');
  // Rörelsepaketets spår (JSON) och filmer har samma slag, och deras id:n går att räkna ut. De når aldrig en webbläsare.
  if (fil.slag === 'rorelser' && !RORELSETYPER.includes(fil.contentType)) throw new FilFel('saknas');
  await kravFilensPerson(db, fil.id);
  return { ...fil, store };
}

/**
 * En person som raderas syns inte mer. Läget läses med filens id, för en fil i personens underlag får sakna hennes märke. En fil
 * som inte är någons går igenom.
 */
export async function kravFilensPerson(db: Las, filId: string): Promise<void> {
  const lage = await lasFilensPersonlage(db, filId);
  if (lage !== null && lage !== 'active') throw new FilFel('saknas');
}
