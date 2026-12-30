// Det som delas av skrivningarna: öppna bolaget, läsa spelet och spara spelet, och namnets och nyckelns form.
//
// Varje skrivning går i samma ordning: formen, bolagets lås, omläst behörighet, spelet i samma bolag, nyckeln,
// revisionen, raden och sist journalen.
import { type Aktor, type Bolag, type Handling, hittaBolag, kravBehorighet, lasBolagEnsam, type Ratt, skrivJournal } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import type { Spel, Spellage } from '../typer.ts';

export type Spelval = { operatorId: string; gameId: string };
/** pausadAv gäller bara läget paused. I alla andra lägen är den tom. */
export type Andring = { namn?: string; lage?: Exclude<Spellage, 'draft'>; pausadAv?: Spel['pausadAv']; version?: number };
export type Rad = { handling: Handling; detalj: object; requestId: string };

// Formen ---------------------------------------------------------------------------------------------------------

/** Ett annat värde hade gett ett databasfel, och det fäller hela transaktionen. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Styrtecken, rad- och styckebrytare, osynliga formattecken och halva teckenpar. */
const FORBJUDET = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}]/u;
const LANGSTA_NAMN = 100;
/** Det största talet i databasens kolumn för en version. Ett större hade gett ett databasfel. */
export const STORSTA_VERSION = 2_147_483_647;

/** Id:t i gemener, null vid fel form. */
export function tolkaId(varde: unknown): string | null {
  return typeof varde === 'string' && UUID.test(varde) ? varde.toLowerCase() : null;
}

/** Begärans nyckel i gemener. Prövas före all SQL. */
export function kravNyckel(requestId: string): string {
  const nyckel = tolkaId(requestId);
  if (nyckel === null) throw new PubliceringsFel('ogiltigt');
  return nyckel;
}

/** Spelets namn utan blanksteg i ändarna, 1 till 100 tecken. */
export function stadatNamn(varde: unknown): string {
  const namn = typeof varde === 'string' ? varde.trim() : '';
  const langd = [...namn].length;
  if (langd < 1 || langd > LANGSTA_NAMN || FORBJUDET.test(namn)) throw new PubliceringsFel('ogiltigt');
  return namn;
}

// Bolaget --------------------------------------------------------------------------------------------------------

/** Bolagen som oppnaBolag och oppnaAlla har öppnat i varje skrivande transaktion. */
const OPPNADE = new WeakMap<Tx, Set<string>>();

/**
 * Tar bolagets lås i en skrivande transaktion, prövar rätten och ger bolaget. Den som skriver för flera bolag tar först
 * alla lås i id-ordning, med lasBolagEnsam eller oppnaAlla.
 */
export async function oppnaBolag(tx: Tx, aktor: Aktor, operatorId: string, ratt: Ratt): Promise<Bolag> {
  const bolag = tx.lage === 'skriv' ? await lasBolagEnsam(tx, operatorId) : await hittaBolag(tx, { id: operatorId });
  // Prövas också när bolaget saknas: en spelare ska få nekad, inte veta vad som finns.
  await kravBehorighet(tx, aktor, operatorId, ratt);
  if (!bolag) throw new PubliceringsFel('saknas');
  if (tx.lage === 'skriv') markeraOppnat(tx, bolag.id);
  return bolag;
}

/**
 * För en skrivning i flera bolag på en gång: alla lås i id-ordning, och sedan rätten för alla bolag, en gång. Bara Scout
 * har en sådan rätt. Den prövas också när listan är tom, och den räcker för ett avstängt bolag.
 *
 * Har transaktionen redan ett bolags eller ett kontos lås ska den ha alla i listan. Annars inaktuell: ett lås till hade
 * tagits i fel ordning, och två transaktioner hade kunnat vänta på varandra.
 */
export async function oppnaAlla(tx: Tx, aktor: Aktor, operatorIds: readonly string[], ratt: Ratt): Promise<void> {
  // I gemener före sorteringen, annars ger versaler en annan ordning.
  const ids = [...new Set(operatorIds.map((ett) => ett.toLowerCase()))].sort();
  if (ids.length > 0 && (await lasIFelOrdning(tx, ids))) {
    await kravBehorighet(tx, aktor, null, ratt);
    throw new PubliceringsFel('inaktuell');
  }
  const last: string[] = [];
  for (const id of ids) {
    const bolag = await lasBolagEnsam(tx, id);
    if (bolag) last.push(bolag.id);
  }
  await kravBehorighet(tx, aktor, null, ratt);
  for (const id of last) markeraOppnat(tx, id);
}

