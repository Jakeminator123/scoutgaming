// De tre låsta scenerna med en docka. Rummen, dockan och schemat läggs in av andra: saknas något väntar scenen, och inget låses.
import { type Databaspool, SakertFel, saktDatabasfel, transaktion, type Tx } from '@scout/grund-databas';
import { lasBakgrundsfiler } from '@scout/innehall-bakgrunder/lagring';
import { dockanKlar } from '@scout/innehall-dockor/lagring';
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

/** En transaktion per scen, så att en scen som faller inte lämnar något efter sig. I en öppen transaktion hör allt till den. */
export async function laggInDockscener(pool: Databaspool, skapadAv: string): Promise<string[]> {
  const rader: string[] = [];
  for (const en of DOCKSCENER) {
    const vad = `Scenen ${en.namn}`;
    const vantar = (skal: string): string => `${vad}: väntar, ${skal}`;
    try {
      rader.push(await transaktion(pool, async (tx) => {
        const hinder = await hindret(tx, en);
        return hinder === null ? sparaMedRad(vad, () => las(tx, en, skapadAv)) : vantar(hinder);
      }));
    } catch (fel) {
      const skal = skalet(fel);
      if (skal === null) throw fel;
      rader.push(vantar(skal));
    }
  }
  return rader;
}

/** Det som saknas, prövat innan något skrivs. Ett kast hade fällt också den transaktion som är öppen runt omkring. */
async function hindret(tx: Tx, { bakgrund }: Dockscen): Promise<string | null> {
  const rummet = await lasBakgrundsfiler(tx, bakgrund);
  if (!rummet) return 'rummet är inte inlagt';
  if (rummet.bild === null || rummet.bild === 'borttagen' || rummet.telefonbild === 'borttagen') return 'rummets bild är borttagen';
  const { id: dealerId, version, bakning } = DOCKAN;
  return (await dockanKlar(tx, { dealerId, version, bakning })) ? null : 'dockan är inte klar';
}

async function las(tx: Tx, { sceneId, namn, bakgrund, bord }: Dockscen, skapadAv: string): Promise<'ny' | 'fanns'> {
  await skapaScen(tx, { id: sceneId, namn, skapadAv });
  return frysDocka(tx, {
    sceneId, version: 1, bord, bakgrund, sko: SKO.id, slask: SLASK.id, stol: null, stillbild: null, skapadAv, dealer: DOCKAN, schema: SCHEMAT,
  });
}

/** Null för ett fel som ska stoppa kommandot. Schemat har ingen dörr som säger om det finns, så där svarar databasens spärr. */
function skalet(fel: unknown): string | null {
  if (fel instanceof SakertFel) return fel.kod === 'saknas' ? 'en fil är borta' : fel.kod === 'ogiltigt' ? 'dockan kan inte spela allt i rörelseschemat' : null;
  return saktDatabasfel(fel).regel === 'scene_versions_schedule' ? 'rörelseschemat är inte inlagt' : null;
}
