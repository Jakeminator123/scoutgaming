// Läsningen av scenerna, och skrivningen av en scen med en stillbild. Bara för servern. Läsningarna håller sig till de
// kolumner som rollen webb får läsa. Skrivningen görs av rollen studio.
//
// Varje läsning är en enda fråga, så att svaret aldrig blandar två lägen. Filer läses bara genom vyn studio.scene_files: den
// visar bara det som en låst scenversion får visa, och aldrig ett underlag eller en fil på väg bort.
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { lasFilerForPekare, lasScenensFiler } from '@scout/grund-filer/pekare';
import { text } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Bolagsval, Bordsscen, Placering, Scenunderlag, Scenval } from './format.ts';
import { scenbrister } from './kontroll.ts';
import {
  bolagsvalUr, scenUr, scenvalUr, underlagUr, type Filadress, type Listrad, type Scenrad, type Underlagsrad, type Valrad,
} from './ur-rad.ts';

export type { Filadress } from './ur-rad.ts';

// Delarna nedan läses alltid tillsammans med studio.scene_versions s, studio.table_designs t och studio.backgrounds b.
const SCENRAD = `
  s.scene_id, s.version, s.dealer_kind AS slag, s.placement,
  coalesce(s.dealer_id, s.film_dealer_id) AS dealer_id,
  coalesce(s.dealer_version, s.film_dealer_version) AS dealer_version,
  jsonb_build_object('id', t.id, 'namn', t.label, 'form', t.table_shape, 'filt', t.felt, 'tryck', t.print, 'tra', t.surface) AS bord,
  jsonb_build_object('slag', b.kind, 'farg', b.colour, 'horisont', b.horizon, 'ljusstyrka', b.brightness, 'oskarpa', b.blur,
    'ljus', b.light, 'vridning', b.rotation, 'speglad', b.mirrored) AS bakgrund,
  (SELECT jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)
    FROM studio.table_props p WHERE p.id = s.shoe_id) AS sko,
  (SELECT jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)
    FROM studio.table_props p WHERE p.id = s.discard_id) AS slask,
  -- Scenen pekar på stolens fil. Stolen är tillbehöret med samma fil, och den första om de är flera.
  (SELECT jsonb_build_object('id', p.id, 'namn', p.label, 'slag', p.kind, 'form', p.table_shape)
    FROM studio.table_props p WHERE p.kind = 'stol' AND p.asset_id = s.chair_asset_id
    ORDER BY p.created_at, p.id LIMIT 1) AS stol,
  (SELECT jsonb_object_agg(f.part, jsonb_build_object('store', f.store, 'path', f.path))
    FROM studio.scene_files f
    WHERE f.scene_id = s.scene_id AND f.scene_version = s.version
      AND f.part IN ('dealer_desktop', 'background', 'background_mobile', 'still')) AS filer`;

// Den sämsta rätten bland det som kan spelas. Det bortvalda spelas aldrig. Utan rader är rätten oklar.
const RATTIGHET = `
  CASE s.dealer_kind WHEN 'stillbild' THEN 'cleared' ELSE (
    SELECT CASE WHEN bool_or(r.rights = 'blocked') THEN 'blocked' WHEN bool_and(r.rights = 'cleared') THEN 'cleared' ELSE 'unclear' END
    FROM (
      SELECT m.rights FROM studio.motion_schedule_items i
      JOIN studio.motion_versions m ON m.motion_id = i.motion_id AND m.version = i.motion_version
      WHERE s.dealer_kind = 'docka' AND i.schedule_id = s.schedule_id AND i.schedule_version = s.schedule_version
        AND i.choice <> 'bortvald'
      UNION ALL
      SELECT c.rights FROM studio.film_dealer_clips k
      JOIN studio.film_clips c ON c.id = k.clip_id
      WHERE k.dealer_id = s.film_dealer_id AND k.dealer_version = s.film_dealer_version AND k.choice <> 'bortvald'
    ) r
  ) END AS rattighet`;

// Den högsta versionen med en godkänd dealer. En stillbild har ingen dealer att godkänna.
const SENASTE_GODKANDA = `
  s.version = (
    SELECT max(v.version) FROM studio.scene_versions v
    LEFT JOIN studio.dealer_versions d ON d.dealer_id = v.dealer_id AND d.version = v.dealer_version
    LEFT JOIN studio.film_dealer_versions g ON g.dealer_id = v.film_dealer_id AND g.version = v.film_dealer_version
    WHERE v.scene_id = s.scene_id AND (v.dealer_kind = 'stillbild' OR d.review = 'approved' OR g.review = 'approved')
  )`;

/**
 * Scenen som spelaren får den, eller null när versionen saknas eller inte går att visa. Prövar varken behörighet,
 * tilldelning eller status: ett spel som redan använder scenen fortsätter. Den som anropar har prövat spelaren.
 */
