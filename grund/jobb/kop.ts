// Godkännandet av ett köp, och taket. Här skickas inget: det gör skicka.ts när dealerworkern har hämtat jobbet.
import type { Las, Tx } from '@scout/grund-databas';
import { laggIn } from './bestall.ts';
import { JobbFel } from './fel.ts';
import { koaBetalt } from './koa.ts';
import { provaMal } from './koder.ts';
import { KOPKOLUMNER, kravId, lasKop } from './las.ts';
import { iCent, planera, prislistaFor } from './leverantorer.ts';
import { kravPersonbevis, type Personbevis } from './personbevis.ts';
import type { Jobb, Jobbtyp, Koder, Kop } from './typer.ts';

/** Ett köp per jobb. Databasens purchases_job_step nekar ett till med samma ord. */
const STEG = 'kop';

/**
 * Krediterna som räknas mot dygnets tak hos leverantören $1 vid tiden $2. Ett öppet eller oklart köp räknas med högsta priset hur
 * gammalt det än är. Ett avslutat räknas i 24 timmar från slutet, med det verkliga beloppet: ett köp kan stå länge i kön innan det
 * skickas. Har ett misslyckat ett nummer men inget belopp vet ingen vad det kostade, så högsta priset gäller. Ett som är godkänt
 * men vars jobb är slut skickades aldrig.
 */
const ANVANT = `SELECT coalesce(sum(CASE
    WHEN p.finished_at IS NOT NULL THEN coalesce(p.credits_charged, CASE WHEN p.provider_task_id IS NULL THEN 0 ELSE p.credits_max END)
    WHEN p.state = 'approved' AND j.finished_at IS NOT NULL THEN 0
    ELSE p.credits_max END), 0) AS anvant
  FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id
  WHERE p.provider = $1 AND (p.finished_at IS NULL OR p.finished_at > $2::timestamptz - interval '24 hours')`;

async function raknaAnvant(db: Las, leverantor: string, nu: Date): Promise<number> {
  const { rows } = await db.query<{ anvant: number }>(ANVANT, [leverantor, nu]);
  return rows[0]!.anvant;
}

type Tak = { readonly leverantor: string; readonly perKop: number; readonly perDygn: number; readonly godkannare: string };
const TAKKOLUMNER = 'l.provider AS leverantor, l.per_purchase AS "perKop", l.per_day AS "perDygn", l.approver_id AS godkannare';

/**
 * Nekar när ett annat jobb med samma mål har ett köp som inte är avslutat, vilken jobbtyp och leverantör det än har. Köpen läses
 * i en egen fråga efter låset: i samma fråga hade de lästs som de såg ut före väntan.
 */
async function kravUtrettMal(tx: Tx, mal: string, jobbId: string): Promise<void> {
  await tx.query('SELECT FROM studio.jobs j WHERE j.target_key = $1 AND j.id <> $2 ORDER BY j.id FOR UPDATE', [mal, jobbId]);
  const { rows } = await tx.query(
    `SELECT FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id
     WHERE j.target_key = $1 AND (p.state IN ('submitted', 'unknown') OR p.state = 'approved' AND j.finished_at IS NULL) LIMIT 1`,
    [mal],
  );
  if (rows.length > 0) throw new JobbFel('oklart_kop');
}

export type Kopval = {
  readonly bestallningId: string;
  readonly leverantor: string;
  readonly typ: Jobbtyp;
  readonly payload: Koder;
  /** Det som köpet ger. Börjar med dealer/<beställningens dealer>/. Samma sak ska alltid ha samma mål, för spärren söker på det. */
  readonly mal: string;
  readonly efter: string | null;
  /** Avtrycket ur planen som sidan visade. */
  readonly visat: string;
  /** Beviset för personens ja till leverantören, eller null när dealern inte har någon person. */
  readonly person: Personbevis | null;
  readonly kontoId: string;
  readonly nu: Date;
};

/**
 * Köar jobbet och godkänner dess köp, eller ger tillbaka det köp som beställningen redan har för målet. Släpp alltid ut felet ur
 * transaktionen: jobbet köas före proven, och det är bara tillbakarullningen som tar bort det.
 * En okänd beställning, någon annans och ett konto som inte får köpa ger samma svar.
 */
