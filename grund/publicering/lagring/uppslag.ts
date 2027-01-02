// Från adress till spel, och från spel till version.
import type { Las } from '@scout/grund-databas';
import { lasSpeladress, speladress, type Speltyp } from '../adress.ts';
import { PubliceringsFel } from '../fel.ts';
import type { Spellage, Spelversion } from '../typer.ts';
import { medLagringsfel, STORSTA_VERSION, tolkaId } from './gemensamt.ts';
import { SPELBART } from './spelbart.ts';

/** Granser ur en rad i publish.game_versions, som heter v i frågan. Beloppen är säkra heltal, så JSON återger dem exakt. */
export const GRANSER = `json_build_object('forval', v.limit_preset, 'minMinor', v.min_minor, 'maxMinor', v.max_minor,
  'sidoMaxMinor', v.side_max_minor, 'pafyllningMinor', v.refill_minor, 'markerMinor', v.chips_minor)`;

type Aktuell = { version: Spelversion; lage: Spellage; oppet: boolean };

/** Allt som inte leder till ett spelbart spel ger saknas, också ett lagringsfel. Bara felets orsak skiljer dem. */
export async function slaUppAdress(
  db: Las,
  sokvag: string,
): Promise<{ traff: 'spel'; gameId: string } | { traff: 'flyttad'; adress: string }> {
  const del = lasSpeladress(sokvag);
  if (!del) throw new PubliceringsFel('saknas');
  try {
    return await medLagringsfel(async () => {
      // a är namnet i adressen, nu eller förut, och nu är spelets nuvarande.
      const { rows } = await db.query<{ gameId: string; spel: Speltyp; bord: string }>(
        `SELECT g.id AS "gameId", g.kind AS spel, nu.address AS bord
         FROM identity.operators o
         JOIN publish.game_addresses a ON a.operator_id = o.id AND a.address = $2
         JOIN publish.games g ON g.operator_id = a.operator_id AND g.id = a.game_id
         JOIN publish.game_addresses nu ON nu.operator_id = g.operator_id AND nu.game_id = g.id AND nu.state = 'current'
         WHERE o.slug = $1 AND ${SPELBART}`,
        [del.bolag, del.bord],
      );
      const [rad] = rows;
      if (!rad) throw new PubliceringsFel('saknas');
      // Byggs av delarna, så att målet aldrig kan vara något annat än en adress hos oss.
      const adress = speladress({ bolag: del.bolag, spel: rad.spel, bord: rad.bord });
      return adress === sokvag ? { traff: 'spel', gameId: rad.gameId } : { traff: 'flyttad', adress };
    });
  } catch (fel) {
    // Ett 503 hade sagt att adressen har rätt form. Loggen ser lagringsfelet som orsak.
    if (fel instanceof PubliceringsFel && fel.kod === 'lagring') throw new PubliceringsFel('saknas', { orsak: fel });
    throw fel;
  }
}

/**
 * Den angivna versionen, eller pekarens när version är null. Rollen spelserver kör frågan och når bara de här tre
 * tabellerna.
 */
async function lasVersion(db: Las, gameId: string, version: number | null): Promise<Aktuell | null> {
  const id = tolkaId(gameId);
  if (id === null) return null;
  const { rows } = await db.query<Spelversion & Omit<Aktuell, 'version'>>(
    `SELECT g.id AS "gameId", g.operator_id AS "operatorId", g.kind AS spel, g.currency AS valuta, v.version,
       v.language AS sprak, v.scene_id AS "sceneId", v.scene_version AS "sceneVersion",
       v.background_id AS "backgroundId", v.table_design_id AS "tableDesignId",
       v.own_table_design_id AS "ownTableDesignId", ${GRANSER} AS granser,
       json_build_object('insatsMs', v.bet_ms, 'beslutMs', v.action_ms, 'ledMs', v.lead_ms, 'kortMs', v.card_ms) AS tider,
       g.status AS lage, (${SPELBART}) AS oppet
     FROM publish.games g
     JOIN identity.operators o ON o.id = g.operator_id
     JOIN publish.game_versions v ON v.game_id = g.id AND v.version = coalesce($2::integer, g.current_version)
     WHERE g.id = $1`,
    [id, version],
  );
  const [rad] = rows;
  if (!rad) return null;
  const { lage, oppet, ...resten } = rad;
  return { version: resten, lage, oppet };
}

/** Den nuvarande versionen av ett spel som är spelbart nu, för bordssidan. Annars saknas. */
export async function lasSpelstart(db: Las, gameId: string): Promise<Spelversion> {
  const nu = await lasAktuellVersion(db, gameId);
  if (!nu?.oppet) throw new PubliceringsFel('saknas');
  return nu.version;
}

/** En fryst version, i alla lägen. */
export async function lasSpelversion(db: Las, gameId: string, version: number): Promise<Spelversion> {
  // Ett tal utanför databasens hade gett ett databasfel, och null hade gett den nuvarande versionen.
  const giltig = Number.isInteger(version) && version >= 1 && version <= STORSTA_VERSION;
  const fryst = giltig ? await medLagringsfel(() => lasVersion(db, gameId, version)) : null;
  if (!fryst) throw new PubliceringsFel('saknas');
  return fryst.version;
}

/**
 * Dealern som en fryst version visar: scenversionens docka eller filmdealer. null: scenen är en stillbild och har ingen.
 * Versionen ändras aldrig, så svaret gäller för gott.
 */
export async function lasVersionensDealer(db: Las, gameId: string, version: number): Promise<string | null> {
  const id = tolkaId(gameId);
  if (id === null || !Number.isInteger(version) || version < 1 || version > STORSTA_VERSION) throw new PubliceringsFel('saknas');
  const { rows: [rad] } = await medLagringsfel(() => db.query<{ dealerId: string | null }>(
    `SELECT coalesce(s.dealer_id, s.film_dealer_id) AS "dealerId" FROM publish.game_versions v
     JOIN studio.scene_versions s ON s.scene_id = v.scene_id AND s.version = v.scene_version
     WHERE v.game_id = $1 AND v.version = $2`,
    [id, version],
  ));
  if (!rad) throw new PubliceringsFel('saknas');
  return rad.dealerId;
}

/**
 * Pekarens version oavsett läge. null: spelet finns inte eller saknar version. oppet är sant när spelet är spelbart,
 * samma prövning som i lobbyn och spelstarten.
 */
export async function lasAktuellVersion(
  db: Las,
  gameId: string,
): Promise<{ version: Spelversion; lage: Spellage; oppet: boolean } | null> {
  return medLagringsfel(() => lasVersion(db, gameId, null));
}
