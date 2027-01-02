// Läsningen av jobb, beställningar och köp. En okänd jobbtyp går att läsa: raden kan vara skriven av en nyare version.
import type { Las } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { arUuid } from './koder.ts';
import type { Bestallning, Jobb, Koder, Kop, Letuppgift } from './typer.ts';

/** Tabellen heter j i frågan. */
export const JOBBKOLUMNER = `j.id, j.kind AS typ, j.status AS lage, j.target_key AS mal, j.order_id AS "bestallningId",
  j.person_id AS "personId", j.attempts AS forsok, j.max_attempts AS "hogstForsok", j.progress AS framsteg, j.last_error AS fel,
  j.cancel_requested_at AS "avbrottBegart", j.created_by AS "skapadAv", j.created_at AS skapad, j.available_at AS tidigast,
  j.started_at AS startad, j.finished_at AS slut`;

/** Tabellen heter o i frågan. plan_hash står inte med: den är bara till för att jämföra två klick. */
export const BESTALLNINGSKOLUMNER = `o.id, o.number AS nummer, o.dealer_id AS "dealerId", o.person_id AS "personId", o.method AS metod,
  o.recipe AS recept, o.note AS notering, o.created_by AS "skapadAv", o.created_at AS skapad`;

/** Tabellen heter p i frågan. */
export const KOPKOLUMNER = `p.id, p.job_id AS "jobbId", p.dealer_id AS "dealerId", p.person_id AS "personId", p.provider AS leverantor,
  p.credits_max AS hogst, p.credits_charged AS debiterat, p.state AS lage, p.provider_task_id AS uppgift, p.approved_by AS "godkandAv",
  p.approved_at AS godkand, p.finished_at AS slut`;

/** Högst så många beställningar i ett svar. */
const FLEST = 100;

/** Prövas före frågan. Ett fel ur databasen hade fällt hela transaktionen och saknat en egen kod. */
export function kravId(varde: unknown, falt: string): void {
  if (!arUuid(varde)) throw new JobbFel('felformad', { falt });
}

export type Jobburval =
  | { readonly id: string }
  | { readonly bestallningId: string }
  | { readonly typ: string; readonly mal: string }
  | { readonly personId: string; readonly dealerIds: readonly string[] };

/**
 * Äldst först, utan tak. Med personId kommer allt som är köat eller pågår för personen, det som hör till en beställning för
 * någon av dealrarna, och det som har personens eller någon av dealrarnas id i målet. De två sista behövs för ett jobb som
 * saknar person, till exempel för att det skrevs innan dealern fick sin. Saknar jobbet alla tre hittas det inte.
 */
export async function lasJobb(db: Las, urval: Jobburval): Promise<Jobb[]> {
  const las = async (villkor: string, varden: readonly unknown[]): Promise<Jobb[]> =>
    (await db.query<Jobb>(`SELECT ${JOBBKOLUMNER} FROM studio.jobs j ${villkor} ORDER BY j.created_at, j.id`, varden)).rows;

  if ('id' in urval) {
    kravId(urval.id, 'id');
    return las('WHERE j.id = $1', [urval.id]);
  }
  if ('bestallningId' in urval) {
    kravId(urval.bestallningId, 'bestallningId');
    return las('WHERE j.order_id = $1', [urval.bestallningId]);
  }
  if ('typ' in urval) return las('WHERE j.kind = $1 AND j.target_key = $2', [urval.typ, urval.mal]);
  kravId(urval.personId, 'personId');
  for (const dealerId of urval.dealerIds) kravId(dealerId, 'dealerIds');
  return las(
    `LEFT JOIN studio.orders o ON o.id = j.order_id
     WHERE j.status IN ('queued', 'running') AND (j.person_id = $1::uuid OR o.dealer_id = ANY ($2::uuid[])
       OR regexp_split_to_array(j.target_key, '[/:]') && array_append($2::uuid[], $1::uuid)::text[])`,
    [urval.personId, urval.dealerIds],
  );
}

/** Uppgiften som jobbet köades med, för den som ska köa samma sak igen. Den som köar den typen prövar den. Null när jobbet saknas. */
export async function lasPayload(db: Las, id: string): Promise<Koder | null> {
  kravId(id, 'id');
  return (await db.query<{ payload: Koder }>('SELECT payload FROM studio.jobs WHERE id = $1', [id])).rows[0]?.payload ?? null;
}

