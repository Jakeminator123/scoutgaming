// En filmdealer till proven. Fixturen har ingen: raderna läggs in här, med fixturens schema och scen.
import { ID } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';

const { scen1 } = ID.scener;
const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;

/** Filernas id och sökväg. Allt utom filmen och kortspåret är underlag. */
export const FILMFIL = {
  original: { id: nyttId(971), path: 'prov/film/original.mp4' },
  referens: { id: nyttId(972), path: 'prov/film/referens.mp4' },
  bearbetad: { id: nyttId(973), path: 'prov/film/bearbetad.mp4' },
  film: { id: nyttId(974), path: 'prov/film/klipp-1.mp4' },
  spar: { id: nyttId(975), path: 'prov/film/klipp-1.json' },
};
export const FILMDEALER = nyttId(976);
/** Två klipp. Bara det första ligger i filmdealerns version 1. */
export const KLIPP = { forsta: nyttId(977), andra: nyttId(978) };

export async function laggIn(fragare: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await fragare.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}

/** Kopierar raderna i urvalet, med några värden utbytta. */
export const kopiera = (fragare: Fragare, tabell: string, urval: string, andrat: Rad): Promise<unknown> =>
  fragare.query(`INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM ${tabell} r WHERE ${urval}`, [JSON.stringify(andrat)]);

/** En ny version av fixturens första scen, med några värden utbytta. */
export const scenversion = (fragare: Fragare, version: number, andrat: Rad = {}): Promise<unknown> =>
  kopiera(fragare, 'studio.scene_versions', `r.scene_id = '${scen1}' AND r.version = 1`, { version, ...andrat });

export const UTAN_DOCKA = { dealer_id: null, dealer_version: null, bake_version: null };
export const somFilm = (version: number): Rad =>
  ({ ...UTAN_DOCKA, dealer_kind: 'film', film_dealer_id: FILMDEALER, film_dealer_version: version });
export const SOM_STILLBILD: Rad = { ...UTAN_DOCKA, dealer_kind: 'stillbild', schedule_id: null, schedule_version: null };

/** Ett klipp i en version av filmdealern. */
export const iVersion = (fragare: Fragare, version: number, position: number, clip_id: string, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.film_dealer_clips', { dealer_id: FILMDEALER, dealer_version: version, position, clip_id, ...andrat });

/** En ny version av filmdealern, utan klipp. */
export const nyVersion = (fragare: Fragare, version: number, andrat: Rad = {}): Promise<unknown> =>
  kopiera(fragare, 'studio.film_dealer_versions', `r.dealer_id = '${FILMDEALER}' AND r.version = 1`, { version, ...andrat });

export const nyttKlipp = (fragare: Fragare, id: string, andrat: Rad = {}): Promise<unknown> =>
  kopiera(fragare, 'studio.film_clips', `r.id = '${KLIPP.forsta}'`, { id, ...andrat });

/** Filmdealern i version 1 med ett klipp, och ett klipp till som ingen version har. Ingen scen pekar på den. */
export async function laggInFilm(fragare: Fragare): Promise<void> {
  for (const { id, path } of Object.values(FILMFIL)) {
    await laggIn(fragare, 'studio.assets', {
      id, kind: 'filmklipp', store: 'blob', path, sha256: 'a'.repeat(64), bytes: 1, content_type: path.endsWith('.json') ? 'application/json' : 'video/mp4',
    });
  }
  await laggIn(fragare, 'studio.dealers', { id: FILMDEALER, kind: 'film', slug: 'filmdealer-1', label: 'Filmdealer 1' });
  await fragare.query(
    `INSERT INTO studio.film_dealer_versions (dealer_id, version, table_shape, camera, schedule_id, schedule_version)
     SELECT $1, 1, m.table_shape, 'kamera-1', m.id, m.version FROM studio.scene_versions s
       JOIN studio.motion_schedules m ON m.id = s.schedule_id AND m.version = s.schedule_version
     WHERE s.scene_id = $2 AND s.version = 1`, [FILMDEALER, scen1]);
  await fragare.query(
    `INSERT INTO studio.film_clips (id, dealer_id, action, seat, hand, card, start_anchor, start_anchor_version, end_anchor, end_anchor_version,
       original_asset_id, first_frame, last_frame, motion_id, motion_version, motion_first_frame, motion_last_frame, handover_frame, method,
       release_frame, track_asset_id, frames, fps, camera, table_shape, crop, transparency, generation, reference_asset_id,
       processed_asset_id, film_asset_id)
     SELECT $1, dealer_id, 'ge-kort', 1, 1, 1, 'A2.3', 'ankare-1', 'A2.3', 'ankare-1',
       $2, 10, 57, i.motion_id, i.motion_version, 0, 44, 20, 'docka-filmad',
       30, $3, 48, 24, camera, table_shape, '{}', 'mask', 'generation-1', $4,
       $5, $6
     FROM studio.film_dealer_versions JOIN studio.motion_schedule_items i USING (schedule_id, schedule_version) WHERE i.position = 2`,
    [KLIPP.forsta, FILMFIL.original.id, FILMFIL.spar.id, FILMFIL.referens.id, FILMFIL.bearbetad.id, FILMFIL.film.id]);
  await nyttKlipp(fragare, KLIPP.andra, { card: 2 });
  await iVersion(fragare, 1, 1, KLIPP.forsta);
}
