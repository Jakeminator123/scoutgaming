// Rösten: dealerns ord som ljud, och cachen för det i diskens mapp tal/. Här ska ElevenLabs göra ljudet.
// Inte kopplat än: bara cachen läses, så ett ljud som inte redan ligger där finns inte.
import { createHash } from 'node:crypto';
import { fardigFil, type Disk } from '../disk.ts';

/** Cachens namn på ljudet: samma dealer och samma ord ger samma fil, så ett ljud görs en gång. */
export const talnyckel = (dealer: string, text: string): string => createHash('sha256').update(`${dealer}\n${text}`).digest('hex');

/** Ljudets namn och vägen till det, eller null när ljudet saknas. */
export async function tala(disk: Disk | null, dealer: string, text: string): Promise<{ nyckel: string; vag: string } | null> {
  const nyckel = talnyckel(dealer, text);
  // Inte kopplat än: saknas filen ska ljudet göras hos ElevenLabs och sparas som tal/<nyckel>.mp3.
  const vag = await fardigFil(disk, 'tal', `${nyckel}.mp3`);
  return vag ? { nyckel, vag } : null;
}
