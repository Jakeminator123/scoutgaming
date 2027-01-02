// Det som databasproven delar. Data läggs in med superanvändaren. Läsningen som provas går genom rollen webb, och
// skrivningen genom studio.
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { type Aktor, lasBolagEnsam } from '@scout/grund-bolag';
import type { Databaspool, Rad, Tx } from '@scout/grund-databas';
import { publiceraVersion, type Regelprov, type Spel } from '@scout/grund-publicering';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import type { Scenunderlag } from '../format.ts';
import { provaScen } from '../kontroll.ts';
import { type Filadress, type frysDocka, lasScenunderlag } from '../lagring.ts';

/** `pool` är superanvändaren, bara för att ordna data och läsa facit. */
export async function medScener(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  return { pool, som, webb: som('webb'), studio: som('studio') };
}

/** Alla filer får en adress, med lagret först. */
export const adress: Filadress = ({ store, path }) => `/${store}/${path}`;
/** Som i drift: bara det publika lagret når spelaren. */
export const baraPublikt: Filadress = (fil) => (fil.store === 'public' ? adress(fil) : null);

/** Fyra siffror, så att inget id är fixturens. */
export const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;

export async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}

/** Kopierar raderna i urvalet, med några värden utbytta. Ett urval utan träff är ett fel i provet. */
export async function kopiera(pool: Databaspool, tabell: string, urval: string, andrat: Rad): Promise<void> {
  const { rows } = await pool.query(
    `INSERT INTO ${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM ${tabell} r WHERE ${urval} RETURNING 1 AS ny`,
    [JSON.stringify(andrat)],
  );
  if (rows.length === 0) throw new Error(`Ingen rad i ${tabell} där ${urval}.`);
}

export async function raden(pool: Databaspool, tabell: string, urval: string): Promise<Rad> {
  const { rows } = await pool.query(`SELECT * FROM ${tabell} WHERE ${urval}`);
  if (rows.length !== 1) throw new Error(`${rows.length} rader i ${tabell} där ${urval}.`);
  return rows[0]!;
}

// Scenerna -------------------------------------------------------------------------------------------------------------

export const PLACERING = { mattversion: MATT.version, platsversion: PLATSVERSION };

/** En ny version av en scen, med några värden utbytta mot version 1. */
export const nyScenversion = (pool: Databaspool, scen: string, version: number, andrat: Rad = {}): Promise<void> =>
  kopiera(pool, 'studio.scene_versions', `r.scene_id = '${scen}' AND r.version = 1`, { version, ...andrat });

/** En ny scen med version 1, som fixturens första scen utom det som byts. */
export async function nyScen(pool: Databaspool, id: string, namn: string, andrat: Rad = {}): Promise<void> {
  await laggIn(pool, 'studio.scenes', { id, label: namn, created_by: ID.konton.scout });
  await nyScenversion(pool, ID.scener.scen1, 1, { scene_id: id, ...andrat });
}

const UTAN_DOCKA = { dealer_id: null, dealer_version: null, bake_version: null, placement: PLACERING };
export const SOM_STILLBILD: Rad = { ...UTAN_DOCKA, dealer_kind: 'stillbild', schedule_id: null, schedule_version: null };

export const nyFil = (pool: Databaspool, id: string, kind: string, path: string, store = 'blob'): Promise<void> =>
  laggIn(pool, 'studio.assets', { id, kind, store, path, sha256: 'a'.repeat(64), bytes: 1, content_type: 'application/octet-stream' });

/** Filen ska bort. Vyn över scenernas filer visar den inte längre. */
export const taBortFil = (pool: Databaspool, path: string): Promise<unknown> =>
  pool.query('UPDATE studio.assets SET delete_requested_at = $2 WHERE path = $1', [path, NU]);

/** Delarna som en stillbildsscen byggs av. Bakgrunden är en färg. */
export type Delar = { readonly bord: string; readonly bakgrund: string; readonly sko: string; readonly slask: string };
export async function laggInDelar(pool: Databaspool): Promise<Delar> {
  const { table_design_id, shoe_id, discard_id } = await raden(pool, 'studio.scene_versions', `scene_id = '${ID.scener.scen1}' AND version = 1`);
  const bakgrund = nyttId(1201);
  await laggIn(pool, 'studio.backgrounds', { id: bakgrund, label: 'Grön', kind: 'farg', colour: GRONT });
  return { bord: String(table_design_id), bakgrund, sko: String(shoe_id), slask: String(discard_id) };
}

