// Filerna som jobben om dockor, rörelser och bilder läser och skriver i det privata lagret, och vilka fel som betyder att jobbet
// inte går vidare. Inget härifrån bär ett namn, ett filnamn eller en sökväg.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { type Databaspool, STUDIOGRANSER, transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, type FilFelKod, filsokvag, lasFil, registreraFil, type Slag } from '@scout/grund-filer';
import type { Hamtat } from '@scout/grund-jobb';
import { PersonFel, type Personfelkod } from '@scout/innehall-personer/fel';
import { dealerbevis, kravPerson } from '@scout/innehall-personer/lagring';
import { personfilerOppna } from '../miljo.ts';
import { type Jobbkod, Jobbstopp } from '../typer.ts';

export type Val = Parameters<Jobbkod>[0];
type Privat = Fil & { readonly store: 'blob' };

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Felen som säger något om filen. Resten säger att lagret inte svarar, och då får jobbet ett försök till. */
const FILENS: ReadonlySet<FilFelKod> = new Set<FilFelKod>(['felformad', 'saknas', 'inaktuell', 'for_stor', 'fel_typ', 'ogiltigt']);
const UTAN_JA: ReadonlySet<Personfelkod> = new Set<Personfelkod>(['samtycke_saknas', 'person_raderas', 'raderad']);

/** Filen är borta eller trasig. Falskt när lagret inte svarar. */
export const arFilensFel = (fel: unknown): boolean => fel instanceof FilFel && FILENS.has(fel.kod);

/** Gör ett nej från personen eller registret till ett Jobbstopp. Andra fel går ut som de är. */
export async function medStopp<T>(arbete: () => Promise<T>): Promise<T> {
  try {
    return await arbete();
  } catch (fel) {
    if (fel instanceof PersonFel) throw new Jobbstopp(UTAN_JA.has(fel.kod) ? 'samtycke' : 'underlag');
    if (arFilensFel(fel)) throw new Jobbstopp('underlag');
    throw fel;
  }
}

export const skriv = <T>(db: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(db, arbete, { granser: STUDIOGRANSER });

/** Ett id ur jobbets payload. Står det inte där läses det ur målet, till exempel dealer/<id>/fil/<id>. */
export function idUr({ payload, mal }: Pick<Hamtat, 'payload' | 'mal'>, ord: 'dealer' | 'fil'): string {
  const delar = mal?.split('/') ?? [];
  const id = payload[ord] ?? (delar.includes(ord) ? delar[delar.indexOf(ord) + 1] : undefined);
  if (typeof id !== 'string' || !UUID.test(id)) throw new Jobbstopp('okant');
  return id;
}

/** Studion prövar grinden när jobbet köas. Stängs den medan jobbet väntar läses ingen fil av en person, och ingen ny sparas. */
function kravGrinden(personId: string | null): void {
  if (personId !== null && !personfilerOppna()) throw new Jobbstopp('samtycke');
}

/**
 * Dealerns person ska vara jobbets, och ha sagt ja. Utan person på jobbet får dealern inte ha någon. Låsen hålls delade till
 * transaktionens slut, så dealern får ingen person emellan.
 */
export async function kravDealerperson(tx: Tx, { dealerId, personId }: { dealerId: string; personId: string | null }): Promise<void> {
  const bevis = await dealerbevis(tx, { dealerId, andamal: 'bygga', nu: new Date() });
  if ((bevis === null) !== (personId === null)) throw new Jobbstopp('underlag');
}

/** Jobbets fil ur registret. Den ska ligga i det privata lagret, ha sitt slag och bära precis jobbets person. */
export async function lasPost({ hamtat, db }: Val, id: string, slag: Slag): Promise<Privat> {
  const fil = await lasFil(db, id);
  if (fil.store !== 'blob' || fil.slag !== slag || fil.personId !== hamtat.personId) throw new Jobbstopp('underlag');
  kravGrinden(hamtat.personId);
  return { ...fil, store: 'blob' };
}

/** Hela filen, prövad mot sitt avtryck. */
export const lasInnehall = ({ privat, avbryt }: Val, post: Privat): Promise<Buffer> =>
  privat.medProvadFil(post, (fil) => fil.readFile({ signal: avbryt }), avbryt);

/** Filen till jobbets mapp, prövad mot sitt avtryck och utan att den någonsin är hel i minnet. Svaret är sökvägen. */
export async function hamtaTill({ privat, mapp, avbryt }: Val, post: Privat, namn: string): Promise<string> {
  const plats = await mapp.plats(namn);
  await privat.medProvadFil(post, (fil) => pipeline(fil.createReadStream({ start: 0, autoClose: false }), createWriteStream(plats), { signal: avbryt }), avbryt);
  return plats;
}

/** Samma innehåll åt samma dealer eller person får samma id, så ett omförsök skriver ingen fil till. */
function idAv(delar: readonly (string | null)[]): string {
  const h = createHash('sha256').update(JSON.stringify(delar)).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Skriver raden som säger vad en ny fil hör till. Prövas och sparas ihop med filens egen rad. */
export type Knyt = (tx: Tx, filId: string) => Promise<void>;

/**
 * Lägger en ny fil i det privata lagret, med personens märke, och ger dess id. Raden skrivs före filen, i en egen transaktion som
 * prövar personens ja: bryts jobbet mitt i hittar raderingen av personen filen ändå. `av` är personen för slaget personer och annars
 * dealern. Har dealern fått sin person sedan jobbet köades sparas inget: filen hade saknat märket.
 *
 * En fil utan person har inget märke. `knyt` skriver därför raden som säger vems den är i samma transaktion, så att raderingen av
 * dealern hittar den också när jobbet bryts före versionen.
 */
export async function sparaFil(
  { hamtat: { personId }, db, privat, avbryt }: Val,
  ny: { innehall: Uint8Array; slag: 'dockor' | 'personer' | 'rorelser'; contentType: string; av: string },
  knyt?: Knyt,
): Promise<string> {
  const { innehall, slag, contentType, av } = ny;
  kravGrinden(personId);
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const id = idAv([slag, av, personId, sha256]);
  const fil: Privat = { id, slag, store: 'blob', path: filsokvag(slag, id, sha256, contentType), sha256, bytes: innehall.byteLength, contentType, personId };
  await skriv(db, async (tx) => {
    if (slag !== 'personer') await kravDealerperson(tx, { dealerId: av, personId });
    else if (personId !== null) await kravPerson(tx, { personId, andamal: 'bygga', nu: new Date() });
    await registreraFil(tx, fil);
    await knyt?.(tx, id);
  });
  // Ett tidigare försök kan ha hunnit spara den. En sökväg skrivs aldrig över.
  const lage = await privat.provaMetadata(fil, avbryt);
  if (lage === 404) await privat.spara(fil, innehall, avbryt);
  else if (lage === 200) await privat.provaInnehall(fil, avbryt);
  else throw new Jobbstopp('lagring', { omtag: true });
  return id;
}
