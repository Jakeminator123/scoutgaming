// Läsningen av scenerna. Bara för servern, och bara läsning. Kolumnerna är de som rollen webb får läsa.
//
// Varje dörr är en enda fråga, så att svaret aldrig blandar två lägen. Filer läses bara genom vyn studio.scene_files: den
// visar bara det som en låst scenversion får visa, och aldrig ett underlag eller en fil på väg bort.
import type { Las } from '@scout/grund-databas';
import type { Bolagsval, Bordsscen, Scenval } from './format.ts';
import { bolagsvalUr, scenUr, scenvalUr, type Filadress, type Listrad, type Scenrad, type Valrad } from './ur-rad.ts';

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
