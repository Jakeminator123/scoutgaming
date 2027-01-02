// Standarddealern med en lista som går att spela, till proven av dealerns egna klippval och av ett klipp som raderas.
import assert from 'node:assert/strict';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { MATT } from '@scout/innehall-bord/matt';
import { BORDETS_TIDER, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippkort, Klippval, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { frysSchema, sparaKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { rorelseId } from '@scout/innehall-rorelsescheman/rorelse-id';
import { lasDockansLista } from '../lagring.ts';
import { DEALERN, LISTAN as LISTANS_ID } from './hjalp-utlagt.ts';
import { fixturdocka, kopiera, laggIn, nyFil, nyttId, publikDocka } from './hjalp.ts';

export const LISTAN = { id: LISTANS_ID, version: 1 };

/** Den minsta listan som går att spela: vilan, vägen till skon och hem, och ett kort. Titta är frivillig. */
const KORTEN = { vila: 'A1 A1', titta: 'A1 A1', 'till-skon': 'A1 A2.3', 'fran-skon': 'A2.3 A1', 'ge-kort': 'A2.3 A2.3' } as const;
export type Kortet = keyof typeof KORTEN;
export const listraden = (kortet: Kortet): Schemarad => STANDARD_1.find(({ val, handling, mal: { plats = 1, hand = 1, kort = 1 }, fran, till }) =>
  val === 'forval' && handling === kortet && `${fran.namn} ${till.namn}` === KORTEN[kortet] && plats === 1 && hand === 1 && kort === 1)!;
/** Listans rörelser, med det id som radens film ger. */
export const RORELSER = Object.fromEntries(
  (Object.keys(KORTEN) as Kortet[]).map((kortet) => [kortet, { id: rorelseId(listraden(kortet)), version: 1 }]),
) as Record<Kortet, { id: string; version: number }>;
/** Dealerns egna rörelser för vilan. Den andra är inte gjord för dockan. */
export const [EGEN, OBAKAD] = [{ id: nyttId(3100), version: 1 }, { id: nyttId(3110), version: 1 }];

/** En rörelse gjord för radens kort. Är den bakad är filen hos spelaren `prov/<nr>.glb`. */
async function nyRorelse(
  pool: Databaspool, nr: number, { id }: { id: string }, rad: Schemarad, val: { dealer?: string; rutor?: number; bakad?: boolean } = {},
): Promise<void> {
  const { dealer = null, rutor = rad.rutor, bakad = true } = val;
  await nyFil(pool, nyttId(nr + 1), 'rorelser', `prov/${nr}.json`);
  await laggIn(pool, 'studio.motions', {
    id, slug: `rorelse-${nr}`, label: 'Provrörelse', action: rad.handling, seat: rad.mal.plats ?? null, hand: rad.mal.hand ?? null, card: rad.mal.kort ?? null,
    dealer_id: dealer,
  });
  await laggIn(pool, 'studio.motion_versions', {
    motion_id: id, version: 1, asset_id: nyttId(nr + 1), fps: 30, frames: rutor, start_anchor: rad.fran.namn, start_anchor_version: rad.fran.version,
    end_anchor: rad.till.namn, end_anchor_version: rad.till.version, table_shape: MATT.form, source: 'drawn', rights: 'cleared',
  });
  if (!bakad) return;
  await nyFil(pool, nyttId(nr + 2), 'rorelser', `prov/${nr}.glb`, 'public');
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${DEALERN}' AND r.dealer_version = 2 AND r.asset_id = '${nyttId(2002)}'`, { motion_id: id, asset_id: nyttId(nr + 2) });
}

/** En version av standardlistan, utan korten i `utan`. */
export async function nyLista(studio: Databaspool, version: number, utan: readonly Kortet[] = []): Promise<void> {
  const rader = (Object.keys(KORTEN) as Kortet[]).filter((kortet) => !utan.includes(kortet)).map((kortet) => ({ rad: listraden(kortet), rorelse: RORELSER[kortet] }));
  await transaktion(studio, (tx) => frysSchema(tx, { id: LISTAN.id, version, namn: 'Standard 1', bordsform: MATT.form, tider: BORDETS_TIDER, rader }));
}

/** Dealern i version 2 med publika filer, listan och de två egna rörelserna. Inget är valt. */
export async function laggInSpelbar(pool: Databaspool, studio: Databaspool): Promise<void> {
  await laggIn(pool, 'studio.dealers', { id: DEALERN, kind: 'docka', slug: 'standard', label: 'Standarddealern', status: 'ready' });
  await publikDocka(pool, 2000, DEALERN, 2, { fran: await fixturdocka(pool, 1), bakade: ['vila'] });
  for (const [nr, kortet] of (Object.keys(KORTEN) as Kortet[]).entries()) await nyRorelse(pool, 3000 + nr * 10, RORELSER[kortet], listraden(kortet));
  await nyRorelse(pool, 3100, EGEN, listraden('vila'), { dealer: DEALERN, rutor: 40 });
  await nyRorelse(pool, 3110, OBAKAD, listraden('vila'), { dealer: DEALERN, rutor: 50, bakad: false });
  assert.equal(await lasDockansLista(studio), null, 'ingen lista är inlagd');
  await nyLista(studio, LISTAN.version);
}

export const valj = async (
  studio: Databaspool, klipp: { id: string; version: number }, val: Klippval | null, revision: number | null = null, mer: { kort?: Klippkort } = {},
): Promise<string> =>
  (await transaktion(studio, (tx) => sparaKlippval(tx, { dealerId: DEALERN, klipp: { slag: 'rorelse', ...klipp }, val, revision, ...mer }, async () => null))).utfall;
