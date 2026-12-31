// Köandet och begäran om avbrott. Två klick på samma mål ger ett jobb, och det prövar databasens index jobs_active_target.
import type { Tx } from '@scout/grund-databas';
import { laggIn } from './bestall.ts';
import { JobbFel } from './fel.ts';
import { regelFor } from './jobbtyper.ts';
import { arUuid, provaKoder, provaMal } from './koder.ts';
import { JOBBKOLUMNER, kravId } from './las.ts';
import { kravPersonbevis, type Personbevis } from './personbevis.ts';
import type { Jobb, Jobbtyp, Koder } from './typer.ts';

/** Så många gånger får jobbet som stod i vägen hinna ta slut innan anroparen får försöka igen själv. */
const VARV = 5;

export type Kovarde = {
  readonly typ: Jobbtyp;
  readonly payload: Koder;
  readonly bestallning: string | null;
  /**
   * Det som jobbet ändrar, till exempel dealer/<id>/3. provaMal säger vad som får stå där. Saknas både beställningen och
   * beviset ska målet ha dealer eller person följt av ett id: annars hittar raderingen av personen inte jobbet.
   */
  readonly mal: string;
  /** null säger att jobbet inte rör någon person. Utan beställning prövar bara anroparen att det stämmer med dealern. */
  readonly person: Personbevis | null;
  /** Jobbet som ska lyckas först. */
  readonly efter: string | null;
  readonly skapadAv: string;
  readonly nu: Date;
};

/** Sant när målet säger vem det gäller, som dealer/<id>/3 eller person:<id>. Bara då hittar raderingen jobbet genom målet. */
const sagerVem = (mal: string): boolean =>
  mal.split(/[/:]/).some((del, plats, delar) => (del === 'dealer' || del === 'person') && arUuid(delar[plats + 1]));

/** Ett jobb som redan finns, och om det gör samma sak som det som köas. */
type Funnet = Jobb & { readonly sammaPayload: boolean };

/**
 * Beställningens eget jobb. Personen jämförs inte: den prövades när jobbet skrevs, och dealern kan ha fått sin efteråt.
 * Jobbet före jämförs inte heller: beställningens första steg ges också tillbaka, så steget efter väntar redan på rätt jobb.
 */
function egetJobb({ sammaPayload, ...jobb }: Funnet): { jobb: Jobb; ny: false } {
  if (!sammaPayload) throw new JobbFel('annan_bestallning');
  return { jobb, ny: false };
}

/**
 * Köar jobbet, eller ger tillbaka det som redan finns. Beställningens eget jobb för samma mål kommer tillbaka också när det
 * är klart, så att ett sent klick inte gör om det. Annars räknas bara det som är köat eller pågår.
 * Ett jobb som gör något annat, gäller en annan person eller väntar på ett annat jobb ges aldrig tillbaka: den som köade hade
 * väntat på fel arbete.
 * En betald typ nekas: den köas bara av godkannKop, ihop med sitt köp.
 */
export const koa = (tx: Tx, val: Kovarde): Promise<{ jobb: Jobb; ny: boolean }> => laggIKon(tx, val, false);

/** Bara för godkannKop, som skriver köpet i samma transaktion. Släpps aldrig ut genom index.ts. */
export const koaBetalt = (tx: Tx, val: Kovarde): Promise<{ jobb: Jobb; ny: boolean }> => laggIKon(tx, val, true);

