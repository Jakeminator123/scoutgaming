// Summan över filerna som avgör spelet. Den säger vilken kärna som kör, oavsett commit.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { felkod } from './logg.ts';
import type { Logga } from './typer.ts';

/**
 * Reglerna och kontraktet, bordets lås och journal, slumpen och pengarna, transaktionen som sparar dem, och spelversionen med
 * gränser och tider. Proven räknas inte. Ett paket som kärnan importerar ska stå här.
 */
export const KARNMAPPAR: readonly string[] = [
  'grund/databas', 'grund/planbok', 'grund/publicering', 'grund/slump', 'grund/spelbord', 'spel/blackjack/karna', 'spel/blackjack/kontrakt',
  'spel/blackjack/spelbord',
];
/** Byts när sättet att räkna ändras, så att två summor aldrig jämförs över en ändring. */
const VERSION = 'karnsumma-1';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const raknas = (vag: string): boolean => vag.endsWith('.ts') && !vag.endsWith('.test.ts') && !/(?:^|\/)(?:prov|node_modules)\//.test(vag);

/** Filerna som räknas, i en ordning som inte beror på datorn. Kastar när en mapp saknas eller är tom. */
export function karnfiler(rot: string): string[] {
  return KARNMAPPAR.flatMap((mapp) => {
    const filer = readdirSync(join(rot, mapp), { recursive: true, encoding: 'utf8' })
      .map((fil) => fil.replaceAll('\\', '/')).filter(raknas).map((fil) => `${mapp}/${fil}`);
    if (filer.length === 0) throw Object.assign(new Error(`Kärnans mapp är tom: ${mapp}.`), { kod: 'tom_mapp' });
    return filer;
  }).sort();
}

/**
 * null: filerna gick inte att läsa. Det stoppar inte starten, men skrivs alltid i loggen, med felets kod och utan sökväg.
 * rot är repots rot, och anges bara av prov.
 */
export function raknaKarnsumma(logga: Logga, rot: string = join(import.meta.dirname, '..', '..')): string | null {
  try {
    // Radslutet beror på hur filen checkades ut, inte på vad den gör.
    const rader = karnfiler(rot).map((fil) => `${fil}\t${sha256(readFileSync(join(rot, fil), 'utf8').replaceAll('\r\n', '\n'))}\n`);
    return sha256(`${VERSION}\n${rader.join('')}`);
  } catch (fel) {
    logga({ slag: 'karnsumma_saknas', kod: felkod(fel) });
    return null;
  }
}
