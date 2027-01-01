// Slutet på ett köp. En människa ber om att ett oklart köp reds ut, och dealerworkern skriver hur det gick. Studion får inte
// ändra ett köp, så begäran är ett kostnadsfritt jobb. Inget här köper något.
//
// Låsordningen: red-ut-kop-jobbets rad, köpets jobb, och sedan läses köpet i en egen fråga. redUt låser köpets jobb och köar sedan,
// och kön väntar på en red-ut-kop-rad som någon håller på att ändra, men inte på en som bara är låst. Därför ska sparaHittad vara
// först i en egen transaktion: är jobbets rad redan ändrad där, till exempel av livstecken, kan de två vänta på varandra.
import type { Tx } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { MITT, mitt, VARMITT } from './ko.ts';
import { koa } from './koa.ts';
import { kravId } from './las.ts';
import { UPPGIFT } from './skicka.ts';
import type { Hamtat, Jobb, Koder, Koplage, Koputfall } from './typer.ts';

/** Databasens största tal i credits_charged. */
const STORST = 2_147_483_647;

type Last = { readonly lage: Koplage; readonly uppgift: string | null; readonly debiterat: number | null; readonly pagar: boolean };

/** Låser köpets jobb, som den som skickar gör, och läser sedan köpet i en egen fråga, så att den ser det som sparades under väntan. */
async function lasLast(tx: Tx, kopId: string, jobbId: string): Promise<Last> {
  await tx.query('SELECT FROM studio.jobs j WHERE j.id = $1 FOR UPDATE', [jobbId]);
  const { rows: [kop] } = await tx.query<Last>(
    `SELECT p.state AS lage, p.provider_task_id AS uppgift, p.credits_charged AS debiterat, j.finished_at IS NULL AS pagar
     FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id WHERE p.id = $1`,
    [kopId],
  );
  if (!kop) throw new JobbFel('saknas');
  return kop;
}
function kravOppet(kop: Last): Last {
  if (kop.lage !== 'submitted' && kop.lage !== 'unknown') throw new JobbFel('saknas');
  return kop;
}
const lasOppet = async (tx: Tx, kopId: string, jobbId: string): Promise<Last> => kravOppet(await lasLast(tx, kopId, jobbId));

/**
 * Köar jobbet red-ut-kop, eller ger tillbaka det som redan väntar. hamta frågar leverantören efter resultatet och kräver ett
 * nummer. aldrig-skickat är en människas besked att varken köpet eller det som skickades finns hos leverantören, och kräver att
 * nummer saknas. Med fel val blir det felformad och fältet hur. leta söker hos leverantören på köpets id, sparar numret med
 * sparaHittad och hämtar sedan resultatet. Har köpet redan ett nummer blir det har_nummer: då är det hamta som gäller.
 *
 * Ett okänt köp, ett som inte är öppet och ett konto som inte är det utpekade ger samma saknas. Pågår köpets eget jobb än blir
 * det pagar_redan: då kan svaret fortfarande komma. Jobbet har inget bevis, så det går in också medan personen raderas.
 */
export async function redUt(
  tx: Tx,
  { kopId, hur, kontoId, nu }: {
    readonly kopId: string; readonly hur: 'hamta' | 'aldrig-skickat' | 'leta'; readonly kontoId: string; readonly nu: Date;
  },
): Promise<{ jobb: Jobb; ny: boolean }> {
  kravId(kopId, 'kopId');
  kravId(kontoId, 'kontoId');
  if (hur !== 'hamta' && hur !== 'aldrig-skickat' && hur !== 'leta') throw new JobbFel('felformad', { falt: 'hur' });
  const { rows: [rad] } = await tx.query<{ jobbId: string; dealerId: string }>(
    `SELECT p.job_id AS "jobbId", p.dealer_id AS "dealerId" FROM studio.purchases p JOIN studio.purchase_limits l ON l.provider = p.provider
     WHERE p.id = $1 AND l.approver_id = $2`,
    [kopId, kontoId],
  );
  if (!rad) throw new JobbFel('saknas');
  const { uppgift, pagar } = await lasOppet(tx, kopId, rad.jobbId);
  if (pagar) throw new JobbFel('pagar_redan');
  if (hur === 'leta' && uppgift !== null) throw new JobbFel('har_nummer');
  if (hur !== 'leta' && (hur === 'hamta') !== (uppgift !== null)) throw new JobbFel('felformad', { falt: 'hur' });
  // hamta: false är bara en människas besked att köpet aldrig skickades. En sökning får aldrig säga det, hur tom den än är.
  const payload: Koder = hur === 'leta' ? { kop: kopId, hamta: true, leta: true } : { kop: kopId, hamta: hur === 'hamta' };
  return koa(tx, {
    typ: 'red-ut-kop', payload, bestallning: null, mal: `dealer/${rad.dealerId}/kop/${kopId}`, person: null, efter: null,
    skapadAv: kontoId, nu,
  });
}

/**
 * Skriver numret som sökningen gav på ett öppet köp som saknar det. Köpet är sedan skickat med nummer, som när svaret kommer
 * direkt, och avslutas med avslutaKop. Bara för ett red-ut-kop som pågår, är arbetarens, gäller just det köpet och ska leta.
 * Annars forlorat eller saknas. Samma nummer igen skriver inget. Ett annat nummer än köpets ger har_nummer och ändrar inget.
 *
 * Gav sökningen inget anropas ingen dörr: köpet står kvar som oklart. Ska vara först i en egen transaktion, se filens huvud, och
 * sparad innan resultatet hämtas. Släpp alltid ut felet ur transaktionen.
 */
