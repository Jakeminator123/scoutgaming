// Chefens rutt för skons bevis. Frågan godtas bara tom eller som exakt ?sko=<uuid>, och prövas innan någon sko läses.
import { SakertFel } from '@scout/grund-databas';
import { arBordsId } from '@scout/grund-ingress';
import type { ScoutAktor } from '@scout/grund-konton/kanal';
import type { Skobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { bordUrBegaran, medKod, sokUrBegaran } from './kanal/http.ts';
import type { Kanaltjanst } from './typer.ts';

const SKOFRAGA = '?sko=';

/** null: ingen sko är vald, och svaret är bara listan. Skor och bord har samma sorts id. */
function valdSko(sok: string): string | null {
  if (sok === '') return null;
  const skoId = sok.slice(SKOFRAGA.length);
  if (!sok.startsWith(SKOFRAGA) || !arBordsId(skoId)) throw new SakertFel('felformad', 400);
  return skoId;
}

export function svaraSkobevis(tjanst: Pick<Kanaltjanst, 'skobevis'>): (aktor: ScoutAktor, begaran: Request) => Promise<Response> {
  return async (_aktor, begaran) => {
    if (begaran.method !== 'GET') throw new SakertFel('fel_metod', 405);
    const bordId = bordUrBegaran(begaran);
    const skoId = valdSko(sokUrBegaran(begaran));
    let bevis: Skobevissvar | null;
    try {
      bevis = await tjanst.skobevis(bordId, skoId);
    } catch (fel) {
      throw medKod(fel, 'bordet_otillgangligt', 503);
    }
    if (!bevis) throw new SakertFel('saknas', 404);
    return Response.json(bevis);
  };
}