export async function lasPublikScen(db: Las, sceneId: string, version: number, adress: Filadress): Promise<Bordsscen | null> {
  const { rows } = await db.query<Scenrad>(
    `SELECT ${SCENRAD}
    FROM studio.scene_versions s
    JOIN studio.table_designs t ON t.id = s.table_design_id
    JOIN studio.backgrounds b ON b.id = s.background_id
    WHERE s.scene_id = $1 AND s.version = $2`,
    [sceneId, version],
  );
  return rows[0] ? scenUr(rows[0], adress) : null;
}

/** Utan id:n: alla aktiva scener. Med id:n: just de scenerna, också pensionerade. */
async function lasLista(db: Las, sceneIds: readonly string[] | null, adress: Filadress): Promise<readonly Scenval[]> {
  const { rows } = await db.query<Listrad>(
    `SELECT s.scene_id, s.version, n.label AS namn, s.dealer_kind AS slag, ${RATTIGHET},
      (SELECT jsonb_build_object('store', f.store, 'path', f.path) FROM studio.scene_files f
        WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.part = 'still') AS stillbild
    FROM studio.scene_versions s
    JOIN studio.scenes n ON n.id = s.scene_id
    WHERE CASE WHEN $1::uuid[] IS NULL THEN n.status = 'active' ELSE n.id = ANY ($1::uuid[]) END AND ${SENASTE_GODKANDA}`,
    [sceneIds],
  );
  return scenvalUr(rows, adress);
}

/** De scener som har en godkänd version, i den senaste godkända. Pensionerade är med, eftersom ett spel kan använda dem. */
export async function lasScenval(db: Las, sceneIds: readonly string[], adress: Filadress): Promise<readonly Scenval[]> {
  return sceneIds.length === 0 ? [] : lasLista(db, sceneIds, adress);
}

/** Alla aktiva scener. Bara för chefens sidor. */
export function lasAllaScener(db: Las, adress: Filadress): Promise<readonly Scenval[]> {
  return lasLista(db, null, adress);
}

/**
 * Dealers, bakgrunder och bord ur bolagets tilldelade scener. Ett okänt bolag ger tre tomma listor. `operatorId` kommer ur
 * sessionen eller spelets version, aldrig ur webbläsaren.
 */
export async function lasBolagsval(db: Las, operatorId: string, adress: Filadress): Promise<Bolagsval> {
  const { rows } = await db.query<Valrad>(
    `SELECT ${SCENRAD}, ${RATTIGHET}, n.label AS namn, b.id AS bakgrund_id, b.label AS bakgrundsnamn,
      (SELECT e.label FROM studio.dealers e WHERE e.id = coalesce(s.dealer_id, s.film_dealer_id)) AS dealernamn
    FROM publish.operator_scenes o
    JOIN studio.scenes n ON n.id = o.scene_id
    JOIN studio.scene_versions s ON s.scene_id = o.scene_id
    JOIN studio.table_designs t ON t.id = s.table_design_id
    JOIN studio.backgrounds b ON b.id = s.background_id
    WHERE o.operator_id = $1 AND o.revoked_at IS NULL AND n.status = 'active' AND ${SENASTE_GODKANDA}
    ORDER BY o.granted_at, o.scene_id`,
    [operatorId],
  );
  return bolagsvalUr(rows, adress);
}

// Får scenen läggas ut? ------------------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const STORSTA_VERSION = 2_147_483_647;

/**
 * Underlaget för `provaScen`. `valtBord` är bordet som bolaget valde, och null är scenens eget. En okänd scenversion och ett
 * okänt bord ger felet saknas. Så gör också ett värde med fel form, som annars hade fällt hela transaktionen.
 *
 * Det valda bordets fil räknas som borta när ingen låst scen visar den: rollen webb ser filer bara genom vyn. Ett bord som
 * bolaget får välja står alltid i en låst scen.
 */
