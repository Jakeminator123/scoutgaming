// Klippen: dealerns egna tal- och reaktionsklipp i diskens mapp klipp/, en undermapp per dealer.
// Urvalet är inte byggt än: ett klipp per stämning, klipp/<dealer>/<stämning>.mp4.
import { fardigFil, type Disk } from '../disk.ts';
import type { Stamning } from '../kontrakt.ts';

/** Vägen till dealerns klipp för stämningen, eller null när klippet saknas eller ingen stämning är önskad. */
export async function valjKlipp(disk: Disk | null, dealer: string, stamning: Stamning | undefined): Promise<string | null> {
  return stamning ? fardigFil(disk, 'klipp', dealer, `${stamning}.mp4`) : null;
}
