// Slutet på ett köp. En människa ber om att ett oklart köp reds ut, och dealerworkern skriver hur det gick. Studion får inte
// ändra ett köp, så begäran är ett kostnadsfritt jobb. Inget här köper något.
import type { Tx } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { mitt, VARMITT } from './ko.ts';
import { koa } from './koa.ts';
import { kravId } from './las.ts';
import type { Hamtat, Jobb, Koder, Koplage, Koputfall } from './typer.ts';

/** Databasens största tal i credits_charged. */
const STORST = 2_147_483_647;

/** Låser köpets jobb, som den som skickar gör, och läser sedan köpet i en egen fråga. saknas när köpet inte är öppet. */
async function lasOppet(tx: Tx, kopId: string, jobbId: string): Promise<{ uppgift: string | null; pagar: boolean }> {
  await tx.query('SELECT FROM studio.jobs j WHERE j.id = $1 FOR UPDATE', [jobbId]);
  const { rows: [kop] } = await tx.query<{ uppgift: string | null; pagar: boolean }>(
    `SELECT p.provider_task_id AS uppgift, j.finished_at IS NULL AS pagar FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id
     WHERE p.id = $1 AND p.state IN ('submitted', 'unknown')`,
    [kopId],
  );
  if (!kop) throw new JobbFel('saknas');
  return kop;
}

/**
 * Köar jobbet red-ut-kop, eller ger tillbaka det som redan väntar. hamta frågar leverantören efter resultatet och kräver ett
 * nummer. aldrig-skickat är en människas besked att varken köpet eller det som skickades finns hos leverantören, och kräver att
 * nummer saknas. Med fel val blir det felformad och fältet hur.
 *
 * Ett okänt köp, ett som inte är öppet och ett konto som inte är det utpekade ger samma saknas. Pågår köpets eget jobb än blir
 * det pagar_redan: då kan svaret fortfarande komma. Jobbet har inget bevis, så det går in också medan personen raderas.
 */
export async function redUt(
  tx: Tx,
  { kopId, hur, kontoId, nu }: { readonly kopId: string; readonly hur: 'hamta' | 'aldrig-skickat'; readonly kontoId: string; readonly nu: Date },
): Promise<{ jobb: Jobb; ny: boolean }> {
  kravId(kopId, 'kopId');
  kravId(kontoId, 'kontoId');
  if (hur !== 'hamta' && hur !== 'aldrig-skickat') throw new JobbFel('felformad', { falt: 'hur' });
  const { rows: [rad] } = await tx.query<{ jobbId: string; dealerId: string }>(
    `SELECT p.job_id AS "jobbId", p.dealer_id AS "dealerId" FROM studio.purchases p JOIN studio.purchase_limits l ON l.provider = p.provider
     WHERE p.id = $1 AND l.approver_id = $2`,
    [kopId, kontoId],
  );
  if (!rad) throw new JobbFel('saknas');
  const { uppgift, pagar } = await lasOppet(tx, kopId, rad.jobbId);
  if (pagar) throw new JobbFel('pagar_redan');
  const hamta = hur === 'hamta';
  if (hamta !== (uppgift !== null)) throw new JobbFel('felformad', { falt: 'hur' });
  return koa(tx, {
    typ: 'red-ut-kop', payload: { kop: kopId, hamta }, bestallning: null, mal: `dealer/${rad.dealerId}/kop/${kopId}`, person: null, efter: null,
    skapadAv: kontoId, nu,
  });
}

/** Läget och krediterna som utfallet ger. Kastar när utfallet inte går ihop med köpet. */
function avgor(utfall: Koputfall, uppgift: string | null, sagtAldrig: boolean): [Koplage, number] {
  if (utfall.lage === 'aldrig_skickat') {
    if (uppgift !== null || !sagtAldrig) throw new JobbFel('felformad', { falt: 'utfall' });
    return ['failed', 0];
  }
  // Databasen räknar ett misslyckat köp utan nummer som aldrig skickat. Då hade raderingen av personen inte bett leverantören om något.
  if (uppgift === null) throw new JobbFel('felformad', { falt: 'uppgift' });
  const { krediter } = utfall;
  if (!Number.isSafeInteger(krediter) || krediter < 0 || krediter > STORST) throw new JobbFel('felformad', { falt: 'krediter' });
  return [utfall.lage === 'lyckat' ? 'succeeded' : 'failed', krediter];
}

/**
 * Skriver hur ett skickat eller oklart köp slutade, i samma transaktion som resultatets rader. Går för köpets eget jobb, före
 * eller efter klart, och för ett red-ut-kop som pågår och gäller just det köpet. red-ut-kop anropar den därför före klart.
 * lyckat och misslyckat kräver leverantörens nummer. aldrig_skickat kräver att det saknas, och att en människa har sagt det
 * genom redUt. Ett köp som inte är öppet, eller som jobbet inte gäller, ger saknas.
 */
export async function avslutaKop(
  tx: Tx,
  hamtat: Hamtat,
  { kopId, utfall, nu }: { readonly kopId: string; readonly utfall: Koputfall; readonly nu: Date },
): Promise<void> {
  kravId(kopId, 'kopId');
  // Jobbet läses ur databasen, aldrig ur hamtat: bara raden säger vilket köp en människa bad om.
  const { rows: [jobb] } = await tx.query<{ typ: string; pagar: boolean; payload: Koder }>(
    `SELECT j.kind AS typ, j.status = 'running' AS pagar, j.payload FROM studio.jobs j WHERE ${VARMITT} FOR UPDATE`,
    mitt(hamtat),
  );
  if (!jobb) throw new JobbFel('forlorat');
  const { rows: [rad] } = await tx.query<{ jobbId: string }>('SELECT p.job_id AS "jobbId" FROM studio.purchases p WHERE p.id = $1', [kopId]);
  const reder = jobb.typ === 'red-ut-kop' && jobb.payload.kop === kopId;
  if (!rad || (rad.jobbId !== hamtat.id && !reder)) throw new JobbFel('saknas');
  if (reder && !jobb.pagar) throw new JobbFel('forlorat');
  const { uppgift } = await lasOppet(tx, kopId, rad.jobbId);
  const [lage, krediter] = avgor(utfall, uppgift, reder && jobb.payload.hamta === false);
  await tx.query('UPDATE studio.purchases SET state = $2, credits_charged = $3, finished_at = $4 WHERE id = $1', [kopId, lage, krediter, nu]);
}