async function laggIKon(tx: Tx, val: Kovarde, betald: boolean): Promise<{ jobb: Jobb; ny: boolean }> {
  const { typ, bestallning, mal, person, efter, skapadAv, nu } = val;
  const regel = regelFor(typ);
  if (regel?.betald !== betald) throw new JobbFel('felformad', { falt: 'typ' });
  provaMal(mal);
  // Alla jobbtyper rör en dealer. Databasen prövar inte det här, och erase_person hade svarat klart med jobbet kvar i kön.
  if (bestallning === null && person === null && !sagerVem(mal)) throw new JobbFel('felformad', { falt: 'mal' });
  if (bestallning !== null) kravId(bestallning, 'bestallning');
  if (efter !== null) kravId(efter, 'efter');
  kravId(skapadAv, 'skapadAv');
  const payload = JSON.stringify(provaKoder(val.payload));
  const personId = kravPersonbevis(tx, person, regel.andamal);

  /** Beställningens jobb för samma mål, utom det som just lades in. */
  const eget = async (utom: string | null): Promise<Funnet | undefined> => {
    if (bestallning === null) return undefined;
    const { rows } = await tx.query<Funnet>(
      `SELECT ${JOBBKOLUMNER}, j.payload = $5::jsonb AS "sammaPayload" FROM studio.jobs j
       WHERE j.order_id = $1 AND j.kind = $2 AND j.target_key = $3 AND j.id IS DISTINCT FROM $4::uuid
       ORDER BY j.created_at, j.id LIMIT 1`,
      [bestallning, typ, mal, utom, payload],
    );
    return rows[0];
  };

  for (let varv = 0; varv < VARV; varv += 1) {
    const finns = await eget(null);
    if (finns) return egetJobb(finns);

    if (bestallning !== null) await tx.query('SAVEPOINT koa');
    // Köar någon annan samma mål just nu väntar satsen tills det jobbet är sparat eller borta.
    const jobb = await laggIn<Jobb>(
      tx,
      `INSERT INTO studio.jobs AS j (kind, payload, order_id, target_key, person_id, after_job_id, max_attempts, lease_seconds, created_by, created_at, available_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
       ON CONFLICT (kind, target_key) WHERE status IN ('queued', 'running') DO NOTHING RETURNING ${JOBBKOLUMNER}`,
      [typ, payload, bestallning, mal, personId, efter, regel.forsok, regel.leaseS, skapadAv, nu],
    );
    if (jobb) {
      // Medan satsen väntade kan beställningens jobb ha både köats och blivit klart, och då stod inget i vägen.
      const fore = await eget(jobb.id);
      if (!fore) return { jobb, ny: true };
      await tx.query('ROLLBACK TO SAVEPOINT koa');
      return egetJobb(fore);
    }

    const { rows: [rad] } = await tx.query<Funnet & { readonly sammaEfter: boolean }>(
      `SELECT ${JOBBKOLUMNER}, j.payload = $3::jsonb AS "sammaPayload", j.after_job_id IS NOT DISTINCT FROM $4::uuid AS "sammaEfter"
       FROM studio.jobs j WHERE j.kind = $1 AND j.target_key = $2 AND j.status IN ('queued', 'running')`,
      [typ, mal, payload, efter],
    );
    // Det hann ta slut mellan de två satserna. Då är målet ledigt igen.
    if (!rad) continue;
    const { sammaEfter, ...iVagen } = rad;
    if (bestallning !== null && iVagen.bestallningId === bestallning) return egetJobb(iVagen);
    // Det får aldrig se ut som det nya: den som klickade hade väntat på något som aldrig blir klart.
    if (iVagen.avbrottBegart) throw new JobbFel('avbryts');
    const { sammaPayload, ...pagar } = iVagen;
    // Väntar det på ett annat jobb än det som köas hade steget körts före sitt första steg, eller aldrig.
    if (bestallning !== null || !sammaPayload || !sammaEfter || pagar.personId !== personId) throw new JobbFel('pagar_redan');
    return { jobb: pagar, ny: false };
  }
  throw new JobbFel('pagar_redan');
}

/**
 * Den första begäran gäller, och den går inte att ta tillbaka. Jobbet stängs av kön, inte här. gar_inte är ett svar och inget
 * fel, så att raderingen av en person kan gå vidare med de andra jobben.
 */
export async function begarAvbrott(
  tx: Tx,
  { jobbId, kontoId, nu }: { jobbId: string; kontoId: string; nu: Date },
): Promise<'begart' | 'redan_klart' | 'gar_inte'> {
  kravId(jobbId, 'jobbId');
  kravId(kontoId, 'kontoId');
  const { rows } = await tx.query<Pick<Jobb, 'typ' | 'slut' | 'avbrottBegart'>>(
    `SELECT j.kind AS typ, j.finished_at AS slut, j.cancel_requested_at AS "avbrottBegart" FROM studio.jobs j WHERE j.id = $1 FOR UPDATE`,
    [jobbId],
  );
  const [jobb] = rows;
  if (!jobb) throw new JobbFel('saknas');
  if (jobb.slut) return 'redan_klart';
  if (regelFor(jobb.typ)?.garAttAvbryta === false) return 'gar_inte';
  // En egen fråga efter låset: i samma fråga hade köpet lästs som det såg ut före väntan.
  const { rows: skickade } = await tx.query("SELECT FROM studio.purchases p WHERE p.job_id = $1 AND p.state <> 'approved' LIMIT 1", [jobbId]);
  if (skickade.length > 0) return 'gar_inte';
  if (!jobb.avbrottBegart) {
    await tx.query('UPDATE studio.jobs SET cancel_requested_at = $2, cancel_requested_by = $3 WHERE id = $1', [jobbId, nu, kontoId]);
  }
  return 'begart';
}