/** En bakgrund med en egen bild i det publika lagret, och en egen för telefonen. Sökvägarna är `prov/<nr>-dator.webp` och `-telefon`. */
export async function nyttRum(pool: Databaspool, nr: number, store = 'public'): Promise<string> {
  const [id, dator, telefon] = [nyttId(nr), nyttId(nr + 1), nyttId(nr + 2)];
  await nyFil(pool, dator, 'bakgrunder', `prov/${nr}-dator.webp`, store);
  await nyFil(pool, telefon, 'bakgrunder', `prov/${nr}-telefon.webp`, store);
  await kopiera(pool, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id, label: `Rum ${nr}`, asset_id: dator, mobile_asset_id: telefon });
  return id;
}

/** En sko, slask eller stol med en egen fil, `prov/<nr>-<slag>.glb`. Svaret är tillbehörets id och filens. */
export async function nyttTillbehor(pool: Databaspool, nr: number, kind: 'sko' | 'slask' | 'stol', store = 'public'): Promise<{ id: string; fil: string }> {
  const [id, fil] = [nyttId(nr), nyttId(nr + 1)];
  await nyFil(pool, fil, 'bord', `prov/${nr}-${kind}.glb`, store);
  await laggIn(pool, 'studio.table_props', { id, kind, label: `Tillbehör ${nr}`, table_shape: MATT.form, cameras: ['kamera-1'], asset_id: fil });
  return { id, fil };
}

/** Ett bord som fixturens, med några värden utbytta. */
export async function nyttBord(pool: Databaspool, nr: number, andrat: Rad = {}): Promise<string> {
  await kopiera(pool, 'studio.table_designs', "r.label = 'Bord 1'", { id: nyttId(nr), label: `Bord ${nr}`, ...andrat });
  return nyttId(nr);
}

// Dealern --------------------------------------------------------------------------------------------------------------

/** En ny version av scenens docka, med samma bakningar. Den väntar på granskning. */
export async function nyDockversion(pool: Databaspool, dealer: unknown, version: number): Promise<void> {
  const ogranskad = { review: 'pending', reviewed_by: null, reviewed_at: null };
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${String(dealer)}' AND r.version = 1`, { version, ...ogranskad });
  await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${String(dealer)}' AND r.dealer_version = 1`, { dealer_version: version });
}

/** Fixturens docka med det numret. */
export const fixturdocka = async (pool: Databaspool, nr: 1 | 2): Promise<string> =>
  String((await raden(pool, 'studio.dealers', `slug = 'dealer-${nr}'`)).id);

/**
 * En ny, godkänd version av fixturens docka med egna filer i det publika lagret: `prov/<nr>-dator.glb`, `-telefon`, `-vila` och
 * `-kort-1`. Fixturens egna ligger i det privata. Bakningen har nummer 1 och de rörelser som står i `bakade`. `privat` är den
 * fil som i stället ligger i det privata lagret. `fran` är fixturens docka när dockan är en annan dealers.
 */
export async function publikDocka(
  pool: Databaspool, nr: number, dealer: string, version: number, val: { bakade?: readonly string[]; privat?: string; fran?: string } = {},
): Promise<void> {
  const { fran = dealer } = val;
  const fil = async (steg: number, kind: string, del: string): Promise<string> => {
    await nyFil(pool, nyttId(nr + steg), kind, `prov/${nr}-${del}.glb`, del === val.privat ? 'blob' : 'public');
    return nyttId(nr + steg);
  };
  const [play_desktop_asset_id, play_mobile_asset_id] = [await fil(0, 'dockor', 'dator'), await fil(1, 'dockor', 'telefon')];
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${fran}' AND r.version = 1`, {
    version, play_desktop_asset_id, play_mobile_asset_id, ...(fran !== dealer && { dealer_id: dealer, source_asset_id: null }),
  });
  for (const [steg, slug] of (val.bakade ?? ['vila', 'kort-1']).entries()) {
    const { id } = await raden(pool, 'studio.motions', `slug = '${slug}'`);
    await kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${fran}' AND r.dealer_version = 1 AND r.motion_id = '${String(id)}'`,
      { dealer_id: dealer, dealer_version: version, asset_id: await fil(2 + steg, 'rorelser', slug) });
  }
}