export async function sparaHittad(
  tx: Tx,
  hamtat: Hamtat,
  { kopId, uppgift }: { readonly kopId: string; readonly uppgift: string },
): Promise<void> {
  kravId(kopId, 'kopId');
  if (typeof uppgift !== 'string' || !UPPGIFT.test(uppgift)) throw new JobbFel('felformad', { falt: 'uppgift' });
  // Som i avslutaKop: bara raden säger vad människan bad om, aldrig hamtat.
  const { rows: [jobb] } = await tx.query<{ typ: string; payload: Koder }>(
    `SELECT j.kind AS typ, j.payload FROM studio.jobs j WHERE ${MITT} FOR UPDATE`,
    mitt(hamtat),
  );
  if (!jobb) throw new JobbFel('forlorat');
  if (jobb.typ !== 'red-ut-kop' || jobb.payload.kop !== kopId || jobb.payload.leta !== true) throw new JobbFel('saknas');
  const { rows: [rad] } = await tx.query<{ jobbId: string }>('SELECT p.job_id AS "jobbId" FROM studio.purchases p WHERE p.id = $1', [kopId]);
  if (!rad) throw new JobbFel('saknas');
  const kop = await lasOppet(tx, kopId, rad.jobbId);
  if (kop.uppgift === uppgift) return;
  if (kop.uppgift !== null || !(await skrivHittad(tx, kopId, uppgift))) throw new JobbFel('har_nummer');
}

/** Falskt när köpet inte längre är öppet utan nummer. Låset på köpets jobb hindrar det, och satsen prövar det ändå. */
async function skrivHittad(tx: Tx, kopId: string, uppgift: string): Promise<boolean> {
  try {
    const { rowCount } = await tx.query(
      `UPDATE studio.purchases SET state = 'submitted', provider_task_id = $2
       WHERE id = $1 AND state IN ('submitted', 'unknown') AND provider_task_id IS NULL`,
      [kopId, uppgift],
    );
    return rowCount === 1;
  } catch (fel) {
    // Numret står redan på ett annat köp. Databasens fel bär numret, så det följer inte med som orsak.
    if ((fel as { constraint?: unknown } | null)?.constraint === 'purchases_provider_task_id_key') throw new JobbFel('felformad', { falt: 'uppgift' });
    throw fel;
  }
}

/** Läget och krediterna som utfallet ger. null är ett okänt belopp. Kastar när utfallet inte går ihop med köpet. */
function avgor(utfall: Koputfall, uppgift: string | null, sagtAldrig: boolean): [Koplage, number | null] {
  if (utfall.lage === 'aldrig_skickat') {
    if (uppgift !== null || !sagtAldrig) throw new JobbFel('felformad', { falt: 'utfall' });
    return ['failed', 0];
  }
  // Databasen räknar ett misslyckat köp utan nummer som aldrig skickat. Då hade raderingen av personen inte bett leverantören om något.
  if (uppgift === null) throw new JobbFel('felformad', { falt: 'uppgift' });
  // Bara ett misslyckat köp får sakna belopp. Ett utelämnat är ett fel i jobbets kod och inte ett okänt belopp.
  const { krediter } = utfall;
  if (krediter === null && utfall.lage === 'misslyckat') return ['failed', null];
  if (krediter === null || !Number.isSafeInteger(krediter) || krediter < 0 || krediter > STORST) throw new JobbFel('felformad', { falt: 'krediter' });
  return [utfall.lage === 'lyckat' ? 'succeeded' : 'failed', krediter];
}

/**
 * Skriver hur ett skickat eller oklart köp slutade, i samma transaktion som resultatets rader. Går för köpets eget jobb, före
 * eller efter klart, och för ett red-ut-kop som pågår och gäller just det köpet. red-ut-kop anropar den därför före klart.
 * lyckat och misslyckat kräver leverantörens nummer. aldrig_skickat kräver att det saknas, och att en människa har sagt det
 * genom redUt. Ett köp som inte är öppet, eller som jobbet inte gäller, ger saknas.
 *
 * Samma misslyckade avslut en gång till ger samma svar och skriver inget, för svaret på det första kan ha försvunnit. Den
 * första sluttiden står kvar, så dygnet i taket börjar inte om. Ett lyckat en gång till ger saknas: filernas rader sparas
 * ihop med det, och de får inte sparas två gånger.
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
  const kop = await lasLast(tx, kopId, rad.jobbId);
  // Utan nummer är ett misslyckat köp aldrig skickat, och det är ett annat utfall.
  if (kop.lage === 'failed' && kop.uppgift !== null && utfall.lage === 'misslyckat' && utfall.krediter === kop.debiterat) return;
  const { uppgift } = kravOppet(kop);
  const [lage, krediter] = avgor(utfall, uppgift, reder && jobb.payload.hamta === false);
  await tx.query('UPDATE studio.purchases SET state = $2, credits_charged = $3, finished_at = $4 WHERE id = $1', [kopId, lage, krediter, nu]);
}