export async function godkannKop(tx: Tx, val: Kopval): Promise<{ kop: Kop; jobb: Jobb; ny: boolean }> {
  const { bestallningId, leverantor, typ, payload, efter, visat, person, kontoId, nu } = val;
  kravId(bestallningId, 'bestallningId');
  kravId(kontoId, 'kontoId');
  const mal = provaMal(val.mal);
  const personId = kravPersonbevis(tx, person, 'leverantor');
  const { rows: [bestallning] } = await tx.query<{ dealerId: string }>(
    'SELECT o.dealer_id AS "dealerId" FROM studio.orders o WHERE o.id = $1 AND o.created_by = $2', [bestallningId, kontoId]);
  if (!bestallning) throw new JobbFel('saknas');
  if (!mal.startsWith(`dealer/${bestallning.dealerId}/`)) throw new JobbFel('felformad', { falt: 'mal' });

  // Alla leverantörers rader låses, i samma ordning. Annars kan två köp av samma mål hos var sin leverantör gå in samtidigt.
  const { rows: tak } = await tx.query<Tak>(`SELECT ${TAKKOLUMNER} FROM studio.purchase_limits l ORDER BY l.provider FOR UPDATE`);
  const mitt = tak.find((rad) => rad.leverantor === leverantor);
  if (!mitt) throw new JobbFel('kop_avstangt');
  // Ett sent klick får sitt köp också när ett annat konto har blivit det utpekade. Alla andra nekas här, innan kön svarar något om målet.
  const farKopa = mitt.godkannare === kontoId;
  if (!farKopa && (await lasKop(tx, { bestallningId })).length === 0) throw new JobbFel('saknas');

  const { jobb, ny } = await koaBetalt(tx, { typ, payload, bestallning: bestallningId, mal, person, efter, skapadAv: kontoId, nu });
  if (!ny) {
    const [kop] = await lasKop(tx, { jobbId: jobb.id });
    if (kop?.leverantor !== leverantor) throw new JobbFel('annan_bestallning');
    return { kop, jobb, ny };
  }
  if (!farKopa) throw new JobbFel('saknas');

  const { hogst, avtryck } = planera({ leverantor, typ, recept: payload });
  if (avtryck !== visat) throw new JobbFel('andrad_plan');
  await kravUtrettMal(tx, mal, jobb.id);
  if (hogst > mitt.perKop) throw new JobbFel('over_taket', { falt: 'perKop' });
  if ((await raknaAnvant(tx, leverantor, nu)) + hogst > mitt.perDygn) throw new JobbFel('over_taket', { falt: 'perDygn' });

  const kop = await laggIn<Kop>(
    tx,
    `INSERT INTO studio.purchases AS p (job_id, step, dealer_id, person_id, provider, credits_max, approved_by, approved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${KOPKOLUMNER}`,
    [jobb.id, STEG, bestallning.dealerId, personId, leverantor, hogst, kontoId, nu],
  );
  return { kop: kop!, jobb, ny };
}

const lasTak = async (db: Las, leverantor: string): Promise<Tak | undefined> =>
  (await db.query<Tak>(`SELECT ${TAKKOLUMNER} FROM studio.purchase_limits l WHERE l.provider = $1`, [leverantor])).rows[0];

/**
 * Taket som det är nu, för ett godkänt köp som ska skickas. Raden kan ha tagits bort eller sänkts medan köpet stod i kön. Köpet
 * räknas självt med i dygnet. Raden låses inte, för dealerworkern får bara läsa den.
 */
export async function kravTak(tx: Tx, { leverantor, hogst }: Kop, nu: Date): Promise<void> {
  const tak = await lasTak(tx, leverantor);
  if (!tak) throw new JobbFel('kop_avstangt');
  if (hogst > tak.perKop) throw new JobbFel('over_taket', { falt: 'perKop' });
  if ((await raknaAnvant(tx, leverantor, nu)) > tak.perDygn) throw new JobbFel('over_taket', { falt: 'perDygn' });
}

/** Det som sidan visar. Räknat som godkannKop räknar, men utan lås, så ett köp kan ändå nekas. Utan tak är allt 0. */
export async function kopLage(
  db: Las,
  { leverantor, nu }: { leverantor: string; nu: Date },
): Promise<{ avstangt: boolean; perKop: number; perDygn: number; anvant: number; kvar: number; kvarCent: number }> {
  const tak = await lasTak(db, leverantor);
  const { perKop, perDygn } = tak ?? { perKop: 0, perDygn: 0 };
  const lista = prislistaFor(leverantor);
  const anvant = await raknaAnvant(db, leverantor, nu);
  const kvar = Math.max(0, perDygn - anvant);
  return { avstangt: !tak || !lista, perKop, perDygn, anvant, kvar, kvarCent: lista ? iCent(lista, kvar) : 0 };
}