/** Äldst först. Med bestallningId kommer köpen till alla beställningens jobb. */
export async function lasKop(db: Las, urval: { readonly id: string } | { readonly jobbId: string } | { readonly bestallningId: string }): Promise<Kop[]> {
  const las = async (falt: string, villkor: string, id: string): Promise<Kop[]> => {
    kravId(id, falt);
    return (await db.query<Kop>(`SELECT ${KOPKOLUMNER} FROM studio.purchases p WHERE ${villkor} ORDER BY p.approved_at, p.id`, [id])).rows;
  };
  if ('id' in urval) return las('id', 'p.id = $1', urval.id);
  if ('jobbId' in urval) return las('jobbId', 'p.job_id = $1', urval.jobbId);
  return las('bestallningId', 'p.job_id IN (SELECT j.id FROM studio.jobs j WHERE j.order_id = $1)', urval.bestallningId);
}

/**
 * Hur många köp leverantören kan ha kvar något ur, för personen och dealrarna. Samma villkor som purchases_left i
 * studio.erase_person, och de ändras tillsammans: allt som inte är raderat där, utom ett misslyckat köp utan nummer, för det nådde
 * aldrig leverantören. Ett godkänt köp räknas fast det inte är skickat än. dealerIds behövs för ett köp från tiden innan dealern
 * fick sin person. Den som frågar har dem: här är en person bara ett id.
 */
export async function raknaKvarHosLeverantor(
  db: Las, { personId, dealerIds }: { readonly personId: string; readonly dealerIds: readonly string[] },
): Promise<number> {
  kravId(personId, 'personId');
  for (const dealerId of dealerIds) kravId(dealerId, 'dealerIds');
  const { rows } = await db.query<{ antal: number }>(
    `SELECT count(*)::int AS antal FROM studio.purchases p
     WHERE (p.person_id = $1 OR p.dealer_id = ANY ($2::uuid[])) AND p.provider_erased_at IS NULL
       AND NOT (p.state = 'failed' AND p.provider_task_id IS NULL)`,
    [personId, dealerIds],
  );
  return rows[0]!.antal;
}

/**
 * Det som red-ut-kop letar efter hos leverantören. Null när köpet inte finns, inte är öppet eller redan har ett nummer: då finns
 * inget att leta efter. Tiden då köpet skickades sparas inte, men ett betalt jobb startas en enda gång och köpet skickas av det.
 */
export async function lasLetuppgift(db: Las, kopId: string): Promise<Letuppgift | null> {
  kravId(kopId, 'kopId');
  const { rows } = await db.query<Letuppgift>(
    `SELECT p.id AS referens, p.provider AS leverantor, j.kind AS typ, j.started_at AS "skickatEfter"
     FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id
     WHERE p.id = $1 AND p.state IN ('submitted', 'unknown') AND p.provider_task_id IS NULL`,
    [kopId],
  );
  return rows[0] ?? null;
}

export type Bestallningsurval =
  | { readonly id: string }
  /** foreNummer är det lägsta numret på sidan före. */
  | { readonly dealerId?: string; readonly foreNummer?: number; readonly hogst: number };

/** Nyast först, med jobben till varje beställning. */
export async function lasBestallningar(db: Las, urval: Bestallningsurval): Promise<(Bestallning & { readonly jobb: Jobb[] })[]> {
  const { id = null, dealerId = null, foreNummer = null, hogst = 1 } = urval as { id?: string; dealerId?: string; foreNummer?: number; hogst?: number };
  if ('id' in urval) kravId(id, 'id');
  if (dealerId !== null) kravId(dealerId, 'dealerId');
  if (foreNummer !== null && !Number.isSafeInteger(foreNummer)) throw new JobbFel('felformad', { falt: 'foreNummer' });
  if (!Number.isSafeInteger(hogst) || hogst < 1 || hogst > FLEST) throw new JobbFel('felformad', { falt: 'hogst' });

  const { rows } = await db.query<Bestallning>(
    `SELECT ${BESTALLNINGSKOLUMNER} FROM studio.orders o
     WHERE ($1::uuid IS NULL OR o.id = $1) AND ($2::uuid IS NULL OR o.dealer_id = $2) AND ($3::bigint IS NULL OR o.number < $3)
     ORDER BY o.number DESC LIMIT $4`,
    [id, dealerId, foreNummer, hogst],
  );
  if (rows.length === 0) return [];
  const { rows: jobb } = await db.query<Jobb>(
    `SELECT ${JOBBKOLUMNER} FROM studio.jobs j WHERE j.order_id = ANY($1::uuid[]) ORDER BY j.created_at, j.id`,
    [rows.map((rad) => rad.id)],
  );
  return rows.map((rad) => ({ ...rad, jobb: jobb.filter(({ bestallningId }) => bestallningId === rad.id) }));
}
