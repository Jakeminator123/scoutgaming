// De tre låsta scenerna med en docka. Rummen, dockan och schemat läggs in av andra: saknas något väntar scenen, och inget låses.
import { SakertFel, type Tx } from '@scout/grund-databas';
import { lasBakgrundsfiler } from '@scout/innehall-bakgrunder/lagring';
import { dockanKlar } from '@scout/innehall-dockor/lagring';
import { schematFinns } from '@scout/innehall-rorelsescheman/lagring';
import { frysDocka, skapaScen } from '@scout/innehall-scener/lagring';
import { bordMedFil, SKO, SLASK } from './bord.ts';
import { DEALERN } from './dealern.ts';
import { bakgrundsId, fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

/** Fasta nummer, aldrig det senaste. Annars är en scen som redan är låst inte längre samma scen efter ett byte. */
export const DOCKAN = { id: DEALERN.id, version: 1, bakning: 1 } as const;
export const SCHEMAT = { id: fastId('schema', 'standard-1'), version: 1 } as const;

/** `filt` är bordets id i listan i innehall/bord, och `bord` dess id i databasen. */
type Dockscen = { readonly sceneId: string; readonly namn: string; readonly bakgrund: string; readonly filt: string; readonly bord: string };
/** Rummet och bordet är id:n ur listorna i innehall/bakgrunder och innehall/bord. */
const scen = (namn: string, rum: string, bord: string): Dockscen => ({
  sceneId: fastId('scen', rum), namn, bakgrund: bakgrundsId(rum), filt: bord, bord: fastId('bord', bord),
});
export const DOCKSCENER: readonly Dockscen[] = [
  scen('Takvåningen', 'takvaning', 'casinogron'),
  scen('Brasrummet', 'brasrum', 'vinrod'),
  scen('Akvariet', 'akvarium', 'nattbla'),
];

/** Scenens första version har bordet utan fil, och nästa samma bord med 3D-filen. Ett nytt spel får den senaste. */
const [UTAN_FIL, MED_FIL] = [1, 2];

/**
 * Alla tre i anroparens transaktion. `bordsfil` är filens id, och med den får var och en också sin nästa version.
 *
 * En scen som väntar rullas tillbaka till sin sparpunkt och lämnar inget efter sig, och resten av transaktionen lever vidare.
 * Därför öppnas ingen egen transaktion här: ett fel i en nästlad fäller också den yttre.
 */
export async function laggInDockscener(tx: Tx, skapadAv: string, bordsfil: string | null = null): Promise<string[]> {
  const rader: string[] = [];
  for (const en of DOCKSCENER) {
    const vad = `Scenen ${en.namn}`;
    const hinder = await hindret(tx, en);
    if (hinder !== null) {
      rader.push(`${vad}: väntar, ${hinder}`);
      continue;
    }
    rader.push(await medSparpunkt(tx, vad, () => sparaMedRad(vad, () => las(tx, en, UTAN_FIL, skapadAv))));
    if (bordsfil === null) continue;
    const medFil = { ...en, bord: bordMedFil(en.filt, bordsfil) };
    const vadMedFil = `${vad} med bordets 3D-fil`;
    rader.push(await medSparpunkt(tx, vadMedFil, () => lasMedFil(tx, vadMedFil, medFil, skapadAv)));
  }
  return rader;
}

async function medSparpunkt(tx: Tx, vad: string, spara: () => Promise<string>): Promise<string> {
  await tx.query('SAVEPOINT dockscen');
  let rad: string;
  try {
    rad = await spara();
  } catch (fel) {
    const skal = skalet(fel);
    if (skal === null) throw fel;
    await tx.query('ROLLBACK TO SAVEPOINT dockscen');
    rad = `${vad}: väntar, ${skal}`;
  }
  await tx.query('RELEASE SAVEPOINT dockscen');
  return rad;
}

/** Studion kan ha lagt ut en egen version på samma nummer, eller så har den en annan fil. Den står kvar, och resten läggs in. */
async function lasMedFil(tx: Tx, vad: string, scenen: Dockscen, skapadAv: string): Promise<string> {
  try {
    return `${vad}: ${(await las(tx, scenen, MED_FIL, skapadAv)) === 'ny' ? 'inlagd' : 'fanns redan'}`;
  } catch (fel) {
    if (fel instanceof SakertFel && fel.kod === 'inaktuell') return `${vad}: inte inlagd, scenen har redan en annan version ${MED_FIL}`;
    throw fel;
  }
}

/** Det som saknas, prövat innan något skrivs. Ett fel från databasen går inte att fånga utan att hela transaktionen faller. */
async function hindret(tx: Tx, { bakgrund }: Dockscen): Promise<string | null> {
  const rummet = await lasBakgrundsfiler(tx, bakgrund);
  if (!rummet) return 'rummet är inte inlagt';
  if (rummet.bild === null || rummet.bild === 'borttagen' || rummet.telefonbild === 'borttagen') return 'rummets bild är borttagen';
  const { id: dealerId, version, bakning } = DOCKAN;
  if (!(await dockanKlar(tx, { dealerId, version, bakning }))) return 'dockan är inte klar';
  return (await schematFinns(tx, SCHEMAT)) ? null : 'rörelseschemat är inte inlagt';
}

async function las(tx: Tx, { sceneId, namn, bakgrund, bord }: Dockscen, version: number, skapadAv: string): Promise<'ny' | 'fanns'> {
  await skapaScen(tx, { id: sceneId, namn, skapadAv });
  return frysDocka(tx, {
    sceneId, version, bord, bakgrund, sko: SKO.id, slask: SLASK.id, stol: null, stillbild: null, skapadAv, dealer: DOCKAN, schema: SCHEMAT,
  });
}

/** Skälen som syns först när scenen är skriven. Null för ett fel som ska stoppa kommandot, också varje rått fel från databasen. */
function skalet(fel: unknown): string | null {
  if (!(fel instanceof SakertFel)) return null;
  return fel.kod === 'saknas' ? 'en fil är borta' : fel.kod === 'ogiltigt' ? 'dockan kan inte spela allt i rörelseschemat' : null;
}
