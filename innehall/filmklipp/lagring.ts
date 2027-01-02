// Filmklippen, filmdealerns versioner, tagningarna och deras snitt i databasen. Bara för servern. Klippen och versionerna är
// rollen studios, utom lasScenklipp som är rollen webbs. Vid dörrarna för tagningarna och klippen ur dem står rollen.
import { randomUUID } from 'node:crypto';
import { kanoniskJson, type Las, SakertFel, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { RADERAD_DEALER } from '@scout/innehall-personer/kontroll';
import { lasPersoner, taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
import type { Kallhand } from '@scout/innehall-rorelser/format';
import { sparadKallhand } from '@scout/innehall-rorelser/paket/delning';
import { BORDETS_TIDER, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Granskning, Kartklipp, Klippmal, Klippuppgift, Klippval, Kortbrist, Uppgift } from '@scout/innehall-rorelsescheman/format';
import { arStamning } from '@scout/innehall-rorelsescheman/kontroll';
import { lasKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { provaUrvalet, type Urval, type Urvalsklipp, urvalet } from '@scout/innehall-rorelsescheman/urval';
import type { Filmklipp, Scenklipp } from './format.ts';
import { framraknade, sammaKort, type Spelarkort } from './framrakning.ts';
import { kapgeneration } from './generation.ts';
import { framraknatId, klippId } from './klippid.ts';
import { provaBilden, provaKlipp } from './kontroll.ts';
import { provaSnitt, provaTagning, type Snitt, type Tagningsuppgift } from './tagning.ts';
import { somUppgift } from './uppgift.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const FALTEN = `c.action, c.seat, c.hand, c.card, c.direction, c.source_hand, c.start_anchor, c.start_anchor_version, c.end_anchor,
    c.end_anchor_version, c.frames, c.fps, c.camera, c.table_shape, c.rights`;
/** Databasen ser inte att ett klipps beställning gäller en annan dealer, så det prövas här. Ett klipp utan beställning går igenom. */
const DEALERNS = 'c.dealer_id = $1 AND (c.order_id IS NULL OR o.dealer_id = c.dealer_id)';
/** Klippet är kvar: inte spärrat, och varken raderat av ägaren eller tillbakadraget. */
const KVAR = `c.rights <> 'blocked' AND NOT EXISTS (
      SELECT FROM studio.clip_choices v WHERE v.clip_id = c.id AND v.dealer_id = c.dealer_id AND num_nonnulls(v.withdrawn_at, v.removed_at) > 0
    )`;
/** Klippet går att använda: kvar, och inte underkänt. */
const ANVANDBART = `c.review <> 'rejected' AND ${KVAR}`;
type Klipprad = {
  action: string; seat: Filmklipp['plats']; hand: Filmklipp['hand']; card: number | null; direction: Filmklipp['riktning'];
  source_hand: Kallhand | null; start_anchor: string; start_anchor_version: string; end_anchor: string; end_anchor_version: string;
  frames: number; fps: number; camera: string; table_shape: string; rights: Filmklipp['rattighet'];
};
/** Källhanden saknas när raden inte har någon, som i formatet. */
const kallhanden = ({ source_hand: franHand }: Pick<Klipprad, 'source_hand'>): Pick<Filmklipp, 'franHand'> => (franHand === null ? {} : { franHand });
const uppgiften = (rad: Klipprad): Klippuppgift => somUppgift({
  handling: rad.action, plats: rad.seat, hand: rad.hand, ...kallhanden(rad), kort: rad.card, riktning: rad.direction,
  fran: { namn: rad.start_anchor, version: rad.start_anchor_version }, till: { namn: rad.end_anchor, version: rad.end_anchor_version },
  rutor: rad.frames, bilderPerSekund: rad.fps, kamera: rad.camera, bordsform: rad.table_shape, rattighet: rad.rights,
});

/**
 * Det som klippet är gjort för, filmfilens SHA-256, om klippet är underkänt och om det kan spelas: varken underkänt eller något som
 * aldrig kan stå i versionen. Null när klippet saknas, hör till en annan dealer eller har en beställning som gäller en annan dealer.
 */
export async function lasFilmuppgift(
  db: Las, { id, dealerId }: { readonly id: string; readonly dealerId: string },
): Promise<{ readonly uppgift: Klippuppgift; readonly avtryck: string; readonly underkant: boolean; readonly kanSpelas: boolean } | null> {
  if (!UUID.test(id) || !UUID.test(dealerId)) return null;
  const { rows: [rad] } = await db.query<Klipprad & { sha256: string; underkant: boolean }>(
    `SELECT ${FALTEN}, f.sha256, c.review = 'rejected' AS underkant
    FROM studio.film_clips c JOIN studio.assets f ON f.id = c.film_asset_id LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND c.id = $2`,
    [dealerId, id],
  );
  if (!rad) return null;
  return { avtryck: rad.sha256, uppgift: uppgiften(rad), underkant: rad.underkant, kanSpelas: !rad.underkant && kanSta(rad, await lasUnderversionen(db, dealerId)) };
}

/** Filmdealrarna i bruk, efter namn. En docka och en pensionerad dealer är inte med. */
export async function lasFilmdealers(db: Las): Promise<readonly { readonly id: string; readonly namn: string }[]> {
  const { rows } = await db.query<{ id: string; namn: string }>(
    "SELECT id, label AS namn FROM studio.dealers WHERE kind = 'film' AND status <> 'retired' ORDER BY label, id",
  );
  return rows;
}

/**
 * Det som en dealers klipp är gjorda för, i en fast ordning. Bara klipp som går att använda: inte underkända eller spärrade, och
 * inte dem som ägaren har raderat eller som är tillbakadragna. Ett klipp som väntar på granskning är med.
 */
export async function lasDealernsFilmer(db: Las, dealerId: string): Promise<readonly Klippuppgift[]> {
  if (!UUID.test(dealerId)) return [];
  const { rows } = await db.query<Klipprad>(
    `SELECT ${FALTEN} FROM studio.film_clips c LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND ${ANVANDBART} ORDER BY c.id`,
    [dealerId],
  );
  return rows.map(uppgiften);
}

// Tagningarna och snitten ------------------------------------------------------------------------------------------------
//
// Den som anropar äger transaktionen och rullar tillbaka allt vid ett fel. Felen är ogiltigt, saknas och inaktuell, utan värden.
// En tagning, en stillbild och en version av snitten ändras aldrig. Filerna kan visa ett ansikte och är alltid privata.

export type Tagning = Tagningsuppgift & {
  readonly id: string;
  readonly dealerId: string;
  /** Null för en uppladdad film. */
  readonly bestallningId: string | null;
  readonly original: string;
  /** Dockans film. */
  readonly bearbetad: string | null;
  readonly skapad: Date;
  readonly borttagen: Date | null;
};
export type Stillbild = { readonly ruta: number; readonly filId: string };
export type Snittversion = { readonly version: number; readonly snitt: Snitt; readonly skapad: Date };

/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;
const heltal = (v: unknown, minst: number): boolean => Number.isInteger(v) && (v as number) >= minst && (v as number) <= STORST;
/** I gemener, som i databasen. Registret godtar inget annat. */
const arId = (v: unknown): boolean => typeof v === 'string' && UUID.test(v) && v === v.toLowerCase();
/** Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen. */
function krav(duger: boolean): void {
  if (!duger) throw new SakertFel('ogiltigt', 422);
}

/** Databasens eget fel kan bära hela raden. Det byts mot ett utan värden. Svaret är hur många rader som kom in. */
async function skriv(tx: Tx, sql: string, varden: readonly unknown[]): Promise<number> {
  try {
    return (await tx.query(sql, varden)).rows.length;
  } catch (fel) {
    throw saktDatabasfel(fel);
  }
}
/** Som `skriv`. Svaret är om alla rader kom in. */
const laggTill = async (tx: Tx, sql: string, varden: readonly unknown[], antal = 1): Promise<boolean> => (await skriv(tx, sql, varden)) === antal;

type Dealerrad = { person: string | null; slag: string };

/**
 * Personens lås, om dealern har en, och sedan dealerns. Båda delat, så att flera kan spara medan raderingen och den som tar
 * bort tagningen väntar. Den som tar bort en tagning, och den som skriver eller godkänner en version, tar dealerns ensamt. Ger
 * dealerns person.
 */
async function taDealernsLas(tx: Tx, dealerId: string, lage: 'ensamt' | 'delat' = 'delat'): Promise<string | null> {
  const las = async (): Promise<Dealerrad> => {
    const { rows: [rad] } = await tx.query<Dealerrad>('SELECT person_id AS person, kind AS slag FROM studio.dealers WHERE id = $1', [dealerId]);
    if (!rad) throw new SakertFel('saknas', 404);
    return rad;
  };
  const { person, slag } = await las();
  krav(slag === 'film');
  if (person !== null) await taPersonlas(tx, person, 'delat');
  await taDealerlas(tx, dealerId, lage);
  // Dealern fick sin person under väntan, och den är inte låst.
  if ((await las()).person !== person) throw new SakertFel('inaktuell', 409);
  return person;
}

/** Filerna ska finnas, vara privata och ha dealerns person. De är låsta till transaktionens slut. */
async function lasTagningsfiler(tx: Tx, person: string | null, filer: readonly string[]): Promise<void> {
  const lasta = await lasFilerForPekare(tx, filer.map((id) => ({ id, slag: 'filmklipp' as const })));
  krav(lasta.every(({ store, personId }) => store === 'blob' && personId === person));
}

/** Låser tagningens dealer och läser sedan tagningen. En okänd eller borttagen tagning ger saknas. */
async function taTagningen(tx: Tx, id: string): Promise<{ dealerId: string; person: string | null; rutor: number }> {
  // Dealern är fast, men tagningen kan ha tagits bort under väntan.
  const { rows: [fore] } = await tx.query<{ dealer: string }>('SELECT dealer_id AS dealer FROM studio.film_takes WHERE id = $1', [id]);
  if (!fore) throw new SakertFel('saknas', 404);
  const person = await taDealernsLas(tx, fore.dealer, 'delat');
  const { rows: [rad] } = await tx.query<{ rutor: number }>('SELECT frames AS rutor FROM studio.film_takes WHERE id = $1 AND removed_at IS NULL', [id]);
  if (!rad) throw new SakertFel('saknas', 404);
  return { dealerId: fore.dealer, person, rutor: rad.rutor };
}

const TAGNINGEN = `SELECT id, dealer_id, order_id, original_asset_id, processed_asset_id, method, quality, camera, table_shape, frames, fps,
    width, height, cards, measured, created_at, removed_at FROM studio.film_takes`;
type Tagningsrad = {
  id: string; dealer_id: string; order_id: string | null; original_asset_id: string; processed_asset_id: string | null;
  method: Tagning['metod']; quality: Tagning['kvalitet']; camera: string; table_shape: string; frames: number; fps: number;
  width: number; height: number; cards: Tagning['kort']; measured: Tagning['gront']; created_at: Date; removed_at: Date | null;
};
const somTagning = (rad: Tagningsrad): Tagning => ({
  id: rad.id, dealerId: rad.dealer_id, bestallningId: rad.order_id, original: rad.original_asset_id, bearbetad: rad.processed_asset_id,
  metod: rad.method, kvalitet: rad.quality, kamera: rad.camera, bordsform: rad.table_shape, rutor: rad.frames, bilderPerSekund: rad.fps,
  bild: { bredd: rad.width, hojd: rad.height }, kort: rad.cards, gront: rad.measured, skapad: rad.created_at, borttagen: rad.removed_at,
});

/**
 * Sparar en tagning, som rollen dealerworker. Samma film och uppgift en gång till ger `fanns` och samma id. Står något annat i
 * den sparade tagningen, som en annan dealer, blir det inaktuell. En okänd dealer, en beställning för en annan dealer, en fil som
 * är borta och en film vars tagning är borttagen ger saknas. En fil som är publik eller har en annan person ger ogiltigt.
 * `av` är kontot som laddade upp eller beställde.
 */
export async function sparaTagning(tx: Tx, ny: {
  dealerId: string; bestallningId: string | null; original: string; bearbetad: string | null; uppgift: Tagningsuppgift; av: string;
}): Promise<{ readonly id: string; readonly utfall: 'ny' | 'fanns' }> {
  const { dealerId, bestallningId, original, bearbetad, uppgift, av } = ny;
  const filer = [original, ...(bearbetad === null ? [] : [bearbetad])];
  krav([dealerId, av, ...filer, ...(bestallningId === null ? [] : [bestallningId])].every(arId) && original !== bearbetad);
  krav(provaTagning(uppgift).length === 0);
  const person = await taDealernsLas(tx, dealerId, 'delat');
  const sparad = async (): Promise<{ id: string; utfall: 'fanns' } | null> => {
    const { rows: [rad] } = await tx.query<Tagningsrad>(`${TAGNINGEN} WHERE original_asset_id = $1`, [original]);
    if (!rad) return null;
    const { id, skapad: _skapad, borttagen, ...resten } = somTagning(rad);
    if (kanoniskJson(resten) !== kanoniskJson({ dealerId, bestallningId, original, bearbetad, ...uppgift })) throw new SakertFel('inaktuell', 409);
    if (borttagen) throw new SakertFel('saknas', 404);
    return { id, utfall: 'fanns' };
  };
  const fanns = await sparad();
  if (fanns) return fanns;
  if (bestallningId !== null) {
    const { rows } = await tx.query('SELECT FROM studio.orders WHERE id = $1 AND dealer_id = $2', [bestallningId, dealerId]);
    if (rows.length === 0) throw new SakertFel('saknas', 404);
  }
  await lasTagningsfiler(tx, person, filer);
  const { metod, kvalitet, kamera, bordsform, rutor, bilderPerSekund, bild, kort, gront } = uppgift;
  const id = randomUUID();
  const kom = await laggTill(
    tx,
    `INSERT INTO studio.film_takes (id, dealer_id, order_id, original_asset_id, processed_asset_id, method, quality, camera, table_shape,
      frames, fps, width, height, cards, measured, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) ON CONFLICT DO NOTHING RETURNING id`,
    [id, dealerId, bestallningId, original, bearbetad, metod, kvalitet, kamera, bordsform, rutor, bilderPerSekund, bild.bredd, bild.hojd,
      kort, gront === null ? null : JSON.stringify(gront), av],
  );
  if (kom) return { id, utfall: 'ny' };
  // Någon sparade samma film under väntan.
  const nu = await sparad();
  if (!nu) throw new SakertFel('inaktuell', 409);
  return nu;
}

/**
 * Lägger till stillbilder runt snitten, som rollen dealerworker. Samma ruta och fil en gång till ändrar inget, och en annan fil på
 * samma ruta ger inaktuell. En ruta som inte finns i filmen, och samma ruta två gånger, ger ogiltigt.
 */
export async function sparaStillbilder(tx: Tx, val: { tagningId: string; bilder: readonly Stillbild[] }): Promise<void> {
  const { tagningId, bilder } = val;
  krav(arId(tagningId) && bilder.every(({ ruta, filId }) => heltal(ruta, 0) && arId(filId)));
  krav(new Set(bilder.map(({ ruta }) => ruta)).size === bilder.length);
  const { dealerId, person, rutor } = await taTagningen(tx, tagningId);
  krav(bilder.every(({ ruta }) => ruta < rutor));
  await lasTagningsfiler(tx, person, bilder.map(({ filId }) => filId));
  // Databasen låser varje rads fil. Alla tar dem i samma ordning, så att två som sparar samma filer inte väntar på varandra.
  const kom = await laggTill(
    tx,
    `INSERT INTO studio.film_take_stills (take_id, dealer_id, frame, asset_id)
    SELECT $1, $2, b.ruta, b.fil FROM unnest($3::integer[], $4::uuid[]) AS b (ruta, fil) ORDER BY hashtext(b.fil::text)
    ON CONFLICT DO NOTHING RETURNING frame`,
    [tagningId, dealerId, bilder.map(({ ruta }) => ruta), bilder.map(({ filId }) => filId)],
    bilder.length,
  );
  if (kom) return;
  const sparade = new Map((await lasStillbilder(tx, tagningId)).map(({ ruta, filId }) => [ruta, filId]));
  if (!bilder.every(({ ruta, filId }) => sparade.get(ruta) === filId)) throw new SakertFel('inaktuell', 409);
}

/**
 * Sparar en ny version av snitten, som rollen studio eller dealerworker. `version` är den som läsaren såg, plus ett: 1 för den
 * första. Hann någon före, eller är numret något annat, blir det inaktuell. Ett snitt som inte håller i tagningen ger ogiltigt.
 */
export async function sparaSnitt(tx: Tx, ny: { tagningId: string; version: number; snitt: Snitt; av: string }): Promise<void> {
  const { tagningId, version, snitt, av } = ny;
  krav(arId(tagningId) && arId(av) && heltal(version, 1));
  const { dealerId, rutor } = await taTagningen(tx, tagningId);
  krav(provaSnitt(snitt, { rutor }).length === 0);
  const { rows: [senast] } = await tx.query<{ version: number }>(
    'SELECT coalesce(max(version), 0) AS version FROM studio.film_take_cuts WHERE take_id = $1', [tagningId],
  );
  // Nyckeln nekar den andra av två som sparar samtidigt. Den väntar tills den första är sparad, och får då ingen rad.
  const kom = version === senast!.version + 1 && await laggTill(
    tx,
    'INSERT INTO studio.film_take_cuts (take_id, dealer_id, version, cuts, created_by) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING version',
    [tagningId, dealerId, version, JSON.stringify(snitt), av],
  );
  if (!kom) throw new SakertFel('inaktuell', 409);
}

// Läsningen, som rollen studio eller dealerworker. En borttagen tagning går att läsa, och då säger `borttagen` när.

/** Dealerns tagningar, den nyaste först. */
export async function lasTagningar(db: Las, dealerId: string): Promise<readonly Tagning[]> {
  if (!UUID.test(dealerId)) return [];
  return (await db.query<Tagningsrad>(`${TAGNINGEN} WHERE dealer_id = $1 ORDER BY created_at DESC, id`, [dealerId])).rows.map(somTagning);
}

/** Null när tagningen saknas eller hör till en annan dealer. */
export async function lasTagning(db: Las, { id, dealerId }: { id: string; dealerId: string }): Promise<Tagning | null> {
  if (!UUID.test(id) || !UUID.test(dealerId)) return null;
  const { rows: [rad] } = await db.query<Tagningsrad>(`${TAGNINGEN} WHERE id = $1 AND dealer_id = $2`, [id, dealerId]);
  return rad ? somTagning(rad) : null;
}

/** Tagningens stillbilder, i filmens ordning. */
export async function lasStillbilder(db: Las, tagningId: string): Promise<readonly Stillbild[]> {
  if (!UUID.test(tagningId)) return [];
  const { rows } = await db.query<{ ruta: number; filId: string }>(
    'SELECT frame AS ruta, asset_id AS "filId" FROM studio.film_take_stills WHERE take_id = $1 ORDER BY frame', [tagningId],
  );
  return rows;
}

/** Den senaste versionen om ingen anges, och null när den saknas. En version som inte längre håller i formatet ger ogiltigt. */
export async function lasSnitt(db: Las, { tagningId, version }: { tagningId: string; version?: number }): Promise<Snittversion | null> {
  if (!UUID.test(tagningId) || (version !== undefined && !heltal(version, 1))) return null;
  const { rows: [rad] } = await db.query<Snittversion & { rutor: number }>(
    `SELECT s.version, s.cuts AS snitt, s.created_at AS skapad, t.frames AS rutor
    FROM studio.film_take_cuts s JOIN studio.film_takes t ON t.id = s.take_id
    WHERE s.take_id = $1 AND ($2::integer IS NULL OR s.version = $2) ORDER BY s.version DESC LIMIT 1`,
    [tagningId, version ?? null],
  );
  if (!rad) return null;
  const { rutor, ...sparad } = rad;
  krav(provaSnitt(sparad.snitt, { rutor }).length === 0);
  return sparad;
}

/**
 * Tagningen som en film redan har blivit, hos vilken dealer som helst: den som frågar jämför dealern. Också en borttagen tagning
 * svarar, för filmen får aldrig en till. Null när filmen inte är läst.
 */
export async function lasTagningForFilm(db: Las, original: string): Promise<{ readonly id: string; readonly dealerId: string } | null> {
  if (!UUID.test(original)) return null;
  const { rows: [rad] } = await db.query<{ id: string; dealerId: string }>(
    'SELECT id, dealer_id AS "dealerId" FROM studio.film_takes WHERE original_asset_id = $1', [original],
  );
  return rad ?? null;
}

/** Id:t på den verkliga person som dealern är. Null utan en person, och för en dealer som inte finns. Ett ja prövas för sig. */
export async function lasDealerperson(db: Las, dealerId: string): Promise<string | null> {
  if (!UUID.test(dealerId)) return null;
  const { rows: [rad] } = await db.query<{ person: string | null }>('SELECT person_id AS person FROM studio.dealers WHERE id = $1', [dealerId]);
  return rad?.person ?? null;
}

// Filmdealerns versioner -------------------------------------------------------------------------------------------------
//
// En version är klippen som hör ihop, och schemat de är gjorda för. Klipp och versioner går bara att lägga till. Bara
// rättigheten och granskningen ändras efteråt. Den som anropar rullar tillbaka allt vid ett fel.

/** Ett klipp ur en godkänd version, med det som bordet behöver för att spela det. `dealer` är dealerns id. */
export type Dealerklipp = Pick<
  Filmklipp,
  | 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rutor' | 'bilderPerSekund' | 'bild' | 'utsnitt'
  | 'genomskinlighet' | 'handbyte' | 'slappruta'
> & {
  readonly dealer: string;
  /** Sökvägar i det publika lagret. `film` är filmen och `spar` kortspåret, en fil med ett `Kortspar`. */
  readonly film: string;
  readonly spar: string | null;
};
/** `film` och `spar` är filer i studio.assets. */
type Klippmedfiler = { readonly klipp: Filmklipp; readonly film: string; readonly spar: string | null };

/** Det i ett klipp som aldrig ändras. */
const KLIPPET = [
  'id', 'action', 'seat', 'hand', 'card', 'direction', 'start_anchor', 'start_anchor_version', 'end_anchor', 'end_anchor_version',
  'first_frame', 'last_frame', 'motion_id', 'motion_version', 'motion_first_frame', 'motion_last_frame', 'handover_frame', 'method',
  'quality', 'derived_clip_id', 'derived_by', 'release_frame', 'frames', 'fps', 'camera', 'table_shape', 'crop', 'transparency',
  'generation', 'film_asset_id', 'track_asset_id', 'source_hand',
] as const;
const kolumnerna = (tabell: string, namn: readonly string[] = KLIPPET): string => namn.map((kolumn) => `${tabell}.${kolumn}`).join(', ');
type Fastrad = Omit<Klipprad, 'rights'> & {
  id: string; first_frame: number | null; last_frame: number | null;
  motion_id: string | null; motion_version: number | null; motion_first_frame: number | null; motion_last_frame: number | null;
  handover_frame: number | null; method: Filmklipp['metod']; quality: Filmklipp['kvalitet'];
  derived_clip_id: string | null; derived_by: 'flyttat-kort' | 'baklanges' | null; release_frame: number | null;
  crop: Pick<Filmklipp, 'bild' | 'utsnitt'>; transparency: Filmklipp['genomskinlighet']; generation: string;
  film_asset_id: string; track_asset_id: string | null;
};
type Helrad = Fastrad & { dealer_id: string; rights: Filmklipp['rattighet']; review: Filmklipp['granskning'] };

const somRad = ({ klipp, film, spar }: Klippmedfiler): Fastrad => ({
  id: klipp.id, action: klipp.handling, seat: klipp.plats, hand: klipp.hand, card: klipp.kort, direction: klipp.riktning,
  start_anchor: klipp.fran.namn, start_anchor_version: klipp.fran.version, end_anchor: klipp.till.namn, end_anchor_version: klipp.till.version,
  first_frame: klipp.tagning?.forsta ?? null, last_frame: klipp.tagning?.sista ?? null,
  motion_id: klipp.rorelse?.id ?? null, motion_version: klipp.rorelse?.version ?? null,
  motion_first_frame: klipp.rorelse?.forsta ?? null, motion_last_frame: klipp.rorelse?.sista ?? null,
  handover_frame: klipp.handbyte, method: klipp.metod, quality: klipp.kvalitet,
  derived_clip_id: klipp.gjordUr?.klipp ?? null, derived_by: klipp.gjordUr?.satt ?? null, release_frame: klipp.slappruta,
  frames: klipp.rutor, fps: klipp.bilderPerSekund, camera: klipp.kamera, table_shape: klipp.bordsform,
  crop: { bild: klipp.bild, utsnitt: klipp.utsnitt }, transparency: klipp.genomskinlighet, generation: klipp.generation,
  film_asset_id: film, track_asset_id: spar, source_hand: sparadKallhand(klipp),
});
/** Databasen håller ihop rutorna i tagningen, rörelsens fyra fält och ursprungets två: de finns alla eller inget. */
const somKlipp = (rad: Helrad): Filmklipp => ({
  id: rad.id, dealer: rad.dealer_id, handling: rad.action, plats: rad.seat, hand: rad.hand, ...kallhanden(rad), kort: rad.card, riktning: rad.direction,
  fran: { namn: rad.start_anchor, version: rad.start_anchor_version }, till: { namn: rad.end_anchor, version: rad.end_anchor_version },
  tagning: rad.first_frame === null ? null : { forsta: rad.first_frame, sista: rad.last_frame! },
  rorelse: rad.motion_id === null ? null
    : { id: rad.motion_id, version: rad.motion_version!, forsta: rad.motion_first_frame!, sista: rad.motion_last_frame! },
  handbyte: rad.handover_frame, slappruta: rad.release_frame, metod: rad.method, kvalitet: rad.quality,
  gjordUr: rad.derived_clip_id === null ? null : { klipp: rad.derived_clip_id, satt: rad.derived_by! },
  rutor: rad.frames, bilderPerSekund: rad.fps, bild: rad.crop.bild, utsnitt: rad.crop.utsnitt, genomskinlighet: rad.transparency,
  generation: rad.generation, kamera: rad.camera, bordsform: rad.table_shape, rattighet: rad.rights, granskning: rad.review,
});

/** Samma klipp i samma ordning, utan det som får ändras efteråt. */
function sammaKlipp(sparade: readonly Fastrad[], nya: readonly Klippmedfiler[]): boolean {
  const fast = (rad: Fastrad): string => kanoniskJson(Object.fromEntries(KLIPPET.map((kolumn) => [kolumn, rad[kolumn]])));
  return sparade.length === nya.length && nya.every((klipp, nr) => fast(sparade[nr]!) === fast(somRad(klipp)));
}

/** Det som en version säger om ett klipp, i databasens ord. */
type Versionsrad = {
  clip_id: string; choice: Klippval; frequency: 'sallan' | 'ibland' | 'ofta' | null; steerable: boolean; suffix: string | null;
  description: string | null; mood: string | null; calm: boolean;
};
const VALETS = 'clip_id, choice, frequency, steerable, suffix, description, mood, calm';
type Versionshuvud = { camera: string; table_shape: string; schedule_id: string; schedule_version: number };

/** Lägger in versionen med sina klipp, i ordning. Den väntar på granskning om ingen har godkänt den. */
async function laggInVersion(
  tx: Tx, dealerId: string, version: number, huvud: Versionshuvud, rader: readonly Versionsrad[], godkandAv: string | null,
): Promise<void> {
  await laggTill(
    tx,
    `INSERT INTO studio.film_dealer_versions (dealer_id, version, table_shape, camera, schedule_id, schedule_version, review, reviewed_by, reviewed_at)
    VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7::uuid IS NULL THEN 'pending' ELSE 'approved' END, $7, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END)
    RETURNING version`,
    [dealerId, version, huvud.table_shape, huvud.camera, huvud.schedule_id, huvud.schedule_version, godkandAv],
  );
  await laggTill(
    tx,
    `INSERT INTO studio.film_dealer_clips (dealer_id, dealer_version, position, ${VALETS})
    SELECT $1, $2, position, ${VALETS} FROM jsonb_populate_recordset(NULL::studio.film_dealer_clips, $3::jsonb) RETURNING position`,
    [dealerId, version, JSON.stringify(rader.map((rad, position) => ({ ...rad, position })))], rader.length,
  );
}

/**
 * Sparar en version av filmdealern med sina klipp, i ordning och alla som förval. Den väntar alltid på granskning. Filmerna och
 * kortspåren är registrerade i det publika lagret. Samma innehåll en gång till ger `fanns`, också när versionen är granskad
 * eller en fil är borta. Annat innehåll på samma version, eller på ett klipp som redan finns, ger inaktuell. Ingen film, ett
 * klipp för en annan dealer, kamera eller bordsform och en privat fil ger ogiltigt. En okänd dealer, rörelse eller
 * schemaversion och en fil som är borta ger saknas.
 */
export async function sparaFilmdealerversion(tx: Tx, ny: {
  dealerId: string; version: number; schema: { id: string; version: number };
  klipp: readonly { readonly klipp: Filmklipp; readonly film: string; readonly spar: string }[];
}): Promise<'ny' | 'fanns'> {
  const { dealerId, version, schema, klipp: alla } = ny;
  krav(arId(dealerId) && heltal(version, 1) && arId(schema.id) && heltal(schema.version, 1) && alla.length > 0);
  krav(alla.every(({ klipp }) => provaKlipp(klipp).length === 0));
  const { kamera, bordsform } = alla[0]!.klipp;
  krav(alla.every(({ klipp, film, spar }) => klipp.dealer === dealerId && klipp.kamera === kamera && klipp.bordsform === bordsform
    && klipp.granskning === 'pending' && [klipp.id, film, spar, klipp.rorelse?.id ?? film, klipp.gjordUr?.klipp ?? film].every(arId)));
  const idn = alla.map(({ klipp }) => klipp.id);
  krav(new Set(idn).size === idn.length);
  await taDealernsLas(tx, dealerId, 'ensamt');

  const { rows: [finns] } = await tx.query<{ camera: string; table_shape: string; schedule_id: string; schedule_version: number }>(
    'SELECT camera, table_shape, schedule_id, schedule_version FROM studio.film_dealer_versions WHERE dealer_id = $1 AND version = $2',
    [dealerId, version],
  );
  if (finns) {
    const { rows: sparade } = await tx.query<Fastrad & { choice: string }>(
      `SELECT ${kolumnerna('c')}, k.choice FROM studio.film_dealer_clips k JOIN studio.film_clips c ON c.id = k.clip_id
      WHERE k.dealer_id = $1 AND k.dealer_version = $2 ORDER BY k.position`,
      [dealerId, version],
    );
    const lika = finns.camera === kamera && finns.table_shape === bordsform && finns.schedule_id === schema.id
      && finns.schedule_version === schema.version && sparade.every(({ choice }) => choice === 'forval') && sammaKlipp(sparade, alla);
    if (!lika) throw new SakertFel('inaktuell', 409);
    return 'fanns';
  }

  const rorelser = alla.flatMap(({ klipp: { rorelse } }) => (rorelse ? [{ id: rorelse.id, version: rorelse.version }] : []));
  const { rows: [underlaget] } = await tx.query<{ helt: boolean }>(
    `SELECT EXISTS (SELECT FROM studio.motion_schedules s WHERE s.id = $1 AND s.version = $2) AND NOT EXISTS (
      SELECT FROM jsonb_to_recordset($3::jsonb) AS r (id uuid, version integer)
      WHERE NOT EXISTS (SELECT FROM studio.motion_versions m WHERE m.motion_id = r.id AND m.version = r.version)
    ) AS helt`,
    [schema.id, schema.version, JSON.stringify(rorelser)],
  );
  if (!underlaget!.helt) throw new SakertFel('saknas', 404);
  const filer = await lasFilerForPekare(tx, alla.flatMap(({ film, spar }) => [film, spar]).map((id) => ({ id, slag: 'filmklipp' as const })));
  // Varannan är en film och varannan ett kortspår. En förväxling hade låsts för gott.
  krav(filer.every(({ store, contentType }, nr) => store === 'public' && (nr % 2 === 0 ? contentType.startsWith('video/') : contentType === 'application/json')));

  // Databasen låser varje rads filer. Alla tar dem i samma ordning, så att två som sparar samma filer inte väntar på varandra.
  const allaNya = await laggTill(
    tx,
    `INSERT INTO studio.film_clips (dealer_id, rights, ${KLIPPET.join(', ')})
    SELECT $1, r.rights, ${kolumnerna('r')} FROM jsonb_populate_recordset(NULL::studio.film_clips, $2::jsonb) AS r
    ORDER BY hashtext(r.film_asset_id::text) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [dealerId, JSON.stringify(alla.map((ett) => ({ ...somRad(ett), rights: ett.klipp.rattighet })))], alla.length,
  );
  if (!allaNya) {
    // Ett klipp ur en tidigare version får vara med igen, men bara när det är samma.
    const { rows: sparade } = await tx.query<Fastrad>(
      `SELECT ${kolumnerna('c')} FROM studio.film_clips c WHERE c.dealer_id = $1 AND c.id = ANY ($2::uuid[]) ORDER BY array_position($2::uuid[], c.id)`,
      [dealerId, idn],
    );
    if (!sammaKlipp(sparade, alla)) throw new SakertFel('inaktuell', 409);
  }
  await laggInVersion(
    tx, dealerId, version, { camera: kamera, table_shape: bordsform, schedule_id: schema.id, schedule_version: schema.version },
    idn.map((clip_id) => ({ clip_id, choice: 'forval', frequency: null, steerable: false, suffix: null, description: null, mood: null, calm: false })), null,
  );
  return 'ny';
}