/** Sant när transaktionen redan har ett bolags eller ett kontos lås (klass 1 och 8) men inte alla bolagen i listan. */
async function lasIFelOrdning(tx: Tx, ids: readonly string[]): Promise<boolean> {
  const { rows } = await tx.query<{ fel: boolean }>(
    `WITH tagna AS (
       SELECT l.classid, l.objid FROM pg_locks l
       WHERE l.locktype = 'advisory' AND l.pid = pg_backend_pid() AND l.granted AND l.objsubid = 2 AND l.classid IN (1::oid, 8::oid)
     )
     SELECT EXISTS (SELECT FROM tagna) AND EXISTS (
       SELECT FROM unnest($1::text[]) AS b(id)
       WHERE NOT EXISTS (SELECT FROM tagna WHERE tagna.classid = 1::oid AND tagna.objid = hashtext(b.id)::oid)
     ) AS fel`,
    [ids],
  );
  return rows[0]!.fel;
}

function markeraOppnat(tx: Tx, id: string): void {
  OPPNADE.set(tx, (OPPNADE.get(tx) ?? new Set()).add(id));
}

// Spelet ---------------------------------------------------------------------------------------------------------

/** Kolumnerna i Spel. adress är tom text bara för ett borttaget spel som saknar nuvarande adress. */
export const SPELKOLUMNER = `g.id, g.operator_id AS "operatorId", g.kind AS spel, g.name AS namn,
  coalesce(a.address, '') AS adress, g.currency AS valuta, g.status AS lage, g.paused_by AS "pausadAv",
  g.current_version AS version, g.revision`;
/** Spelet heter g i frågan och dess nuvarande adress a. FROM står med, för granser.ts vill se ordet före tabellen. */
export const SPELKALLA = `FROM publish.games g
  LEFT JOIN publish.game_addresses a ON a.operator_id = g.operator_id AND a.game_id = g.id AND a.state = 'current'`;

/** Också ett borttaget spel. Ett annat bolags spel, ett okänt och ett id med fel form ger alla null. */
export async function lasSpel(tx: Tx, val: Spelval): Promise<Spel | null> {
  const [operatorId, gameId] = [tolkaId(val.operatorId), tolkaId(val.gameId)];
  if (operatorId === null || gameId === null) return null;
  const { rows } = await tx.query<Spel>(
    `SELECT ${SPELKOLUMNER} ${SPELKALLA} WHERE g.operator_id = $1 AND g.id = $2`,
    [operatorId, gameId],
  );
  return rows[0] ?? null;
}

/** Kastar saknas eller borttaget. */
export async function kravSpel(tx: Tx, val: Spelval): Promise<Spel> {
  const spel = await lasSpel(tx, val);
  if (!spel) throw new PubliceringsFel('saknas');
  if (spel.lage === 'removed') throw new PubliceringsFel('borttaget');
  return spel;
}

export function kravRevision(spel: Spel, expectedRevision: number): void {
  if (spel.revision !== expectedRevision) throw new PubliceringsFel('inaktuell');
}

/**
 * Den enda som ändrar en rad i publish.games: revisionen upp ett, raden i journalen, och spelet som det blev. fore är
 * spelet som det lästes under låset, och revisionen prövas en gång till i satsen. Utan oppnaBolag eller oppnaAlla i samma
 * transaktion är det ett fel i koden.
 */
export async function sparaSpel(tx: Tx, aktor: Aktor, fore: Spel, till: Andring, rad: Rad): Promise<Spel> {
  if (!OPPNADE.get(tx)?.has(fore.operatorId)) throw new PubliceringsFel('lagring');
  const lage = till.lage ?? fore.lage;
  const pausadAv = lage === 'paused' ? (till.pausadAv ?? fore.pausadAv) : null;
  const { rows } = await tx.query(
    `UPDATE publish.games g SET name = $4, status = $5, paused_by = $6, current_version = $7,
       removed_at = CASE WHEN $5::text = 'removed' THEN coalesce(g.removed_at, now()) END, revision = g.revision + 1
     WHERE g.id = $1 AND g.operator_id = $2 AND g.revision = $3 RETURNING g.id`,
    [fore.id, fore.operatorId, fore.revision, till.namn ?? fore.namn, lage, pausadAv, till.version ?? fore.version],
  );
  // Läses om, så att en adress som byttes i samma transaktion kommer med.
  const efter = rows.length === 1 ? await lasSpel(tx, { operatorId: fore.operatorId, gameId: fore.id }) : null;
  if (!efter) throw new PubliceringsFel('inaktuell');
  await skrivJournal(tx, {
    operatorId: fore.operatorId, aktor, slag: 'game', id: fore.id, fore: fore.revision, efter: efter.revision, ...rad,
  });
  return efter;
}

/** För läsningarna som tar Las: ett PubliceringsFel går igenom, allt annat blir lagring. */
export async function medLagringsfel<T>(lasning: () => Promise<T>): Promise<T> {
  try {
    return await lasning();
  } catch (orsak) {
    throw orsak instanceof PubliceringsFel ? orsak : new PubliceringsFel('lagring', { orsak });
  }
}
