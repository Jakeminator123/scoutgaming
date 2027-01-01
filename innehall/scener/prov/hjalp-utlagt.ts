// Det som proven av sparaScenversion delar: Standarddealern och en sparad scen som går att låsa.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { ID, NU } from '@scout/prov-fixtur';
import type { Scenutkast } from '../format.ts';
import { skapaUtkast, sparaUtkast, stillbildsId } from '../lagring.ts';
import { fastId } from '../rader.ts';
import { fixturdocka, kopiera, laggIn, medScener, publikDocka, raden } from './hjalp.ts';

export const SCEN = '00000000-0000-4000-8000-0000000021ab';
export const DEALERN = fastId('dealer', 'standard');
export const LISTAN = fastId('schema', 'standard-1');
export const VALEN: Scenutkast = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'klar', slask: 'klar' };

/** En godkänd version av Standarddealern med egna publika filer, se publikDocka. */
export const nyDocka = async (pool: Databaspool, nr: number, version: number, bakade?: readonly string[]): Promise<void> =>
  publikDocka(pool, nr, DEALERN, version, { fran: await fixturdocka(pool, 1), ...(bakade && { bakade }) });

/** Standarddealern i version 2 med publika filer, standardlistan med fixturens två rörelser, och en sparad scen. */
export async function medUtkast(t: TestContext, utkast: Scenutkast = VALEN) {
  const { pool, webb, studio } = await medScener(t);
  await laggIn(pool, 'studio.dealers', { id: DEALERN, kind: 'docka', slug: 'standard', label: 'Standarddealern', status: 'ready' });
  await nyDocka(pool, 2000, 2);
  const { id } = await raden(pool, 'studio.motion_schedules', 'version = 1');
  await kopiera(pool, 'studio.motion_schedules', `r.id = '${String(id)}'`, { id: LISTAN });
  await kopiera(pool, 'studio.motion_schedule_items', `r.schedule_id = '${String(id)}'`, { schedule_id: LISTAN });
  await transaktion(studio, (tx) => skapaUtkast(tx, { sceneId: SCEN, namn: 'Provscen', utkast, skapadAv: ID.konton.scout, nu: NU }));
  return { pool, webb, studio };
}

/** Sparar andra val, eller samma med ett nytt namn. */
export const sparaUtkastet = async (studio: Databaspool, expectedRevision: number, utkast: Scenutkast, namn = 'Provscen'): Promise<void> => {
  const { utfall } = await transaktion(studio, (tx) => sparaUtkast(tx, { sceneId: SCEN, namn, utkast, expectedRevision, nu: NU }));
  assert.equal(utfall, 'sparat');
};

/** Bilden som rutten hade sparat den för sparningen. */
export async function nyBild(studio: Databaspool, revision: number, tecken: string, andrat: Partial<Fil> = {}, scen = SCEN): Promise<Fil> {
  const [id, sha256] = [stillbildsId(scen, revision), tecken.repeat(64)];
  const fil: Fil = {
    id, slag: 'scener', store: 'public', path: filsokvag(andrat.slag ?? 'scener', id, sha256, 'image/jpeg'), sha256, bytes: 1, contentType: 'image/jpeg', personId: null, ...andrat,
  };
  return transaktion(studio, (tx) => registreraFil(tx, fil));
}
