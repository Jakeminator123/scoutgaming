// Filmklippen, tagningarna och deras snitt i databasen. Bara för servern. Klippet läses som rollen studio, och
// vid tagningarnas dörrar står rollen.
import { randomUUID } from 'node:crypto';
import { kanoniskJson, type Las, SakertFel, saktDatabasfel, type Tx } from '@scout/grund-databas';
import { begarRadering } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { taDealerlas, taPersonlas } from '@scout/innehall-personer/lagring';
import type { Klippmal, Klippuppgift } from '@scout/innehall-rorelsescheman/format';
import type { Filmklipp } from './format.ts';
import { provaSnitt, provaTagning, type Snitt, type Tagningsuppgift } from './tagning.ts';
import { somUppgift } from './uppgift.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const FALTEN = `c.action, c.seat, c.hand, c.card, c.direction, c.start_anchor, c.start_anchor_version, c.end_anchor,
    c.end_anchor_version, c.frames, c.fps, c.camera, c.table_shape, c.rights`;
/** Databasen ser inte att ett klipps beställning gäller en annan dealer, så det prövas här. Ett klipp utan beställning går igenom. */
const DEALERNS = 'c.dealer_id = $1 AND (c.order_id IS NULL OR o.dealer_id = c.dealer_id)';
type Klipprad = {
  action: string; seat: Filmklipp['plats']; hand: Filmklipp['hand']; card: number | null; direction: Filmklipp['riktning'];
  start_anchor: string; start_anchor_version: string; end_anchor: string; end_anchor_version: string;
  frames: number; fps: number; camera: string; table_shape: string; rights: Filmklipp['rattighet'];
};
const uppgiften = (rad: Klipprad): Klippuppgift => somUppgift({
  handling: rad.action, plats: rad.seat, hand: rad.hand, kort: rad.card, riktning: rad.direction,
  fran: { namn: rad.start_anchor, version: rad.start_anchor_version }, till: { namn: rad.end_anchor, version: rad.end_anchor_version },
  rutor: rad.frames, bilderPerSekund: rad.fps, kamera: rad.camera, bordsform: rad.table_shape, rattighet: rad.rights,
});

/**
 * Det som klippet är gjort för, och filmfilens SHA-256. Null när klippet saknas, hör till en annan dealer eller har en
 * beställning som gäller en annan dealer.
 */
export async function lasFilmuppgift(
  db: Las, { id, dealerId }: { readonly id: string; readonly dealerId: string },
): Promise<{ readonly uppgift: Klippuppgift; readonly avtryck: string } | null> {
  if (!UUID.test(id) || !UUID.test(dealerId)) return null;
  const { rows: [rad] } = await db.query<Klipprad & { sha256: string }>(
    `SELECT ${FALTEN}, f.sha256
    FROM studio.film_clips c JOIN studio.assets f ON f.id = c.film_asset_id LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND c.id = $2`,
    [dealerId, id],
  );
  return rad ? { avtryck: rad.sha256, uppgift: uppgiften(rad) } : null;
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
    WHERE ${DEALERNS} AND c.review <> 'rejected' AND c.rights <> 'blocked' AND NOT EXISTS (
      SELECT FROM studio.clip_choices v WHERE v.clip_id = c.id AND v.dealer_id = c.dealer_id AND num_nonnulls(v.withdrawn_at, v.removed_at) > 0
    ) ORDER BY c.id`,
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

/** Databasens eget fel kan bära hela raden. Det byts mot ett utan värden. Svaret är om alla rader kom in. */
async function laggTill(tx: Tx, sql: string, varden: readonly unknown[], antal = 1): Promise<boolean> {
  try {
    return (await tx.query(sql, varden)).rows.length === antal;
  } catch (fel) {
    throw saktDatabasfel(fel);
  }
}

type Dealerrad = { person: string | null; slag: string };

/**
 * Personens lås, om dealern har en, och sedan dealerns. Personens är alltid delat, så att raderingen av den väntar. Dealerns är
 * delat för dem som sparar, och ensamt för den som tar bort en tagning. Ger dealerns person.
 */
