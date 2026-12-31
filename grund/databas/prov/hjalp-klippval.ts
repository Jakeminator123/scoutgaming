// Klippkort, klippval och ett eget schema för en påhittad person ur hjalp-person.ts. Personens namn står i varje text, och
// adressformen i slutordet, så att ett prov ser om något är kvar efter raderingen. Numren 401 till 404 i personens serie är tagna.
import { ID } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import type { Person } from './hjalp-person.ts';

/** Kortets sju fält. */
export const KORT: Rad = { action: 'ge-kort', seat: 1, hand: 1, card: 1, direction: null, start_anchor: 'A2.3', end_anchor: 'A2.3' };
/** Ett kort utan mål. */
export const VILA: Rad = { ...KORT, action: 'vila', seat: null, hand: null, card: null };
export const UTAN_PLATS: Rad = Object.fromEntries(Object.keys(KORT).map((falt) => [falt, null]));
export const TOMMA_TEXTER: Rad = { description: null, mood: null, suffix: null };
export const RADERAT: Rad = { removed_at: '2026-01-02', removed_by: ID.konton.scout };
export const AVTRYCK = 'c'.repeat(64);

export const nyttKort = (fragare: Fragare, p: Person, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.clip_cards', {
    id: p.id(nr), dealer_id: p.dealer, ...KORT, description: `${p.namn} ler mot spelaren`, mood: p.namn, ...andrat,
  });

/** Dockans val: en variant av personens egen rörelse. */
export const rorelseval = (fragare: Fragare, p: Person, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.clip_choices', {
    id: p.id(nr), dealer_id: p.dealer, motion_id: p.rorelse, motion_version: 1, sha256: AVTRYCK, ...KORT, choice: 'variant', frequency: 'ibland',
    suffix: p.adress, description: `${p.namn} tappar kortet`, mood: p.namn, ...andrat,
  });

/** Filmdealerns val: förvalet på sitt kort. */
export const filmval = (fragare: Fragare, p: Person, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.clip_choices', {
    id: p.id(nr), dealer_id: p.filmdealer, clip_id: p.klipp, sha256: AVTRYCK, ...KORT, choice: 'forval', description: `${p.namn} nickar`,
    mood: p.namn, ...andrat,
  });

/** En version till av personens rörelse. Varje version är ett eget klipp. */
export const nyRorelseversion = (fragare: Fragare, p: Person, version: number): Promise<unknown> =>
  kopiera(fragare, 'studio.motion_versions', `r.motion_id = '${p.rorelse}' AND r.version = 1`, { version });

/** En version av dealerns eget schema, utan rader. Det har dealerns id. */
export const egetSchema = (fragare: Fragare, p: Person, version: number): Promise<unknown> =>
  kopiera(fragare, 'studio.motion_schedules', `r.id = '${p.schema}' AND r.version = 1`, { id: p.dealer, version });

/** En rad i det egna schemat. */
export const schemarad = (fragare: Fragare, p: Person, position: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.motion_schedule_items', {
    schedule_id: p.dealer, schedule_version: 1, position, level: 1, action: 'vinka', required: false, motion_id: p.rorelse, motion_version: 1, ...andrat,
  });

/** Ett kort, ett val för en rörelse, ett för ett filmklipp, ett raderat val, och dealerns eget schema, som har dealerns id. */
export async function laggInKlippval(fragare: Fragare, p: Person): Promise<void> {
  await nyttKort(fragare, p, 401);
  await rorelseval(fragare, p, 402);
  await filmval(fragare, p, 403);
  await nyRorelseversion(fragare, p, 2);
  await rorelseval(fragare, p, 404, { motion_version: 2, ...TOMMA_TEXTER, ...RADERAT });
  await egetSchema(fragare, p, 1);
  await schemarad(fragare, p, 1, { choice: 'variant', description: `${p.namn} vinkar`, mood: p.namn, suffix: p.adress });
}
