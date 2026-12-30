// Bolagslåset, och att skapa, läsa, ändra och byta läge på bolag.
//
// Varje ändring går i samma ordning: bolagets lås, omläst aktör, rätten, revisionen, raden och sist journalen.
import type { Las, Tx } from '@scout/grund-databas';
import { type Aktor, kravOmlast, lasOmAktor, type Ratt, type ScoutAktor } from '@scout/grund-konton';
import { scoutHarRatt } from '@scout/grund-konton/regler';
import { BolagsFel } from './fel.ts';
import { skrivJournal, UUID } from './journal.ts';
import { arBolagsslug } from './slug.ts';
import type { Bolag, Handling } from './typer.ts';

/** Raden heter o i frågan. */
export const BOLAGSKOLUMNER =
  'o.id, o.slug, o.name AS namn, o.status AS lage, o.is_house AS hus, o.default_currency AS valuta, o.revision';

// Låset ----------------------------------------------------------------------------------------------------------

type Laslage = 'delat' | 'ensamt';
/** Låsen som varje transaktion har tagit. Nyckeln är transaktionen, och därunder bolagets id i gemener. */
const TAGNA = new WeakMap<Tx, Map<string, Laslage>>();

/** Klass 1 är bolagens lås. id är i gemener: hashen räknas på texten, så versaler hade gett ett annat lås. */
async function taLas(tx: Tx, id: string, lage: Laslage): Promise<void> {
  const tagna = TAGNA.get(tx) ?? new Map<string, Laslage>();
  const har = tagna.get(id);
  if (har === lage || har === 'ensamt') return;
  // Ensamt efter delat: två som gör det samtidigt väntar på varandra för alltid.
  if (har === 'delat') throw new BolagsFel('lagring');
  await tx.query(`SELECT pg_advisory_xact_lock${lage === 'delat' ? '_shared' : ''}(1, hashtext($1))`, [id]);
  TAGNA.set(tx, tagna.set(id, lage));
}

/** I en läsande transaktion hade raden kommit ur en bild från före väntan. */
function kravSkrivande(tx: Tx): void {
  if (tx.lage !== 'skriv') throw new BolagsFel('lagring');
}

/** Låset hålls till commit. Raden läses i en egen fråga efteråt: i samma fråga hade den lästs före väntan. */
export async function lasBolagEnsam(tx: Tx, operatorId: string): Promise<Bolag | null> {
  kravSkrivande(tx);
  const id = tolkaId(operatorId);
  if (id === null) return null;
  await taLas(tx, id, 'ensamt');
  return hittaBolag(tx, { id });
}

/** Sorterar själv, så att två anrop aldrig låser i olika ordning. */
export async function lasBolagDelat(tx: Tx, operatorIds: readonly string[]): Promise<readonly Bolag[]> {
  kravSkrivande(tx);
  const ids = giltigaId(operatorIds).sort();
  for (const id of ids) await taLas(tx, id, 'delat');
  const bolag = await lasBolag(tx, ids);
  return ids.flatMap((id) => bolag.get(id) ?? []);
}

// Läsningen ------------------------------------------------------------------------------------------------------

/** Tar inget bevis: namn, adress och läge på ett bolag är inte hemligt. Ger också avstängda och borttagna bolag. */
export async function hittaBolag(db: Las, sok: { id: string } | { slug: string } | { hus: true }): Promise<Bolag | null> {
  const [villkor, varde] = 'id' in sok
    ? ['o.id = $1', tolkaId(sok.id)]
    : 'slug' in sok ? ['o.slug = $1', arBolagsslug(sok.slug) ? sok.slug : null] : ['o.is_house = $1', sok.hus];
  if (varde === null) return null;
  const { rows } = await db.query<Bolag>(`SELECT ${BOLAGSKOLUMNER} FROM identity.operators o WHERE ${villkor}`, [varde]);
  return rows[0] ?? null;
}

/** Nyckeln är bolagets id i gemener. Ett okänt id saknas i svaret. */
export async function lasBolag(db: Las, ids: readonly string[]): Promise<ReadonlyMap<string, Bolag>> {
  const { rows } = await db.query<Bolag>(
    `SELECT ${BOLAGSKOLUMNER} FROM identity.operators o WHERE o.id = ANY($1::uuid[])`,
    [giltigaId(ids)],
  );
  return new Map(rows.map((bolag) => [bolag.id, bolag]));
}

/** Scouts eget bolag först, sedan i namnordning. Borttagna bolag står inte med. */
export async function lasBolagen(db: Las, aktor: ScoutAktor): Promise<readonly Bolag[]> {
  kravScout(db, aktor, 'bolag.lasa');
  const { rows } = await db.query<Bolag>(
    `SELECT ${BOLAGSKOLUMNER} FROM identity.operators o WHERE o.status <> 'removed'
     ORDER BY o.is_house DESC, lower(o.name), o.id`,
  );
  return rows;
}

// Ändringarna ----------------------------------------------------------------------------------------------------

/** Adressen är upptagen också när bolaget som har den är borttaget. */
export async function skapaBolag(
  tx: Tx,
  aktor: ScoutAktor,
  u: { slug: string; namn: string; valuta: string; requestId: string },
): Promise<Bolag> {
  const namn = stadatNamn(u.namn);
  if (!arBolagsslug(u.slug) || !/^[A-Z]{3}$/.test(u.valuta)) throw new BolagsFel('ogiltigt');
  await lasOmAktor(tx, aktor);
  kravScout(tx, aktor, 'bolag.skapa');
  const { rows } = await tx.query<Bolag>(
    `INSERT INTO identity.operators AS o (slug, name, default_currency) VALUES ($1, $2, $3)
     ON CONFLICT ON CONSTRAINT operators_slug_key DO NOTHING RETURNING ${BOLAGSKOLUMNER}`,
    [u.slug, namn, u.valuta],
  );
  const [bolag] = rows;
  if (!bolag) throw new BolagsFel('adress_upptagen');
  await skrivRad(tx, aktor, null, bolag, {
    handling: 'operator.created', detalj: { slug: bolag.slug, namn, valuta: bolag.valuta }, requestId: u.requestId,
  });
  return bolag;
}