/** Personerna som raderas eller är raderade. Läses genom deras egen dörr. */
const raderade = async (db: Las): Promise<ReadonlySet<string>> =>
  new Set((await lasPersoner(db, new Date())).flatMap(({ id, lage }) => (lage === 'raderas' || lage === 'raderad' ? [id] : [])));

/** Dealerns lås ensamt, för den som granskar. En dealer vars person raderas eller är raderad ger ogiltigt. */
async function taGranskarensLas(tx: Tx, dealerId: string): Promise<void> {
  const person = await taDealernsLas(tx, dealerId, 'ensamt');
  krav(person === null || !(await raderade(tx)).has(person));
}

/**
 * Godkänner en version som väntar. Dealerns status ändras inte: den äger `innehall/dockor`. En gång till ändrar varken vem eller
 * när. En underkänd version och en dealer som har tagits ur bruk ger inaktuell, en okänd version saknas och en dealer vars
 * person raderas ogiltigt. `av` är kontot som godkände, ur sessionen.
 */
export async function godkannFilmdealerversion(tx: Tx, val: { dealerId: string; version: number; av: string }): Promise<void> {
  const { dealerId, version, av } = val;
  krav(arId(dealerId) && arId(av) && heltal(version, 1));
  await taGranskarensLas(tx, dealerId);
  const { rows: [rad] } = await tx.query<{ review: Filmklipp['granskning']; status: string }>(
    `SELECT v.review, d.status FROM studio.film_dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id
    WHERE v.dealer_id = $1 AND v.version = $2`,
    [dealerId, version],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  if (rad.review === 'rejected' || rad.status === 'retired') throw new SakertFel('inaktuell', 409);
  if (rad.review === 'approved') return;
  await laggTill(
    tx,
    `UPDATE studio.film_dealer_versions SET review = 'approved', reviewed_by = $3, reviewed_at = now()
    WHERE dealer_id = $1 AND version = $2 RETURNING version`,
    [dealerId, version, av],
  );
}

/** Är versionen godkänd? Något okänt, eller med fel form, ger falskt. Säger inget om filerna. */
export async function filmdealernKlar(db: Las, { dealerId, version }: { dealerId: string; version: number }): Promise<boolean> {
  if (!UUID.test(dealerId) || !heltal(version, 1)) return false;
  const { rows } = await db.query(
    "SELECT FROM studio.film_dealer_versions WHERE dealer_id = $1 AND version = $2 AND review = 'approved'", [dealerId, version],
  );
  return rows.length > 0;
}

/** Filmen och kortspåret går att visa: publika och inte begärda bort. Ett klipp får sakna kortspår. */
const PUBLIKA = `f.kind = 'filmklipp' AND f.store = 'public' AND f.delete_requested_at IS NULL
      AND (s.id IS NULL OR s.kind = 'filmklipp' AND s.store = 'public' AND s.delete_requested_at IS NULL)`;
type Filmrad = Helrad & { person: string | null; film: string; spar: string | null };

/** Klippen som går att visa. En dealer vars person raderas eller är raderad är inte med, och inte ett klipp vars uppgifter inte håller. */
async function visbara<R extends Filmrad>(db: Las, rader: readonly R[]): Promise<readonly { readonly rad: R; readonly klipp: Dealerklipp }[]> {
  // Efter klippen, så att en radering som började emellan också räknas.
  const borta = rader.some(({ person }) => person !== null) ? await raderade(db) : new Set<string>();
  return rader.flatMap((rad) => {
    if (rad.person !== null && borta.has(rad.person)) return [];
    const klipp = somKlipp(rad);
    if (provaKlipp(klipp).length > 0) return [];
    const {
      dealer, handling, plats, hand, kort, riktning, fran, till, rutor, bilderPerSekund, bild, utsnitt, genomskinlighet, handbyte, slappruta,
    } = klipp;
    return [{
      rad,
      klipp: {
        dealer, handling, plats, hand, kort, riktning, fran, till, rutor, bilderPerSekund, bild, utsnitt, genomskinlighet, handbyte, slappruta,
        ...kallhanden(rad), film: rad.film, spar: rad.spar,
      },
    }];
  });
}

/**
 * Förvalen i varje filmdealers högsta godkända version, som rollen studio. Ett klipp är inte med när det är spärrat, underkänt,
 * raderat eller tillbakadraget, när en av filerna är borttagen eller inte publik, eller när uppgifterna om det inte håller. En
 * dealer som är tagen ur bruk, eller vars person raderas eller är raderad, är inte med alls.
 */
export async function lasFilmdealrarnasKlipp(db: Las): Promise<readonly Dealerklipp[]> {
  const { rows } = await db.query<Filmrad>(
    `SELECT ${kolumnerna('c')}, c.dealer_id, c.rights, c.review, d.person_id AS person, f.path AS film, s.path AS spar
    FROM studio.dealers d
    CROSS JOIN LATERAL (
      SELECT g.version FROM studio.film_dealer_versions g WHERE g.dealer_id = d.id AND g.review = 'approved' ORDER BY g.version DESC LIMIT 1
    ) v
    JOIN studio.film_dealer_clips k ON k.dealer_id = d.id AND k.dealer_version = v.version AND k.choice = 'forval'
    JOIN studio.film_clips c ON c.id = k.clip_id
    JOIN studio.assets f ON f.id = c.film_asset_id
    LEFT JOIN studio.assets s ON s.id = c.track_asset_id
    LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE d.kind = 'film' AND d.status <> 'retired' AND (c.order_id IS NULL OR o.dealer_id = c.dealer_id) AND ${ANVANDBART} AND ${PUBLIKA}
    ORDER BY d.id, k.position`,
  );
  return (await visbara(db, rows)).map(({ klipp }) => klipp);
}

// Granskningen av ett klipp, och dealerns val --------------------------------------------------------------------------------

const GRANSKNINGEN: Readonly<Record<Filmklipp['granskning'], Granskning>> = { pending: 'ny', approved: 'godkand', rejected: 'underkand' };
const SVARET = { godkand: 'approved', underkand: 'rejected' } as const;

/**
 * Godkänner eller underkänner ett klipp, som rollen studio. `av` är kontot ur sessionen. `sag` är det skärmen visade: har klippet
 * hunnit bli något annat blir svaret inaktuell. Är klippet redan som svaret begär ändras varken vem eller när, också när `sag`
 * är gammalt. Godkänt och underkänt går att byta, men inget går tillbaka till nytt. En annan dealers klipp saknas, och en dealer
 * vars person raderas ger ogiltigt. En låst version ändras aldrig av svaret.
 */
export async function granskaFilmklipp(tx: Tx, val: {
  dealerId: string; klippId: string; sag: Granskning; svar: keyof typeof SVARET; av: string;
}): Promise<{ readonly utfall: 'sparat' | 'oforandrat'; readonly granskning: Granskning }> {
  const { dealerId, klippId, sag, svar, av } = val;
  krav([dealerId, klippId, av].every(arId) && Object.values(GRANSKNINGEN).includes(sag) && Object.hasOwn(SVARET, svar));
  await taGranskarensLas(tx, dealerId);
  const { rows: [rad] } = await tx.query<{ review: Filmklipp['granskning'] }>(
    `SELECT c.review FROM studio.film_clips c LEFT JOIN studio.orders o ON o.id = c.order_id WHERE ${DEALERNS} AND c.id = $2`, [dealerId, klippId],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  const nu = GRANSKNINGEN[rad.review];
  if (nu === svar) return { utfall: 'oforandrat', granskning: nu };
  if (nu !== sag) throw new SakertFel('inaktuell', 409);
  await laggTill(
    tx, 'UPDATE studio.film_clips SET review = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1 RETURNING id', [klippId, SVARET[svar], av],
  );
  return { utfall: 'sparat', granskning: svar };
}

type Underversion = Versionshuvud & { readonly version: number; readonly review: Filmklipp['granskning'] };
/** Den senaste versionen som inte är underkänd. Dealerns val läggs över den. */
async function lasUnderversionen(db: Las, dealerId: string): Promise<Underversion | null> {
  const { rows: [version = null] } = await db.query<Underversion>(
    `SELECT version, review, camera, table_shape, schedule_id, schedule_version FROM studio.film_dealer_versions
    WHERE dealer_id = $1 AND review <> 'rejected' ORDER BY version DESC LIMIT 1`,
    [dealerId],
  );
  return version;
}
/** Ett spärrat klipp, och ett för en annan kamera eller bordsform, kan aldrig stå i versionen. Det räknas som ett underkänt. */
const kanSta = (rad: Klipprad, version: Underversion | null): boolean =>
  rad.rights !== 'blocked' && (version === null || (rad.camera === version.camera && rad.table_shape === version.table_shape));

type Underlag = {
  readonly version: Underversion | null;
  readonly urval: Urval;
  /** Urvalet som det var i versionen, innan dealern valde något. */
  readonly forut: Urval;
  /** Det som kartan visar. */
  readonly karta: readonly Kartklipp[];
  /** Klippen som är godkända själva, eller som står i en godkänd version. */
  readonly granskade: ReadonlySet<string>;
};

/**
 * Dealerns val och direktiv över den senaste versionen som inte är underkänd. Kartan och låsningen läser samma underlag.
 *
 * Ett klipp i versionen läggs under som ett förval utan texter, hur det än står i den. Så kom det in, och allt annat har dealerns
 * egna rader, som aldrig tas bort. Annars hade en tömd text, eller ett förval som en gång fick vika, aldrig kunnat ändras tillbaka.
 */
async function lasUnderlaget(db: Las, dealerId: string, ocksaBorta = false): Promise<Underlag> {
  const version = await lasUnderversionen(db, dealerId);
  const { rows } = await db.query<Klipprad & { id: string; review: Filmklipp['granskning']; sha256: string; choice: Klippval | null; granskat: boolean }>(
    `SELECT c.id, c.review, ${FALTEN}, f.sha256, k.choice, c.review = 'approved' OR EXISTS (
      SELECT FROM studio.film_dealer_clips g JOIN studio.film_dealer_versions v ON v.dealer_id = g.dealer_id AND v.version = g.dealer_version
      WHERE g.clip_id = c.id AND g.dealer_id = c.dealer_id AND v.review = 'approved'
    ) AS granskat
    FROM studio.film_clips c JOIN studio.assets f ON f.id = c.film_asset_id LEFT JOIN studio.orders o ON o.id = c.order_id
    LEFT JOIN studio.film_dealer_clips k ON k.clip_id = c.id AND k.dealer_id = c.dealer_id AND k.dealer_version = $2
    WHERE ${DEALERNS} ORDER BY k.position NULLS LAST, c.id`,
    [dealerId, version?.version ?? null],
  );
  const underlag = rows.map((rad): Urvalsklipp => ({
    klipp: { slag: 'film', id: rad.id }, uppgift: uppgiften(rad), avtryck: rad.sha256, niva: 1,
    granskning: kanSta(rad, version) ? GRANSKNINGEN[rad.review] : 'underkand',
    listans: rad.choice === null ? null
      : { val: rad.choice === 'bortvald' ? 'bortvald' : 'forval', hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false, lugn: false },
  }));
  const urval = urvalet(underlag, await lasKlippval(db, dealerId));
  return {
    version, urval, forut: urvalet(underlag.map((ett) => ({ ...ett, granskning: 'godkand' })), { kort: [], val: [] }),
    granskade: new Set(rows.filter(({ granskat }) => granskat).map(({ id }) => id)),
    karta: urval.klipp.flatMap((ett, nr) => {
      const rad = rows[nr]!;
      if (rad.rights === 'blocked' || (!ocksaBorta && ett.rad && ett.rad.lage !== 'kvar')) return [];
      return [{ ...ett, granskning: GRANSKNINGEN[rad.review], listans: rad.choice, garAttValja: ett.garAttValja && rad.review !== 'rejected' }];
    }),
  };
}

/**
 * Dealerns klipp till kartan, versionens först, som rollen studio. Ett underkänt klipp är med, så att svaret går att ändra. Ett som
 * är spärrat, raderat eller tillbakadraget är inte med. `listans` är valet i den senaste versionen som inte är underkänd, och
 * `foljerMed` säger om `frysFilmdealer` tar med klippet. En okänd dealer ger en tom lista.
 *
 * Med `ocksaBorta` är de tillbakadragna och de raderade också med. Läget står i `rad.lage`, och de går aldrig att välja. Ett spärrat
 * är aldrig med.
 */
export async function lasDealernsFilmklipp(db: Las, dealerId: string, { ocksaBorta = false }: { ocksaBorta?: boolean } = {}): Promise<readonly Kartklipp[]> {
  return arId(dealerId) ? (await lasUnderlaget(db, dealerId, ocksaBorta)).karta : [];
}

/** `ogranskat`: klippet, eller versionen som det står i, väntar på granskning. */
export type Filmdealerbrist = Kortbrist | { readonly slag: 'ogranskat'; readonly uppgift: Uppgift };
const uppgiftUr = ({ handling, mal }: Uppgift): Uppgift => ({ handling, mal });
/** Varje brist en gång. */
const unika = (brister: readonly Filmdealerbrist[]): readonly Filmdealerbrist[] => [...new Map(brister.map((brist) => [kanoniskJson(brist), brist])).values()];
/** Ordningen säger inget: varje klipp står en gång, och ett kort har högst ett förval. */
const innehallet = (rader: readonly Versionsrad[]): string => kanoniskJson(rader.toSorted((a, b) => (a.clip_id < b.clip_id ? -1 : 1)));

/**
 * Låser dealerns val som en godkänd version, som rollen studio. Finns innehållet redan i en godkänd version blir det
 * `oforandrad` med den, annars skrivs nästa nummer med samma schema, kamera och bordsform. Äldre versioner ändras aldrig.
 *
 * Inget skrivs vid en brist: versionen under väntar på granskning, ett valt klipp är ogranskat, eller så går korten inte att spela
 * (`provaUrvalet`). En filmdealer får byggas upp lite i taget, så en sorts brist som den godkända versionen redan har prövas inte.
 * `tomma` är frivilliga kort där inget klipp är kvar. En dealer utan version saknas, en som är tagen ur bruk ger inaktuell och en
 * vars person raderas ogiltigt. Filerna prövas när scenen låses, i `frysFilm`. `av` är kontot ur sessionen.
 */
export async function frysFilmdealer(tx: Tx, val: { dealerId: string; av: string }): Promise<
  | { readonly utfall: 'ny' | 'oforandrad'; readonly version: number; readonly tomma: readonly Uppgift[] }
  | { readonly utfall: 'brister'; readonly brister: readonly Filmdealerbrist[] }
> {
  const { dealerId, av } = val;
  krav(arId(dealerId) && arId(av));
  await taGranskarensLas(tx, dealerId);
  const { rows: [dealern] } = await tx.query<{ status: string }>('SELECT status FROM studio.dealers WHERE id = $1', [dealerId]);
  if (dealern!.status === 'retired') throw new SakertFel('inaktuell', 409);
  const { version: under, urval, forut, granskade } = await lasUnderlaget(tx, dealerId);
  if (!under) throw new SakertFel('saknas', 404);
  if (under.review !== 'approved') {
    return {
      utfall: 'brister',
      brister: unika(urval.klipp.filter(({ listans }) => listans !== null).map(({ uppgift }) => ({ slag: 'ogranskat', uppgift: uppgiftUr(uppgift) }))),
    };
  }

  const { rader } = urval;
  const { brister: kortens, tomma } = provaUrvalet(urval, BORDETS_TIDER);
  const redan = new Set(provaUrvalet(forut, BORDETS_TIDER).brister.map(({ slag }) => slag));
  const brister = unika([
    ...kortens.filter(({ slag }) => !redan.has(slag)),
    // En version har alltid minst ett klipp.
    ...(rader.length === 0 ? tomma.map((uppgift) => ({ slag: 'utan-klipp' as const, uppgift })) : []),
    ...rader.filter(({ klipp }) => !granskade.has(klipp.id)).map((rad) => ({ slag: 'ogranskat' as const, uppgift: uppgiftUr(rad) })),
  ]);
  if (brister.length > 0) return { utfall: 'brister', brister };

  const nya = rader.map((rad): Versionsrad => ({
    clip_id: rad.klipp.id, choice: rad.val, frequency: rad.hurOfta, steerable: rad.styrs, suffix: rad.slutord, description: rad.beskrivning,
    mood: rad.stamning, calm: rad.lugn ?? false,
  }));
  const { rows: sparade } = await tx.query<Versionsrad & { version: number }>(
    `SELECT k.dealer_version AS version, ${VALETS}
    FROM studio.film_dealer_clips k JOIN studio.film_dealer_versions v ON v.dealer_id = k.dealer_id AND v.version = k.dealer_version
    WHERE k.dealer_id = $1 AND v.review = 'approved' AND k.choice <> 'bortvald'
      AND v.camera = $2 AND v.table_shape = $3 AND v.schedule_id = $4 AND v.schedule_version = $5
    ORDER BY k.dealer_version DESC`,
    [dealerId, under.camera, under.table_shape, under.schedule_id, under.schedule_version],
  );
  const samma = [...Map.groupBy(sparade, ({ version }) => version)]
    .find(([, klippen]) => innehallet(klippen.map(({ version: _version, ...rad }) => rad)) === innehallet(nya));
  if (samma) return { utfall: 'oforandrad', version: samma[0], tomma };

  const { rows: [senast] } = await tx.query<{ version: number }>(
    'SELECT max(version) AS version FROM studio.film_dealer_versions WHERE dealer_id = $1', [dealerId],
  );
  const version = senast!.version + 1;
  await laggInVersion(tx, dealerId, version, under, nya, av);
  return { utfall: 'ny', version, tomma };
}

// Klippen som låser en tagning, och borttagningen. Som rollen studio.

/** Ett klipp har inget eget namn i databasen. Det heter efter vad det visar. */
export type Klippnamn = Klippmal & {
  readonly id: string;
  readonly handling: string;
  /** Vilket led i snittet, från 1. Null när klippet pekar på någon av tagningens filer men inte är kapat ur den. */
  readonly led: number | null;
};

/** Originalet, dockans film och stillbilderna. */
const tagningensFiler = async (db: Las, { id, original, bearbetad }: Tagning): Promise<readonly string[]> =>
  [original, ...(bearbetad === null ? [] : [bearbetad]), ...(await lasStillbilder(db, id)).map(({ filId }) => filId)];

/** De av filerna som försvinner med tagningen. En fil som en annan tagning har kvar är inte med. */
async function utanDelade(db: Las, id: string, filer: readonly string[]): Promise<readonly string[]> {
  const { rows } = await db.query<{ fil: string }>(
    `SELECT f.fil FROM studio.film_takes t CROSS JOIN LATERAL (
      SELECT unnest(ARRAY[t.original_asset_id, t.processed_asset_id]) UNION ALL SELECT s.asset_id FROM studio.film_take_stills s WHERE s.take_id = t.id
    ) AS f (fil) WHERE t.id <> $1 AND t.removed_at IS NULL AND f.fil = ANY($2::uuid[])`,
    [id, filer],
  );
  const kvar = new Set(rows.map(({ fil }) => fil));
  return filer.filter((fil) => !kvar.has(fil));
}

/** Klippen som låser tagningen, ett per rad. `filer` är de som försvinner med den, och en enda pekare på en av dem räcker. */
async function lasandeKlipp(db: Las, { id, original }: Tagning, filer: readonly string[]): Promise<readonly Klippnamn[]> {
  const { rows } = await db.query<Pick<Klipprad, 'action' | 'seat' | 'hand' | 'card' | 'direction' | 'source_hand'> & { id: string; led: number | null }>(
    `SELECT c.id, c.action, c.seat, c.hand, c.card, c.direction, c.source_hand, CASE WHEN c.take_id = $1 THEN c.cut_position END AS led
    FROM studio.film_clips c
    WHERE (c.take_id = $1 OR c.original_asset_id = $2 OR $3::uuid[] &&
      ARRAY[c.original_asset_id, c.reference_asset_id, c.processed_asset_id, c.film_asset_id, c.track_asset_id]) AND NOT EXISTS (
      SELECT FROM studio.clip_choices v WHERE v.clip_id = c.id AND v.dealer_id = c.dealer_id AND v.removed_at IS NOT NULL
    ) ORDER BY led NULLS LAST, c.id`,
    [id, original, filer],
  );
  return rows.map(({ id: klipp, action, seat, hand, card, direction, source_hand, led }) => ({
    id: klipp, handling: action, led,
    ...(seat === null ? {} : { plats: seat }), ...(hand === null ? {} : { hand }), ...(card === null ? {} : { kort: card }),
    ...(direction === null ? {} : { riktning: direction }), ...kallhanden({ source_hand }),
  }));
}

/**
 * Klippen som visar tagningen, är gjorda ur dess film eller har någon av filerna som försvinner med den som underlag, hos vilken
 * dealer som helst. I filmens ordning. Ett tillbakadraget klipp går inte att ta tillbaka, men det är kvar tills ägaren raderar det,
 * för ett spel kan visa det. Tom för en okänd tagning och en annan dealers.
 */
export async function lasTagningensKlipp(db: Las, sokt: { readonly id: string; readonly dealerId: string }): Promise<readonly Klippnamn[]> {
  const tagning = arId(sokt.id) && arId(sokt.dealerId) ? await lasTagning(db, sokt) : null;
  return tagning ? lasandeKlipp(db, tagning, await utanDelade(db, tagning.id, await tagningensFiler(db, tagning))) : [];
}

/**
 * Tar bort tagningen och begär bort originalet, stillbilderna och dockans film. Går inte att ångra. Ett klipp som är kvar ger
 * `anvands`, och en tagning som redan är borta ger `redan`: då ändras inget. En okänd tagning och en annan dealers ger samma saknas.
 * En fil som en annan tagning har kvar begärs inte bort. Nekas en fil går felet vidare, och den som anropar rullar tillbaka allt.
 * Det gör den med felet anvands när en ankarbild, en rörelse eller en låst scen pekar på den.
 */
export async function taBortTagning(
  tx: Tx, uppgift: { readonly id: string; readonly dealerId: string; readonly av: string },
): Promise<{ readonly utfall: 'borttagen' | 'redan' } | { readonly utfall: 'anvands'; readonly klipp: readonly Klippnamn[] }> {
  const { id, dealerId, av } = uppgift;
  krav(arId(av));
  const las = async (): Promise<Tagning> => {
    const tagning = arId(id) && arId(dealerId) ? await lasTagning(tx, { id, dealerId }) : null;
    if (!tagning) throw new SakertFel('saknas', 404);
    return tagning;
  };
  // Före låset, så att ett gissat id aldrig låser en dealer.
  await las();
  await taDealernsLas(tx, dealerId, 'ensamt');
  const tagning = await las();
  if (tagning.borttagen) return { utfall: 'redan' };
  const alla = await tagningensFiler(tx, tagning);
  // Dealerns lås stoppar inte en annan dealer som har samma fil. Filernas rader gör det, i samma ordning som i begarRadering. Allt
  // som pekar på filerna söks efter låset, så att det som sparades under väntan syns.
  await tx.query('SELECT FROM studio.assets WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [alla]);
  const filer = await utanDelade(tx, id, alla);
  const klipp = await lasandeKlipp(tx, tagning, filer);
  if (klipp.length > 0) return { utfall: 'anvands', klipp };
  const { rows: [annat] } = await tx.query<{ pekar: boolean }>(
    `SELECT EXISTS (SELECT FROM studio.film_anchor_images i WHERE ARRAY[i.dock_asset_id, i.image_asset_id] && $1::uuid[])
      OR EXISTS (SELECT FROM studio.motion_versions m WHERE ARRAY[m.asset_id, m.reference_asset_id] && $1::uuid[]) AS pekar`,
    [filer],
  );
  if (annat!.pekar) throw new SakertFel('anvands', 409);
  await laggTill(tx, 'UPDATE studio.film_takes SET removed_at = now(), removed_by = $2 WHERE id = $1 RETURNING id', [id, av]);
  await begarRadering(tx, { ids: filer });
  return { utfall: 'borttagen' };
}

/**
 * Filerna som försvinner när klippen raderas: filmen som visas och kortspåret, som rollen studio. Aldrig tagningen, referensen eller
 * den bearbetade filen: databasen nekar en fil som är både underlag och film (`film_clip_files_apart`), i klipp och tagningar. En fil
 * hålls kvar när en ankarbild, en rörelse eller ett klipp som inte är raderat har den, hos vilken dealer som helst utom en raderad.
 *
 * Tar personens lås delat, dealerns ensamt och sedan filernas rader i id-ordning. Körs i samma transaktion som klippen raderas och
 * filerna begärs bort. Här ändras inget, och låsta scener prövas inte: det gör `begarRadering`. En fil i repot och en som redan är
 * begärd bort är inte med. Ett okänt klipp och en annan dealers ger samma saknas.
 */
export async function taFilmklippfiler(tx: Tx, val: { dealerId: string; klipp: readonly string[] }): Promise<readonly string[]> {
  const { dealerId } = val;
  const klipp = [...new Set(val.klipp)];
  krav([dealerId, ...klipp].every(arId));
  // Före låset, så att ett gissat id aldrig låser en dealer. Ett klipp byter aldrig dealer eller fil.
  const { rows } = await tx.query<{ film: string; spar: string | null }>(
    `SELECT c.film_asset_id AS film, c.track_asset_id AS spar FROM studio.film_clips c LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND c.id = ANY($2::uuid[])`,
    [dealerId, klipp],
  );
  if (rows.length !== klipp.length) throw new SakertFel('saknas', 404);
  await taDealernsLas(tx, dealerId, 'ensamt');
  // Dealerns lås stoppar inte en annan dealer som har samma fil. Filernas rader gör det, i samma ordning som i begarRadering.
  const { rows: lasta } = await tx.query<{ id: string }>(
    "SELECT id FROM studio.assets WHERE id = ANY($1::uuid[]) AND store <> 'repo' AND delete_requested_at IS NULL ORDER BY id FOR UPDATE",
    [rows.flatMap(({ film, spar }) => (spar === null ? [film] : [film, spar]))],
  );
  const filer = lasta.map(({ id }) => id);
  // I en egen fråga efter låset, så att det som sparades under väntan syns.
  const { rows: delade } = await tx.query<{ fil: string }>(
    `SELECT f.fil FROM studio.film_clips c JOIN studio.dealers d ON d.id = c.dealer_id
    CROSS JOIN LATERAL (VALUES (c.film_asset_id), (c.track_asset_id)) AS f (fil)
    WHERE f.fil = ANY($1::uuid[]) AND c.id <> ALL($2::uuid[]) AND NOT (d.status = 'retired' AND d.label = $3) AND NOT EXISTS (
      SELECT FROM studio.clip_choices v WHERE v.clip_id = c.id AND v.dealer_id = c.dealer_id AND v.removed_at IS NOT NULL
    )
    UNION
    SELECT f.fil FROM studio.film_anchor_images i JOIN studio.dealers d ON d.id = i.dealer_id
    CROSS JOIN LATERAL (VALUES (i.dock_asset_id), (i.image_asset_id)) AS f (fil)
    WHERE f.fil = ANY($1::uuid[]) AND NOT (d.status = 'retired' AND d.label = $3)
    UNION
    SELECT f.fil FROM studio.motion_versions m CROSS JOIN LATERAL (VALUES (m.asset_id), (m.reference_asset_id)) AS f (fil)
    WHERE f.fil = ANY($1::uuid[])`,
    [filer, klipp, RADERAD_DEALER],
  );
  const kvar = new Set(delade.map(({ fil }) => fil));
  return filer.filter((fil) => !kvar.has(fil));
}

// Klippen i en låst scen, för spelarens bord ---------------------------------------------------------------------------

type Lagerfil = { readonly store: 'repo' | 'blob' | 'public'; readonly path: string };
type Scenrad = Omit<Klipprad, 'camera' | 'table_shape' | 'rights'> & Pick<Fastrad, 'release_frame' | 'transparency' | 'generation'> & {
  crop: Partial<Fastrad['crop']>; film: Lagerfil; spar: Lagerfil | null;
  val: Scenklipp['val']; hurOfta: Scenklipp['hurOfta']; slutord: string | null; stamning: string | null; styrs: boolean;
};

/**
 * Klippen som spelarens bord får spela i en låst scen, i filmdealerns ordning, som rollen webb. `scen` är scenens egna id:n och
 * versioner ur `lasPublikScen`, aldrig något ur webbläsaren: här prövas ingen behörighet. `adress` ger filens adress, eller null
 * när spelaren inte når den.
 *
 * Ett klipp är inte med när det är bortvalt eller spärrat, när filmen är raderad, när en av filerna är privat eller när bilden
 * har fel form. Granskningen prövas aldrig här: underkänns ett klipp ändras ingen scen som redan är låst. Filerna läses bara
 * genom vyn studio.scene_files. Är bara kortspåret raderat är `spar` null. Något okänt ger en tom lista.
 *
 * Ankarens versioner stannar här: ut går ett litet nummer, lika för samma namn och version i samma generation. Klipp ur två
 * generationer möts därför aldrig. Slutordet och stämningen går ut som för dockan, i `rorelserUr` i `innehall/scener`: ordet som
 * ett nummer, och en stämning utanför spelets lista som null.
 */
export async function lasScenklipp(
  db: Las, scen: { readonly sceneId: string; readonly version: number; readonly filmdealer: string; readonly filmversion: number },
  adress: (fil: Lagerfil) => string | null,
): Promise<readonly Scenklipp[]> {
  const { sceneId, version, filmdealer, filmversion } = scen;
  if (!UUID.test(sceneId) || !UUID.test(filmdealer) || !heltal(version, 1) || !heltal(filmversion, 1)) return [];
  const { rows } = await db.query<Scenrad>(
    `-- Vyn läses en gång för hela scenen, annars kan den läsas om för varje klipp.
    WITH filer AS MATERIALIZED (
      SELECT f.film_clip_id, f.part, jsonb_build_object('store', f.store, 'path', f.path) AS fil
      FROM studio.scene_files f WHERE f.scene_id = $1 AND f.scene_version = $2 AND f.part IN ('film', 'card_track')
    )
    SELECT c.action, c.seat, c.hand, c.card, c.direction, c.source_hand, c.start_anchor, c.start_anchor_version, c.end_anchor, c.end_anchor_version,
      c.frames, c.fps, c.release_frame, c.crop, c.transparency, c.generation, f.fil AS film, s.fil AS spar,
      k.choice AS val, k.frequency AS "hurOfta", k.suffix AS slutord, k.mood AS stamning, k.steerable AS styrs
    FROM studio.film_dealer_clips k
    JOIN studio.film_clips c ON c.id = k.clip_id
    JOIN filer f ON f.film_clip_id = c.id AND f.part = 'film'
    LEFT JOIN filer s ON s.film_clip_id = c.id AND s.part = 'card_track'
    WHERE k.dealer_id = $3 AND k.dealer_version = $4 AND k.choice <> 'bortvald' AND c.rights <> 'blocked'
    ORDER BY k.position`,
    [sceneId, version, filmdealer, filmversion],
  );
  const [ankarna, orden] = [new Map<string, string>(), new Map<string, string>()];
  const numret = (bland: Map<string, string>, varde: string): string => {
    const nr = bland.get(varde) ?? String(bland.size + 1);
    bland.set(varde, nr);
    return nr;
  };
  return rows.flatMap((rad): Scenklipp[] => {
    const [film, spar] = [adress(rad.film), rad.spar && adress(rad.spar)];
    const { bild, utsnitt } = rad.crop;
    if (film === null || (rad.spar !== null && spar === null) || provaBilden({ bild, utsnitt, genomskinlighet: rad.transparency }).length > 0) return [];
    const ankaret = (namn: string, ur: string): Filmklipp['fran'] => ({ namn, version: numret(ankarna, JSON.stringify([rad.generation, namn, ur])) });
    const { val, hurOfta, slutord, stamning, styrs } = rad;
    return [{
      handling: rad.action, plats: rad.seat, hand: rad.hand, ...kallhanden(rad), kort: rad.card, riktning: rad.direction,
      fran: ankaret(rad.start_anchor, rad.start_anchor_version), till: ankaret(rad.end_anchor, rad.end_anchor_version),
      rutor: rad.frames, bilderPerSekund: rad.fps, bild: bild!, utsnitt: utsnitt!, genomskinlighet: rad.transparency,
      slappruta: rad.release_frame, val, hurOfta, slutord: slutord === null ? null : numret(orden, slutord),
      stamning: arStamning(stamning) ? stamning : null, styrs, film, spar,
    }];
  });
}

// Klippen som är kapade ur en tagning ------------------------------------------------------------------------------------

/** Det som bara den som kapar vet om ett klipp. Resten läser dörren själv ur tagningen och snittet. */
export type Kapatklipp = Pick<Filmklipp, 'rorelse' | 'handbyte' | 'slappruta' | 'bild' | 'utsnitt' | 'genomskinlighet'> & {
  /** Ledets nummer i snittet, från 1. */
  readonly led: number;
  /** Filer i studio.assets: filmen och kortspåret. */
  readonly film: string;
  readonly spar: string | null;
};
type Snittval = { readonly tagningId: string; readonly dealerId: string; readonly version: number; readonly generation: string };

/** Det i raden som säger var klippet kommer ifrån. Det ändras aldrig, och `sammaKlipp` ser det inte. */
const URSPRUNGET = ['original_asset_id', 'processed_asset_id', 'order_id', 'take_id', 'cut_version', 'cut_position'] as const;
type Kapadrad = Fastrad & {
  original_asset_id: string; processed_asset_id: string | null; order_id: string | null; take_id: string | null; cut_version: number | null;
  cut_position: number | null;
};

/** Ett kort avtryck av hur filmen räknades. Aldrig ett id: två klipp möts bara i samma generation. */
const arGeneration = (v: unknown): boolean => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) && !UUID.test(v);
const arSnittval = ({ tagningId, dealerId, version, generation }: Snittval): boolean =>
  arId(tagningId) && arId(dealerId) && heltal(version, 1) && arGeneration(generation);

/** Lägger in klippen. `fanns` när alla redan fanns och är lika. Har ett av dem annat innehåll blir det inaktuell. */
async function laggInKlippen(tx: Tx, dealerId: string, rader: readonly Kapadrad[]): Promise<'ny' | 'fanns'> {
  const kolumner = [...KLIPPET, ...URSPRUNGET];
  // Databasen låser varje rads filer. Alla tar dem i samma ordning, så att två som sparar samma filer inte väntar på varandra.
  const nya = await skriv(
    tx,
    `INSERT INTO studio.film_clips (dealer_id, ${kolumner.join(', ')})
    SELECT $1, ${kolumnerna('r', kolumner)} FROM jsonb_populate_recordset(NULL::studio.film_clips, $2::jsonb) AS r
    ORDER BY hashtext(r.film_asset_id::text) ON CONFLICT (id) DO NOTHING RETURNING id`,
    [dealerId, JSON.stringify(rader)],
  );
  if (nya < rader.length) {
    const { rows: sparade } = await tx.query<Kapadrad>(
      `SELECT ${kolumnerna('c', kolumner)} FROM studio.film_clips c
      WHERE c.dealer_id = $1 AND c.id = ANY ($2::uuid[]) ORDER BY array_position($2::uuid[], c.id)`,
      [dealerId, rader.map(({ id }) => id)],
    );
    if (kanoniskJson(sparade) !== kanoniskJson(rader)) throw new SakertFel('inaktuell', 409);
  }
  return nya > 0 ? 'ny' : 'fanns';
}

/** Det som visas är publikt och av rätt sort, och underlaget är privat. Filerna är låsta till transaktionens slut. */
async function lasKlippfiler(tx: Tx, visas: readonly { readonly film: string; readonly spar: string | null }[], underlag: readonly string[]): Promise<void> {
  const visade = visas.flatMap(({ film, spar }) => [{ id: film, arSpar: false }, ...(spar === null ? [] : [{ id: spar, arSpar: true }])]);
  const filer = await lasFilerForPekare(tx, [...visade.map(({ id }) => id), ...underlag].map((id) => ({ id, slag: 'filmklipp' as const })));
  krav(filer.every(({ store, contentType }, plats) => {
    const visad = visade[plats];
    if (!visad) return store === 'blob';
    return store === 'public' && (visad.arSpar ? contentType === 'application/json' : contentType.startsWith('video/'));
  }));
}

/**
 * Sparar klippen som är kapade ur en tagning, som rollen dealerworker. Allt eller inget, i en transaktion per tagning. Svaret har
 * klippens id:n i samma ordning som `klipp`, och `fanns` när alla redan fanns och är lika. Har ett av dem annat innehåll blir det
 * inaktuell. Ett klipp väntar alltid på granskning och har oklar rättighet: det är databasens förval, och rollen får inte skriva
 * något annat.
 *
 * Ett led utan handling, ett led med kort utan kortspår, en film eller ett spår som inte är publikt och av rätt sort ger ogiltigt.
 * En tagning som är okänd, borttagen eller en annan dealers, en okänd snittversion, ett led eller en rörelse som inte finns och en
 * fil som är begärd bort ger saknas.
 *
 * **Personens ja prövas inte här**, precis som i `sparaTagning`. Den som anropar gör det med `dealerbevis` i samma transaktion.
 */
export async function sparaTagningensKlipp(
  tx: Tx, ny: Snittval & { readonly klipp: readonly Kapatklipp[] },
): Promise<{ readonly utfall: 'ny' | 'fanns'; readonly klipp: readonly string[] }> {
  const { tagningId, dealerId, version, generation, klipp: alla } = ny;
  krav(arSnittval(ny) && alla.length > 0);
  krav(alla.every(({ led, film, spar, rorelse }) =>
    heltal(led, 1) && [film, spar ?? film, rorelse?.id ?? film].every(arId) && (rorelse === null || heltal(rorelse.version, 1))));
  krav(new Set(alla.map(({ led }) => led)).size === alla.length && new Set(alla.map(({ film }) => film)).size === alla.length);

  // Den som tar bort tagningen tar låset ensam. Det som läses efter låset gäller därför tills klippen är sparade.
  await taDealernsLas(tx, dealerId, 'delat');
  const tagning = await lasTagning(tx, { id: tagningId, dealerId });
  const snittet = tagning && !tagning.borttagen ? await lasSnitt(tx, { tagningId, version }) : null;
  if (!tagning || !snittet) throw new SakertFel('saknas', 404);
  const { original, bearbetad, bestallningId, metod, kvalitet, kamera, bordsform, bilderPerSekund } = tagning;
  const klippen = alla.map(({ led: nr, film, spar, rorelse, handbyte, slappruta, bild, utsnitt, genomskinlighet }) => {
    const led = snittet.snitt.led[nr - 1];
    if (!led) throw new SakertFel('saknas', 404);
    const { handling, plats, hand, franHand, kort, riktning, fran, till, forsta, sista } = led;
    if (handling === null || (kort !== null && spar === null)) throw new SakertFel('ogiltigt', 422);
    const klipp: Filmklipp = {
      id: klippId({ tagning: tagningId, version, led: nr, generation }), dealer: dealerId, handling, plats, hand, ...(franHand && { franHand }), kort, riktning,
      fran, till, tagning: { forsta, sista }, rorelse, handbyte, slappruta, metod, kvalitet, gjordUr: null, rutor: sista - forsta + 1, bilderPerSekund,
      bild, utsnitt, genomskinlighet, generation, kamera, bordsform, rattighet: 'unclear', granskning: 'pending',
    };
    return { nr, klipp, film, spar };
  });

  const { rows: okanda } = await tx.query(
    `SELECT FROM jsonb_to_recordset($1::jsonb) AS r (id uuid, version integer)
    WHERE NOT EXISTS (SELECT FROM studio.motion_versions m WHERE m.motion_id = r.id AND m.version = r.version)`,
    [JSON.stringify(alla.flatMap(({ rorelse }) => (rorelse ? [{ id: rorelse.id, version: rorelse.version }] : [])))],
  );
  if (okanda.length > 0) throw new SakertFel('saknas', 404);
  await lasKlippfiler(tx, alla, [original, ...(bearbetad === null ? [] : [bearbetad])]);
  krav(klippen.every(({ klipp }) => provaKlipp(klipp).length === 0));

  const rader = klippen.map(({ nr, ...ett }): Kapadrad => ({
    ...somRad(ett), original_asset_id: original, processed_asset_id: bearbetad, order_id: bestallningId, take_id: tagningId, cut_version: version,
    cut_position: nr,
  }));
  return { utfall: await laggInKlippen(tx, dealerId, rader), klipp: rader.map(({ id }) => id) };
}

/**
 * Klippen som har en rad ur en tagnings snittversion i en generation, i ledens ordning, som rollen dealerworker. Också ett som ägaren
 * har underkänt eller raderat. `film` och `spar` är filernas id:n. Raden skrivs före filerna, så den som frågar ser själv efter i
 * lagret om de ligger där. Något okänt ger en tom lista.
 */
export async function lasGjordaKlipp(db: Las, sokt: Snittval): Promise<readonly {
  readonly id: string; readonly led: number; readonly film: string; readonly spar: string | null;
}[]> {
  if (!arSnittval(sokt)) return [];
  const { rows } = await db.query<{ id: string; led: number; film: string; spar: string | null }>(
    `SELECT id, cut_position AS led, film_asset_id AS film, track_asset_id AS spar FROM studio.film_clips
    WHERE take_id = $1 AND dealer_id = $2 AND cut_version = $3 AND generation = $4 ORDER BY cut_position, id`,
    [sokt.tagningId, sokt.dealerId, sokt.version, sokt.generation],
  );
  return rows;
}

/**
 * Alla klipp som är kapade ur tagningen, för tagningens sida, som rollen studio. Ordnade efter snittversion och led. Också ett
 * underkänt är med, och ett som ägaren har raderat: `lasTagningensKlipp` säger vilka som låser tagningen. En okänd tagning och en
 * annan dealers ger en tom lista.
 */
export async function lasKapadeKlipp(db: Las, sokt: { readonly id: string; readonly dealerId: string }): Promise<readonly {
  readonly id: string; readonly led: number; readonly version: number; readonly generation: string; readonly granskning: Granskning;
}[]> {
  if (!arId(sokt.id) || !arId(sokt.dealerId)) return [];
  const { rows } = await db.query<{ id: string; led: number; version: number; generation: string; review: Filmklipp['granskning'] }>(
    `SELECT id, cut_position AS led, cut_version AS version, generation, review FROM studio.film_clips
    WHERE take_id = $1 AND dealer_id = $2 ORDER BY cut_version, cut_position, created_at, id`,
    [sokt.id, sokt.dealerId],
  );
  return rows.map(({ review, ...rad }) => ({ ...rad, granskning: GRANSKNINGEN[review] }));
}

/** `tagning` och `version` är null när klippet inte är kapat ur en tagning. */
export type Kartfilm = Dealerklipp & { readonly id: string; readonly tagning: string | null; readonly version: number | null };

/**
 * En filmdealers klipp med filmens och kortspårets plats i lagret, som rollen studio. **Bara för kartan i steg 3**, så att ägaren kan
 * se ett klipp innan hon svarar. Ogranskade och underkända klipp är med, så steg 4, en scen och en spelare får aldrig läsa den här:
 * de har `lasFilmdealrarnasKlipp` och `lasScenklipp`.
 *
 * Ett spärrat, raderat eller tillbakadraget klipp är inte med, som i `lasDealernsFilmklipp`. Inte heller ett vars film eller
 * kortspår är privat eller begärt bort, och inget alls när dealerns person raderas eller är raderad. En okänd dealer ger en tom lista.
 */
export async function lasDealernsKartfilmer(db: Las, dealerId: string): Promise<readonly Kartfilm[]> {
  if (!arId(dealerId)) return [];
  const { rows } = await db.query<Filmrad & { take_id: string | null; cut_version: number | null }>(
    `SELECT ${kolumnerna('c')}, c.dealer_id, c.rights, c.review, c.take_id, c.cut_version, d.person_id AS person, f.path AS film, s.path AS spar
    FROM studio.film_clips c
    JOIN studio.dealers d ON d.id = c.dealer_id
    JOIN studio.assets f ON f.id = c.film_asset_id
    LEFT JOIN studio.assets s ON s.id = c.track_asset_id
    LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND ${KVAR} AND ${PUBLIKA}
    ORDER BY c.id`,
    [dealerId],
  );
  return (await visbara(db, rows)).map(({ rad, klipp }) => ({ ...klipp, id: rad.id, tagning: rad.take_id, version: rad.cut_version }));
}

// Klippen som är framräknade ur ett annat ------------------------------------------------------------------------------------

type Ursprungsrad = Helrad & Pick<Kapadrad, 'original_asset_id' | 'processed_asset_id' | 'order_id' | 'take_id'>;

/**
 * Sparar ett kort till ur samma film, som rollen dealerworker. `kalla` är klippet som det är räknat ur, och `mal` kortet. Resten
 * läser dörren själv. Ett nytt försök ger `fanns` och samma id, och en annan film till samma kort ger inaktuell. Klippet väntar alltid
 * på granskning, vad ägaren än har sagt om källan, och källan ändras aldrig.
 *
 * En källa som inte är kapad ur en tagning, själv är framräknad eller har ett äldre räknesätt ger ogiltigt, och ett kort som inte är
 * `mojligt` i `framraknade`. Också en film eller ett spår som inte är publikt och av rätt sort, eller som är källans. En källa som är
 * okänd, en annan dealers, underkänd eller spärrad ger saknas, en borttagen tagning och en fil som är begärd bort.
 *
 * **Personens ja prövas inte här**, och inte heller om ägaren har raderat eller dragit tillbaka källan: det står i dealerns klippval,
 * som rollen inte läser. Den som köar jobbet prövar det, och den som anropar prövar ja:et med `dealerbevis` i samma transaktion.
 */
export async function sparaFramraknatKlipp(tx: Tx, ny: {
  readonly dealerId: string; readonly kalla: string; readonly mal: Spelarkort; readonly film: string; readonly spar: string;
}): Promise<{ readonly utfall: 'ny' | 'fanns'; readonly klipp: string }> {
  const { dealerId, kalla: kallId, mal, film, spar } = ny;
  krav([dealerId, kallId, film, spar].every(arId));
  // Den som underkänner eller raderar källan, och den som tar bort tagningen, tar låset ensam.
  await taDealernsLas(tx, dealerId, 'delat');
  const { rows: [rad] } = await tx.query<Ursprungsrad>(
    `SELECT ${kolumnerna('c')}, c.dealer_id, c.rights, c.review, c.original_asset_id, c.processed_asset_id, c.order_id, c.take_id
    FROM studio.film_clips c LEFT JOIN studio.orders o ON o.id = c.order_id WHERE ${DEALERNS} AND c.id = $2`,
    [dealerId, kallId],
  );
  if (!rad) throw new SakertFel('saknas', 404);
  const kalla = somKlipp(rad);
  krav(rad.take_id !== null && kalla.gjordUr === null);
  const tagning = await lasTagning(tx, { id: rad.take_id!, dealerId });
  if (!tagning || tagning.borttagen || kalla.granskning === 'rejected' || kalla.rattighet === 'blocked') throw new SakertFel('saknas', 404);
  // Annars möter det nya klippet varken källan eller det som räknas fram härnäst.
  const generation = kapgeneration(tagning.id);
  const framraknat = framraknade(kalla, STANDARD_1).find((ett) => sammaKort(ett.mal, mal));
  krav(kalla.generation === generation && framraknat?.utfall === 'mojligt');
  const kallans = [rad.film_asset_id, ...(rad.track_asset_id === null ? [] : [rad.track_asset_id])];
  krav(!kallans.includes(film) && !kallans.includes(spar));
  await lasKlippfiler(
    tx, [{ film, spar }, { film: rad.film_asset_id, spar: rad.track_asset_id }], [tagning.original, ...(tagning.bearbetad === null ? [] : [tagning.bearbetad])],
  );

  const { fran, till } = framraknat!;
  const klipp: Filmklipp = {
    ...kalla, ...framraknat!.mal, id: framraknatId({ klipp: kallId, mal: framraknat!.mal, generation }), fran, till,
    // Filmen följer inte källans rörelse till det nya kortet. Den finns hos källan, genom `gjordUr`.
    rorelse: null, gjordUr: { klipp: kallId, satt: 'flyttat-kort' }, rattighet: 'unclear', granskning: 'pending',
  };
  krav(provaKlipp(klipp).length === 0);
  // Originalet låser tagningen. Snittets kolumner är tomma: klippet är inte kapat.
  const { original_asset_id, processed_asset_id, order_id } = rad;
  const utfall = await laggInKlippen(tx, dealerId, [
    { ...somRad({ klipp, film, spar }), original_asset_id, processed_asset_id, order_id, take_id: null, cut_version: null, cut_position: null },
  ]);
  return { utfall, klipp: klipp.id };
}

/**
 * Klippen som är framräknade ur ett klipp, i kortens ordning, som rollen studio eller dealerworker. Också ett som ägaren har
 * underkänt eller raderat. `film` och `spar` är filernas id:n. Raden skrivs före filerna, som i `lasGjordaKlipp`. Något okänt ger en
 * tom lista.
 */
export async function lasFramraknadeKlipp(db: Las, sokt: { readonly kalla: string; readonly dealerId: string }): Promise<readonly {
  readonly id: string; readonly mal: Spelarkort; readonly generation: string; readonly granskning: Granskning; readonly film: string;
  readonly spar: string | null;
}[]> {
  if (!arId(sokt.kalla) || !arId(sokt.dealerId)) return [];
  const { rows } = await db.query<Spelarkort & { id: string; generation: string; review: Filmklipp['granskning']; film: string; spar: string | null }>(
    `SELECT id, seat AS plats, hand, card AS kort, generation, review, film_asset_id AS film, track_asset_id AS spar FROM studio.film_clips
    WHERE derived_clip_id = $1 AND dealer_id = $2 AND derived_by = 'flyttat-kort' ORDER BY seat, hand, card, generation, id`,
    [sokt.kalla, sokt.dealerId],
  );
  return rows.map(({ id, plats, hand, kort, generation, review, film, spar }) =>
    ({ id, mal: { plats, hand, kort }, generation, granskning: GRANSKNINGEN[review], film, spar }));
}