export async function lasScenunderlag(tx: Tx, sceneId: string, version: number, valtBord: string | null): Promise<Scenunderlag> {
  const giltigt = UUID.test(sceneId) && (valtBord === null || UUID.test(valtBord))
    && Number.isInteger(version) && version >= 1 && version <= STORSTA_VERSION;
  if (!giltigt) throw new SakertFel('saknas', 404);
  const { rows: [rad] } = await tx.query<Underlagsrad>(
    `SELECT ${SCENRAD}, ${RATTIGHET}, s.chair_asset_id IS NOT NULL AS har_stol, v.table_shape AS vald_form,
      ARRAY(
        SELECT d.part FROM (VALUES
          ('background', b.asset_id), ('background_mobile', b.mobile_asset_id), ('table', t.asset_id),
          ('shoe', (SELECT p.asset_id FROM studio.table_props p WHERE p.id = s.shoe_id)),
          ('discard', (SELECT p.asset_id FROM studio.table_props p WHERE p.id = s.discard_id)),
          ('chair', s.chair_asset_id), ('still', s.still_asset_id)
        ) AS d (part, asset_id)
        WHERE d.asset_id IS NOT NULL
        EXCEPT
        SELECT f.part FROM studio.scene_files f WHERE f.scene_id = s.scene_id AND f.scene_version = s.version
      ) || CASE WHEN v.asset_id IS NULL OR EXISTS (
        SELECT FROM studio.scene_files f WHERE f.part = 'table' AND f.asset_id = v.asset_id
      ) THEN '{}'::text[] ELSE '{valt_bord}'::text[] END AS borta,
      ARRAY(
        SELECT f.part FROM studio.scene_files f
        WHERE f.scene_id = s.scene_id AND f.scene_version = s.version AND f.store <> 'public'
          AND f.part IN ('background', 'background_mobile', 'table', 'shoe', 'discard', 'chair', 'still')
      ) || CASE WHEN EXISTS (
        SELECT FROM studio.scene_files f WHERE f.part = 'table' AND f.asset_id = v.asset_id AND f.store <> 'public'
      ) THEN '{valt_bord}'::text[] ELSE '{}'::text[] END AS privata
    FROM studio.scene_versions s
    JOIN studio.table_designs t ON t.id = s.table_design_id
    JOIN studio.backgrounds b ON b.id = s.background_id
    LEFT JOIN studio.table_designs v ON v.id = $3
    WHERE s.scene_id = $1 AND s.version = $2`,
    [sceneId, version, valtBord],
  );
  if (!rad || (valtBord !== null && rad.vald_form === null)) throw new SakertFel('saknas', 404);
  return underlagUr(rad);
}

// Skrivningen, som rollen studio ----------------------------------------------------------------------------------------

/** Samma id och namn en gång till ger `fanns`, vem som än skapade scenen. Ett annat namn ger felet inaktuell. */
export async function skapaScen(tx: Tx, scen: { id: string; namn: string; skapadAv: string }): Promise<'ny' | 'fanns'> {
  if (text(120)(scen.namn) !== null) throw new SakertFel('ogiltigt', 422);
  const { rows: nya } = await tx.query(
    'INSERT INTO studio.scenes (id, label, created_by) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id',
    [scen.id, scen.namn, scen.skapadAv],
  );
  if (nya.length > 0) return 'ny';
  const { rows: [finns] } = await tx.query<{ label: string }>('SELECT label FROM studio.scenes WHERE id = $1', [scen.id]);
  if (finns?.label !== scen.namn) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/**
 * Skriver en låst version av slaget stillbild och prövar den i samma transaktion. Den som anropar rullar tillbaka allt vid
 * ett fel. `stol` och `stillbild` är filer i studio.assets, och de andra är rader. Samma innehåll en gång till ger `fanns` och
 * prövas också. Annat innehåll på samma version ger felet inaktuell, och en scen med brister ger ogiltigt.
 */
export async function frysStillbild(
  tx: Tx,
  scen: {
    sceneId: string; version: number; bord: string; bakgrund: string; sko: string; slask: string;
    stol: string | null; stillbild: string | null; skapadAv: string;
  },
): Promise<'ny' | 'fanns'> {
  const { sceneId, version, bord, bakgrund, sko, slask, stol, stillbild, skapadAv } = scen;
  await lasFilerForPekare(tx, [
    ...(stol === null ? [] : [{ id: stol, slag: 'bord' as const }]),
    ...(stillbild === null ? [] : [{ id: stillbild, slag: 'scener' as const }]),
  ]);
  const placering: Placering = { mattversion: MATT.version, platsversion: PLATSVERSION };
  const innehall = [sceneId, version, bord, bakgrund, sko, slask, stol, stillbild, JSON.stringify(placering)];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.scene_versions (scene_id, version, dealer_kind, table_design_id, background_id, shoe_id, discard_id,
      chair_asset_id, still_asset_id, placement, created_by)
    VALUES ($1, $2, 'stillbild', $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
    ON CONFLICT (scene_id, version) DO NOTHING RETURNING version`,
    [...innehall, skapadAv],
  );
  if (nya.length === 0) {
    const { rows: [finns] } = await tx.query<{ lika: boolean }>(
      `SELECT (dealer_kind, table_design_id, background_id, shoe_id, discard_id, chair_asset_id, still_asset_id, placement)
        IS NOT DISTINCT FROM ('stillbild', $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::uuid, $9::jsonb) AS lika
      FROM studio.scene_versions WHERE scene_id = $1 AND version = $2`,
      innehall,
    );
    if (!finns?.lika) throw new SakertFel('inaktuell', 409);
  }
  // Bakgrundens, bordets, skons och slaskens filer registrerades tidigare. Utan låset kan en av dem begäras bort just nu.
  await lasScenensFiler(tx, { sceneId, version });
  if (scenbrister(await lasScenunderlag(tx, sceneId, version, null)).length > 0) throw new SakertFel('ogiltigt', 422);
  return nya.length > 0 ? 'ny' : 'fanns';
}
