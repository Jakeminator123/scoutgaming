// Vilka spel som använder en scenversion: de som visar den nu, och de där ett bord eller en runda spelar klart en äldre version.
import { type Aktor, kravBehorighet } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import { MAX_CHEFSBYTE } from '../tak.ts';
import type { Scenversion, Spel, Spelanvandning } from '../typer.ts';
import { iOrdning } from './folj.ts';
import { SPELKALLA, SPELKOLUMNER, STORSTA_VERSION, tolkaId } from './gemensamt.ts';
import { inomTaket } from './lobby.ts';

/**
 * Spelen i alla bolag, också utkast, pausade och ett avstängt bolags. Ett borttaget spel är med bara så länge en runda är
 * oavgjord. Ett stilla bord i en äldre version räknas tills någon sätter sig, för först då byter det version.
 *
 * Svaret får avgöra om en fil raderas. Därför ger fel form ogiltigt och en scenversion som inte finns saknas: ett tomt svar
 * betyder alltid att inget spel använder någon av dem. Går bara som rollen studio, den enda som når de äldre versionerna.
 */
export async function lasAnvandning(tx: Tx, aktor: Aktor, scenversioner: readonly Scenversion[]): Promise<readonly Spelanvandning[]> {
  await kravBehorighet(tx, aktor, null, 'spel.lasa_alla');
  const fragan = scenversioner.map(kravScenversion);
  if (fragan.length === 0) return [];
  const varden = [fragan.map(({ sceneId }) => sceneId), fragan.map(({ sceneVersion }) => sceneVersion)];
  const { rows: okanda } = await tx.query(
    `SELECT f.id FROM unnest($1::uuid[], $2::integer[]) AS f (id, version)
     WHERE NOT EXISTS (SELECT FROM studio.scene_versions s WHERE s.scene_id = f.id AND s.version = f.version) LIMIT 1`,
    varden,
  );
  if (okanda.length > 0) throw new PubliceringsFel('saknas');

  // En enda sats, så att spelets version och de äldre är lästa i samma ögonblick också i en skrivande transaktion.
  const { rows } = await tx.query<Spel & Omit<Spelanvandning, 'spel'>>(
    `WITH haft AS (
       SELECT n.game_id, n.version, n.scene_id, n.scene_version FROM publish.game_versions n
       WHERE (n.scene_id, n.scene_version) IN (SELECT f.id, f.version FROM unnest($1::uuid[], $2::integer[]) AS f (id, version))
     ), aldre AS (
       SELECT i.game_id, i.game_version FROM publish.older_versions_in_use(ARRAY(SELECT DISTINCT h.game_id FROM haft h)) i
     )
     SELECT ${SPELKOLUMNER}, json_build_object('id', o.id, 'slug', o.slug, 'namn', o.name) AS bolag,
       json_agg(json_build_object('version', h.version, 'sceneId', h.scene_id, 'sceneVersion', h.scene_version,
         'visas', g.status <> 'removed' AND h.version = g.current_version) ORDER BY h.version) AS versioner
     ${SPELKALLA}
     JOIN identity.operators o ON o.id = g.operator_id
     JOIN haft h ON h.game_id = g.id
     WHERE (g.status <> 'removed' AND h.version = g.current_version)
       OR (h.game_id, h.version) IN (SELECT i.game_id, i.game_version FROM aldre i)
     GROUP BY g.id, a.address, o.id`,
    varden,
  );
  const svar = iOrdning(rows, ({ bolag }) => bolag.namn).map(({ bolag, versioner, ...spel }) => ({ bolag, spel, versioner }));
  return inomTaket(svar, MAX_CHEFSBYTE);
}

function kravScenversion({ sceneId, sceneVersion }: Scenversion): Scenversion {
  const id = tolkaId(sceneId);
  if (id === null || !Number.isInteger(sceneVersion) || sceneVersion < 1 || sceneVersion > STORSTA_VERSION) throw new PubliceringsFel('ogiltigt');
  return { sceneId: id, sceneVersion };
}
