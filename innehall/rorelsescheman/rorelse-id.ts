// Id:t som en av paketets rörelser har i databasen. Det står i databaser och i låsta scheman, så räkningen ändras aldrig.
import { createHash } from 'node:crypto';
import type { Schemarad } from './format.ts';
import { vagen } from './kontroll.ts';

/**
 * Räknas ur vägen och filmernas avtryck, i ordning. En annan film på samma väg är en annan rörelse.
 *
 * Ett uuid av version 8, samma som `fastId('rorelse', …)` i innehall/scener/rader.ts. Den här mappen får inte läsa scenerna, så
 * räkningen står två gånger. innehall/scener/prov/rorelse-id.test.ts faller när de skiljer sig.
 */
export function rorelseId(rad: Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till' | 'kedja'>): string {
  const namn = [vagen(rad), ...rad.kedja.map(({ avtryck }) => avtryck)].join(' ');
  const hash = createHash('sha256').update(`scout/startinnehall/rorelse/${namn}`).digest('hex');
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 3) | 8).toString(16);
  return [hash.slice(0, 8), hash.slice(8, 12), `8${hash.slice(13, 16)}`, `${variant}${hash.slice(17, 20)}`, hash.slice(20, 32)].join('-');
}