type Dockscen = Parameters<typeof frysDocka>[1];
/** Det som frysDocka tar för en scen med dockans version, fixturens schema och provets delar. Utan stol och stillbild. */
export async function dockscenen(pool: Databaspool, sceneId: string, version: number, delar: Delar, dealer: string, dockversion: number): Promise<Dockscen> {
  const { schedule_id, schedule_version } = await raden(pool, 'studio.scene_versions', `scene_id = '${ID.scener.scen1}' AND version = 1`);
  return {
    sceneId, version, ...delar, dealer: { id: dealer, version: dockversion, bakning: 1 },
    schema: { id: String(schedule_id), version: Number(schedule_version) }, stol: null, stillbild: null, skapadAv: ID.konton.scout,
  };
}

type Dealertabell = 'dealer_versions' | 'film_dealer_versions';
export const granska = (pool: Databaspool, tabell: Dealertabell, dealer: unknown, version: number, svar: string): Promise<unknown> =>
  pool.query(
    `UPDATE studio.${tabell} SET review = $3, reviewed_by = $4, reviewed_at = $5 WHERE dealer_id = $1 AND version = $2`,
    [dealer, version, svar, ID.konton.scout, NU],
  );

export const FILMDEALER = nyttId(1001);
/** Ett klipp i filmdealerns version, ett som är bortvalt i den och ett utanför den. Alla är klara. */
export const KLIPP = { iVersionen: nyttId(1002), bortvalt: nyttId(1003), utanfor: nyttId(1004) };
/** Scenen med filmdealerns version. */
export const somFilm = (version: number): Rad => ({ ...UTAN_DOCKA, dealer_kind: 'film', film_dealer_id: FILMDEALER, film_dealer_version: version });

/** En version av filmdealern med samma schema som fixturens scener. Klippen läggs in innan en scen pekar på den. */
export async function nyFilmversion(pool: Databaspool, version: number, klipp: readonly Rad[], review = 'approved'): Promise<void> {
  const { schedule_id, schedule_version } = await raden(pool, 'studio.scene_versions', `scene_id = '${ID.scener.scen1}' AND version = 1`);
  await laggIn(pool, 'studio.film_dealer_versions', { dealer_id: FILMDEALER, version, table_shape: MATT.form, camera: 'kamera-1', schedule_id, schedule_version });
  if (review !== 'pending') await granska(pool, 'film_dealer_versions', FILMDEALER, version, review);
  for (const [position, rad] of klipp.entries()) {
    await laggIn(pool, 'studio.film_dealer_clips', { dealer_id: FILMDEALER, dealer_version: version, position, ...rad });
  }
}

/** Filmdealern i den versionen, med klippen i KLIPP. Underlaget och anmärkningen är privata. */
export async function laggInFilm(pool: Databaspool, version: number): Promise<void> {
  const [film, original] = [nyttId(1005), nyttId(1006)];
  await nyFil(pool, film, 'filmklipp', 'prov/film.mp4');
  await nyFil(pool, original, 'filmklipp', 'prov/privat-original.mp4');
  await laggIn(pool, 'studio.dealers', { id: FILMDEALER, kind: 'film', slug: 'filmdealer-1', label: 'Filmdealer 1', status: 'ready' });
  for (const id of Object.values(KLIPP)) {
    await laggIn(pool, 'studio.film_clips', {
      id, dealer_id: FILMDEALER, action: 'vila', start_anchor: 'vila', start_anchor_version: 'vila-1', end_anchor: 'vila', end_anchor_version: 'vila-1',
      original_asset_id: original, method: 'filmad-person', frames: 24, fps: 24, camera: 'kamera-1', table_shape: MATT.form, crop: {},
      transparency: 'mask', generation: 'generation-1', film_asset_id: film, rights: 'cleared', remarks: 'privat-anmarkning',
    });
  }
  await nyFilmversion(pool, version, [{ clip_id: KLIPP.iVersionen }, { clip_id: KLIPP.bortvalt, choice: 'bortvald' }]);
}