async function taDealernsLas(tx: Tx, dealerId: string, lage: 'delat' | 'ensamt'): Promise<string | null> {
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

// Klippen som låser en tagning, och borttagningen. Som rollen studio.

/** Ett klipp har inget eget namn i databasen. Det heter efter vad det visar. */
export type Klippnamn = Klippmal & {
  readonly id: string;
  readonly handling: string;
  /** Vilket led i snittet, från 1. Null när klippet är gjort ur samma film men inte kapat ur tagningen. */
  readonly led: number | null;
};

/**
 * Klippen som visar tagningen eller är gjorda ur dess film, i filmens ordning. Ett klipp är kvar tills ägaren har raderat det: ett
 * tillbakadraget går att ta tillbaka. Tom för en okänd tagning och en annan dealers.
 */
export async function lasTagningensKlipp(db: Las, sokt: { readonly id: string; readonly dealerId: string }): Promise<readonly Klippnamn[]> {
  if (!arId(sokt.id) || !arId(sokt.dealerId)) return [];
  const { rows } = await db.query<Pick<Klipprad, 'action' | 'seat' | 'hand' | 'card' | 'direction'> & { id: string; led: number | null }>(
    `SELECT c.id, c.action, c.seat, c.hand, c.card, c.direction, CASE WHEN c.take_id = t.id THEN c.cut_position END AS led
    FROM studio.film_takes t JOIN studio.film_clips c ON c.take_id = t.id OR c.original_asset_id = t.original_asset_id
    WHERE t.id = $1 AND t.dealer_id = $2 AND NOT EXISTS (
      SELECT FROM studio.clip_choices v WHERE v.clip_id = c.id AND v.dealer_id = c.dealer_id AND v.removed_at IS NOT NULL
    ) ORDER BY led NULLS LAST, c.id`,
    [sokt.id, sokt.dealerId],
  );
  return rows.map(({ id, action, seat, hand, card, direction, led }) => ({
    id, handling: action, led,
    ...(seat === null ? {} : { plats: seat }), ...(hand === null ? {} : { hand }), ...(card === null ? {} : { kort: card }),
    ...(direction === null ? {} : { riktning: direction }),
  }));
}

/**
 * Tar bort tagningen och begär bort originalet, stillbilderna och dockans film. Går inte att ångra. Ett klipp som är kvar ger
 * `anvands`, och en tagning som redan är borta ger `redan`: då ändras inget. En okänd tagning och en annan dealers ger samma saknas.
 * En fil som en annan tagning har kvar begärs inte bort. Nekas en fil går felet vidare, och den som anropar rullar tillbaka allt.
 */
export async function taBortTagning(
  tx: Tx, uppgift: { readonly id: string; readonly dealerId: string; readonly av: string },
): Promise<{ readonly utfall: 'borttagen' | 'redan' } | { readonly utfall: 'anvands'; readonly klipp: readonly Klippnamn[] }> {
  const { id, dealerId, av } = uppgift;
  krav(arId(av));
  const tagningen = async (): Promise<Tagning> => {
    const tagning = arId(id) && arId(dealerId) ? await lasTagning(tx, { id, dealerId }) : null;
    if (!tagning) throw new SakertFel('saknas', 404);
    return tagning;
  };
  // Före låset, så att ett gissat id aldrig låser en dealer.
  await tagningen();
  await taDealernsLas(tx, dealerId, 'ensamt');
  const { original, bearbetad, borttagen } = await tagningen();
  if (borttagen) return { utfall: 'redan' };
  const filer = [original, ...(bearbetad === null ? [] : [bearbetad]), ...(await lasStillbilder(tx, id)).map(({ filId }) => filId)];
  // Dealerns lås stoppar inte en annan dealer som har samma fil. Filernas rader gör det, i samma ordning som i begarRadering.
  await tx.query('SELECT FROM studio.assets WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [filer]);
  const klipp = await lasTagningensKlipp(tx, { id, dealerId });
  if (klipp.length > 0) return { utfall: 'anvands', klipp };
  const { rows: delade } = await tx.query<{ fil: string }>(
    `SELECT f.fil FROM studio.film_takes t CROSS JOIN LATERAL (
      SELECT unnest(ARRAY[t.original_asset_id, t.processed_asset_id]) UNION ALL SELECT s.asset_id FROM studio.film_take_stills s WHERE s.take_id = t.id
    ) AS f (fil) WHERE t.id <> $1 AND t.removed_at IS NULL AND f.fil = ANY($2::uuid[])`,
    [id, filer],
  );
  const kvar = new Set(delade.map(({ fil }) => fil));
  await laggTill(tx, 'UPDATE studio.film_takes SET removed_at = now(), removed_by = $2 WHERE id = $1 RETURNING id', [id, av]);
  await begarRadering(tx, { ids: filer.filter((fil) => !kvar.has(fil)) });
  return { utfall: 'borttagen' };
}
