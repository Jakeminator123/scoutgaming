// Små JSON-filer på disken: en skrivning är hel eller ingen, och en trasig fil läggs åt sidan. Här står också loggen.
// Allt är synkront: en skrivning är klar innan nästa anrop tas, så en glömska hamnar aldrig mitt i den.
// Bara en process skriver på disken.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setImmediate as slappFram } from 'node:timers/promises';

/** En halv skrivning, och en fil som inte gick att läsa. Båda ligger bredvid sin fil, så att taBort hittar dem. */
export const NY = '.ny';
export const TRASIG = '.trasig';

/** En rad i driftloggen: orsaker, tider, antal och id:n som inte säger något om en spelare. Aldrig namn, text, saldo, kort eller referens. */
export const logga = (rad: Readonly<Record<string, string | number>>): void => console.log(JSON.stringify(rad));

/** Diskens felkod. Felets mening loggas aldrig: den bär filens väg, och i den står spelarens referens. */
export const felkod = (fel: unknown): string => (fel as NodeJS.ErrnoException | undefined)?.code ?? 'okand';

/** Skriver filen hel: först bredvid, sedan byter den namn. Kastar när disken säger nej, och då står den gamla filen kvar. */
export function skrivFil(fil: string, varde: unknown): void {
  mkdirSync(dirname(fil), { recursive: true });
  writeFileSync(fil + NY, JSON.stringify(varde), { mode: 0o600 });
  renameSync(fil + NY, fil);
}

/** Filens värde, eller null när den saknas eller är trasig. `prova` ger null för en form som inte stämmer. */
export function lasFil<T>(fil: string, prova: (varde: unknown) => T | null): T | null {
  let text: string;
  try {
    text = readFileSync(fil, 'utf8');
  } catch (fel) {
    if (felkod(fel) !== 'ENOENT') logga({ handelse: 'fil_gick_inte_att_lasa', kod: felkod(fel) });
    return null;
  }
  try {
    const varde = prova(JSON.parse(text));
    if (varde !== null) return varde;
  } catch {
    // Inte JSON, eller en form som prova snubblade på: samma sak som en form som inte stämmer.
  }
  logga({ handelse: 'trasig_fil' });
  try {
    renameSync(fil, fil + TRASIG);
  } catch (fel) {
    logga({ handelse: 'trasig_fil_ligger_kvar', kod: felkod(fel) });
  }
  return null;
}

/** Tar bort filen, en halv skrivning av den och en trasig. Kastar när disken säger nej. */
export function taBort(fil: string): void {
  for (const slut of ['', NY, TRASIG]) rmSync(fil + slut, { force: true });
}

/** En fil i en genomgång. Går det inte loggas felet, och genomgången fortsätter med nästa. */
export function forsokStada(gor: () => void): void {
  try {
    gor();
  } catch (fel) {
    logga({ handelse: 'fil_gick_inte_att_stada', kod: felkod(fel) });
  }
}

/** Namnen i mappen, ett i taget, för en genomgång som låter anropen gå före. En mapp som saknas, är en fil eller inte går att läsa är tom. */
export async function* namnen(mapp: string): AsyncGenerator<string> {
  const alla = await readdir(mapp).catch((fel: unknown) => {
    if (!['ENOENT', 'ENOTDIR'].includes(felkod(fel))) logga({ handelse: 'mapp_gick_inte_att_lasa', kod: felkod(fel) });
    return [];
  });
  for (const namn of alla) {
    await slappFram();
    yield namn;
  }
}

export const arAntal = (varde: unknown): varde is number => Number.isSafeInteger(varde) && (varde as number) >= 0;