/** Samma namn en gång till ändrar inget och ger ingen rad i journalen. */
export async function andraBolag(
  tx: Tx,
  aktor: ScoutAktor,
  u: { operatorId: string; namn: string; expectedRevision: number; requestId: string },
): Promise<Bolag> {
  const namn = stadatNamn(u.namn);
  const fore = await oppnaBolag(tx, aktor, u, 'bolag.andra');
  if (fore.namn === namn) return fore;
  return sparaBolag(tx, aktor, fore, { namn }, {
    handling: 'operator.updated', detalj: { namn: { fran: fore.namn, till: namn } }, requestId: u.requestId,
  });
}

/** Samma läge en gång till ändrar inget och ger ingen rad i journalen. */
export async function sattBolagslage(
  tx: Tx,
  aktor: ScoutAktor,
  u: { operatorId: string; lage: 'active' | 'suspended'; expectedRevision: number; requestId: string },
): Promise<Bolag> {
  // Värdet kan komma ur en kropp. removed sätts bara av taBortBolag.
  if (u.lage !== 'active' && u.lage !== 'suspended') throw new BolagsFel('ogiltigt');
  const fore = await oppnaBolag(tx, aktor, u, 'bolag.lage');
  if (fore.hus) throw new BolagsFel('nekad');
  if (fore.lage === u.lage) return fore;
  return sparaBolag(tx, aktor, fore, { lage: u.lage }, {
    handling: u.lage === 'active' ? 'operator.activated' : 'operator.suspended', detalj: {}, requestId: u.requestId,
  });
}

/** Styrtecken, rad- och styckebrytare, osynliga formattecken och halva teckenpar. */
const FORBJUDET = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}]/u;

function stadatNamn(varde: unknown): string {
  const namn = typeof varde === 'string' ? varde.trim() : '';
  const langd = [...namn].length;
  if (langd < 1 || langd > 120 || FORBJUDET.test(namn)) throw new BolagsFel('ogiltigt');
  return namn;
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Ett uuid i gemener, annars null. Databasens eget fel hade fällt hela transaktionen. */
export function tolkaId(varde: string): string | null {
  return typeof varde === 'string' && UUID.test(varde) ? varde.toLowerCase() : null;
}

const giltigaId = (ids: readonly string[]): string[] => [...new Set(ids.flatMap((id) => tolkaId(id) ?? []))];

/** Kastar lagring om bolagets lås inte är taget i just den här transaktionen. ensamt nöjer sig inte med det delade. */
export function kravBolagslas(tx: Tx, operatorId: string, ensamt = false): void {
  const har = TAGNA.get(tx)?.get(tolkaId(operatorId) ?? '');
  if (har === undefined || (ensamt && har !== 'ensamt')) throw new BolagsFel('lagring');
}

/** kravOmlast och scoutHarRatt. Alla utom Scout är nekad. */
export function kravScout(db: Tx | Las, aktor: Aktor, ratt: Ratt): void {
  kravOmlast(db, aktor);
  if (aktor.slag !== 'scout' || !scoutHarRatt(aktor.roll, aktor.vy, ratt)) throw new BolagsFel('nekad');
}

/** Bolagets lås, omläst aktör, rätten och revisionen, i den ordningen. Ger raden som den står under låset. */
export async function oppnaBolag(
  tx: Tx,
  aktor: ScoutAktor,
  u: { operatorId: string; expectedRevision: number },
  ratt: Ratt,
): Promise<Bolag> {
  const bolag = await lasBolagEnsam(tx, u.operatorId);
  await lasOmAktor(tx, aktor);
  kravScout(tx, aktor, ratt);
  if (!bolag) throw new BolagsFel('saknas');
  if (bolag.lage === 'removed') throw new BolagsFel('borttaget');
  if (bolag.revision !== u.expectedRevision) throw new BolagsFel('inaktuell');
  return bolag;
}

type Bolagsrad = { handling: Handling; detalj: object; requestId: string };

/** Skriver raden och journalen. fore är raden ur oppnaBolag, och revisionen prövas en gång till i satsen. */
export async function sparaBolag(
  tx: Tx,
  aktor: ScoutAktor,
  fore: Bolag,
  till: { namn?: string; lage?: Bolag['lage'] },
  rad: Bolagsrad,
): Promise<Bolag> {
  kravBolagslas(tx, fore.id, true);
  const { rows } = await tx.query<Bolag>(
    `UPDATE identity.operators o SET name = $3, status = $4, revision = o.revision + 1
     WHERE o.id = $1 AND o.revision = $2 RETURNING ${BOLAGSKOLUMNER}`,
    [fore.id, fore.revision, till.namn ?? fore.namn, till.lage ?? fore.lage],
  );
  const [bolag] = rows;
  if (!bolag) throw new BolagsFel('inaktuell');
  await skrivRad(tx, aktor, fore, bolag, rad);
  return bolag;
}

const skrivRad = (tx: Tx, aktor: ScoutAktor, fore: Bolag | null, efter: Bolag, rad: Bolagsrad): Promise<void> =>
  skrivJournal(tx, {
    operatorId: efter.id, aktor, slag: 'operator', id: efter.id, fore: fore?.revision ?? null, efter: efter.revision, ...rad,
  });
