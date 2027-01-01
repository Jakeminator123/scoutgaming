// Rutterna för skons bevis: chefens för alla bord, och bolagets för sina egna. Svaret är detsamma. Frågan godtas bara tom
// eller som exakt ?sko=<uuid>, och prövas innan något läses.
import { SakertFel } from '@scout/grund-databas';
import { arBordsId } from '@scout/grund-ingress';
import type { BolagsAktor, ScoutAktor } from '@scout/grund-konton/kanal';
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

/** Metoden, bordet, frågan och svaret. oversatt avgör vad ett fel i läsningen blir. */
async function svaret(
  begaran: Request,
  las: (bordId: string, skoId: string | null) => Promise<Skobevissvar | null>,
  oversatt: (fel: unknown) => unknown,
): Promise<Response> {
  if (begaran.method !== 'GET') throw new SakertFel('fel_metod', 405);
  const bordId = bordUrBegaran(begaran);
  const skoId = valdSko(sokUrBegaran(begaran));
  let bevis: Skobevissvar | null;
  try {
    bevis = await las(bordId, skoId);
  } catch (fel) {
    throw oversatt(fel);
  }
  if (!bevis) throw new SakertFel('saknas', 404);
  return Response.json(bevis);
}

const otillgangligt = (fel: unknown): SakertFel => medKod(fel, 'bordet_otillgangligt', 503);

export function svaraSkobevis(tjanst: Pick<Kanaltjanst, 'skobevis'>): (aktor: ScoutAktor, begaran: Request) => Promise<Response> {
  return (_aktor, begaran) => svaret(begaran, (bordId, skoId) => tjanst.skobevis(bordId, skoId), otillgangligt);
}

/** Ett nej ur prövningen av bolaget går vidare som det är, till exempel när sessionen återkallas under anropet. */
export function svaraBolagsbevis(tjanst: Pick<Kanaltjanst, 'bolagsbevis'>): (aktor: BolagsAktor, begaran: Request) => Promise<Response> {
  return (aktor, begaran) => svaret(
    begaran,
    (bordId, skoId) => tjanst.bolagsbevis(aktor, bordId, skoId),
    (fel) => (fel instanceof SakertFel && (fel.status === 401 || fel.status === 403) ? fel : otillgangligt(fel)),
  );
}