export const klippetsRatt = (pool: Databaspool, id: string, rights: string): Promise<unknown> =>
  pool.query('UPDATE studio.film_clips SET rights = $2 WHERE id = $1', [id, rights]);
export const rorelsensRatt = (pool: Databaspool, slug: string, rights: string): Promise<unknown> =>
  pool.query('UPDATE studio.motion_versions v SET rights = $2 FROM studio.motions m WHERE m.id = v.motion_id AND m.slug = $1', [slug, rights]);

// Bolagen --------------------------------------------------------------------------------------------------------------

/** Bolaget får scenen så många timmar efter fixturens klocka. Fixturens egna tilldelningar ligger ett dygn före. */
export const tilldela = (pool: Databaspool, bolag: string, scen: string, timmar: number): Promise<void> =>
  laggIn(pool, 'publish.operator_scenes', { operator_id: bolag, scene_id: scen, granted_by: ID.konton.scout, granted_at: new Date(NU.getTime() + timmar * 3_600_000) });
export const aterkalla = (pool: Databaspool, bolag: string, scen: string): Promise<unknown> =>
  pool.query('UPDATE publish.operator_scenes SET revoked_at = $3 WHERE operator_id = $1 AND scene_id = $2', [bolag, scen, NU]);

/** Beviset byggs av provaRegler i spelbordet, som scenerna aldrig läser. Samma omvandling som i publiceringens prov. */
const regelprov = {
  spel: 'blackjack', sprak: 'sv',
  granser: { forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [100, 500, 1_000] },
  tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 },
} as unknown as Regelprov;
/** Bara vila: fixturens schema har ett enda kort, och täckningen provas i kontroll.test.ts och underlag.test.ts. */
const KRAV = { handlingar: ['vila'], tider: regelprov.tider };

/**
 * Så lägger en yta ut en scen: bolagets lås, underlaget under dealerns lås, prövningen och publiceringen, i en transaktion.
 * `sett` får underlaget också när publiceringen sedan nekas.
 */
export async function publicera(
  tx: Tx, aktor: Aktor, spel: Spel, scen: { sceneId: string; version: number; bord?: string; bakgrund?: string },
  sett: (underlag: Scenunderlag) => void = () => {},
): Promise<Spel> {
  const { sceneId, version, bord: tableDesignId = null, bakgrund: backgroundId = null } = scen;
  await lasBolagEnsam(tx, spel.operatorId);
  const underlag = await lasScenunderlag(tx, sceneId, version, tableDesignId);
  sett(underlag);
  return (await publiceraVersion(tx, aktor, {
    operatorId: spel.operatorId, gameId: spel.id, expectedRevision: spel.revision, regelprov, scenprov: provaScen(underlag, KRAV), backgroundId,
    tableDesignId, requestId: randomUUID(),
  })).spel;
}

// Facit för fixturens rader ---------------------------------------------------------------------------------------------

export const bordet = (id: unknown): Bord => ({ id: String(id), namn: 'Bord 1', form: MATT.form, filt: '#0f5540', tryck: '#e9dcb4', tra: '#5a5f63' });

/** Bakgrund 2 har ett eget tal i varje fält, så att två fält som har bytt plats syns. */
export const BAKGRUND: Readonly<Record<1 | 2, Bakgrundsvisning>> = {
  1: { slag: 'rum', bild: '/blob/prov/bakgrund-1.webp', telefonbild: null, horisont: 0, ljusstyrka: 1, oskarpa: 0, vridning: 0, speglad: false, ljus: null },
  2: { slag: 'rum', bild: '/blob/prov/bakgrund-2.webp', telefonbild: null, horisont: -5, ljusstyrka: 2, oskarpa: 4, vridning: 90, speglad: true, ljus: null },
};
