// Raderna som kommandot skriver ut, och felet som stoppar det.
import { SakertFel } from '@scout/grund-databas';

/** Ett stopp med en mening som går att visa. Bär aldrig en adress eller ett lösenord. */
export class Stopp extends Error {
  override readonly name = 'Stopp';
}

/** Sparar en sak och ger raden om den. Annat innehåll på samma id är ett stopp, aldrig en tyst ändring. */
export async function sparaMedRad(vad: string, spara: () => Promise<'ny' | 'fanns'>, inlagd = 'inlagd'): Promise<string> {
  try {
    return `${vad}: ${(await spara()) === 'ny' ? inlagd : 'fanns redan'}`;
  } catch (fel) {
    if (fel instanceof SakertFel && fel.kod === 'inaktuell') throw new Stopp(`${vad}: finns redan med annat innehåll. Det ändrades inte.`);
    throw fel;
  }
}
