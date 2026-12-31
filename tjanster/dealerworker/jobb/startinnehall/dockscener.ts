// De tre låsta scenerna med en docka. Rummen, dockan och schemat läggs in av andra: saknas något väntar scenen, och inget låses.
import { SakertFel, type Tx } from '@scout/grund-databas';
import { lasBakgrundsfiler } from '@scout/innehall-bakgrunder/lagring';
import { dockanKlar } from '@scout/innehall-dockor/lagring';
import { schematFinns } from '@scout/innehall-rorelsescheman/lagring';
import { frysDocka, skapaScen } from '@scout/innehall-scener/lagring';
import { SKO, SLASK } from './bord.ts';
import { DEALERN } from './dealern.ts';
import { fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

/** Fasta nummer, aldrig det senaste. Annars är en scen som redan är låst inte längre samma scen efter ett byte. */
export const DOCKAN = { id: DEALERN.id, version: 1, bakning: 1 } as const;
export const SCHEMAT = { id: fastId('schema', 'standard-1'), version: 1 } as const;

type Dockscen = { readonly sceneId: string; readonly namn: string; readonly bakgrund: string; readonly bord: string };
/** Rummet och bordet är id:n ur listorna i innehall/bakgrunder och innehall/bord. */
const scen = (namn: string, rum: string, bord: string): Dockscen => ({
  sceneId: fastId('scen', rum), namn, bakgrund: fastId('bakgrund', rum), bord: fastId('bord', bord),
});
export const DOCKSCENER: readonly Dockscen[] = [
  scen('Takvåningen', 'takvaning', 'casinogron'),
  scen('Brasrummet', 'brasrum', 'vinrod'),
  scen('Akvariet', 'akvarium', 'nattbla'),
];

/**
 * Alla tre i anroparens transaktion. En scen som väntar rullas tillbaka till sin sparpunkt och lämnar inget efter sig, och
 * resten av transaktionen lever vidare. Därför öppnas ingen egen transaktion här: ett fel i en nästlad fäller också den yttre.
 */
export async function laggInDockscener(tx: Tx, skapadAv: string): Promise<string[]> {
  const rader: string[] = [];
  for (const en of DOCKSCENER) {
    const vad = `Scenen ${en.namn}`;
    const hinder = await hindret(tx, en);
    if (hinder !== null) {
      rader.push(`${vad}: väntar, ${hinder}`);
      continue;
    }
    await tx.query('SAVEPOINT dockscen');
    try {
      rader.push(await sparaMedRad(vad, () => las(tx, en, skapadAv)));
    } catch (fel) {
      const skal = skalet(fel);
      if (skal === null) throw fel;
      await tx.query('ROLLBACK TO SAVEPOINT dockscen');
      rader.push(`${vad}: väntar, ${skal}`);
    }
    await tx.query('RELEASE SAVEPOINT dockscen');
  }
  return rader;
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

async function las(tx: Tx, { sceneId, namn, bakgrund, bord }: Dockscen, skapadAv: string): Promise<'ny' | 'fanns'> {
  await skapaScen(tx, { id: sceneId, namn, skapadAv });
  return frysDocka(tx, {
    sceneId, version: 1, bord, bakgrund, sko: SKO.id, slask: SLASK.id, stol: null, stillbild: null, skapadAv, dealer: DOCKAN, schema: SCHEMAT,
  });
}

/** Skälen som syns först när scenen är skriven. Null för ett fel som ska stoppa kommandot, också varje rått fel från databasen. */
function skalet(fel: unknown): string | null {
  if (!(fel instanceof SakertFel)) return null;
  return fel.kod === 'saknas' ? 'en fil är borta' : fel.kod === 'ogiltigt' ? 'dockan kan inte spela allt i rörelseschemat' : null;
}
