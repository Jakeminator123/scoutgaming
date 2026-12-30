// Det som databasproven delar: fixturen i en databas, ett utlagt spel genom publiceringens egen kod, lagret som rollen
// spelserver och böckerna efter varje prov. Bordet självt kommer ur bordMot() i bordshjalp.ts. Belopp är hela ören.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Aktor, sattBolagslage, type ScoutAktor } from '@scout/grund-bolag';
import { type Databaspool, type Rad, type Roll, transaktion, type Tx } from '@scout/grund-databas';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import {
  type Granser, provaBolagsborttagning, provaBorttagning, publiceraVersion, sattLage, type Scenprov, skapaSpel, taBortBolagMedSpel,
  taBortSpel, type Tider,
} from '@scout/grund-publicering';
import { type Behorig, type Bordslager, lasBordForSpel, skapaBordslager } from '@scout/grund-spelbord';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import type { Valor } from '../kontrakt/lage.ts';
import { provaRegler } from '../spelbord/index.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { laggOverst } from './bordshjalp.ts';

/** Klockans start för proven mot databasen. */
export const START = 1_760_000_000_000;

// Databasen ------------------------------------------------------------------------------------------------------

/** admin ordnar data och läser facit. som(roll) kör det som provas: bordet som spelserver och en publicering som webb. */
export type Databasbas = { admin: Databaspool; som(roll: Roll, val?: { max?: number }): Databaspool };
/** adress och ca är till en barnprocess, i dess miljö. De skrivs aldrig ut. */
export type Riktigbas = Databasbas & { adress(roll: Roll): string; ca: string };
/** bocker: false för ett prov som med flit lämnar fel i böckerna. Skälet står i en kommentar i provet. */
export type Basval = { bocker?: boolean };

/**
 * Prövar böckerna efter provet, innan databasen stängs. Node kör krokarna i den ordning de läggs till och hoppar över resten
 * när en faller. Anropa den därför före den som öppnar databasen. Faller böckerna stänger den själv databasen. admin är en
 * funktion, för efter en omstart kan poolen vara en ny.
 */
export function provaBocker(t: TestContext, val: Basval = {}): (admin: () => Databaspool, stang: () => Promise<void>) => void {
  let oppnad: { admin: () => Databaspool; stang: () => Promise<void> } | undefined;
  t.after(async () => {
    if (!oppnad || val.bocker === false) return;
    try {
      assert.deepEqual(await kontrolleraBocker(oppnad.admin()), [], 'böckerna stämmer inte');
    } catch (fel) {
      await oppnad.stang();
      throw fel;
    }
  });
  return (admin, stang) => {
    oppnad = { admin, stang };
  };
}

/** Fixturen i PGlite. En enda session: vänta aldrig på en annan pool eller på pumpa inne i en transaktion. */
export async function pglite(t: TestContext, val?: Basval): Promise<Databasbas> {
  const oppnad = provaBocker(t, val);
  const { pool, som, stang } = await nyPglite(t);
  oppnad(() => pool, stang);
  await laggInFixtur(pool);
  return { admin: pool, som: (roll) => som(roll) };
}

/** Fixturen i riktig PostgreSQL, för lås och flera anslutningar. Varje som() är en egen pool. */
export async function riktig(t: TestContext, val?: Basval): Promise<Riktigbas> {
  const oppnad = provaBocker(t, val);
  const databas = await nyProvdatabas(t);
  oppnad(() => databas.admin, () => databas.stang());
  await laggInFixtur(databas.admin);
  return { admin: databas.admin, som: (roll, poolval) => databas.som(roll, poolval), adress: (roll) => databas.adress(roll), ca: databas.ca };
}

/** PostgreSQL-lagret som spelserver, i en egen pool om ingen anges. Behörigheten säger ja om inget annat anges. */
export function lagret(
  bas: Databasbas,
  val: { pool?: Databaspool; behorig?: Behorig; lockTimeoutMs?: number; statementTimeoutMs?: number; globaltLas?: boolean } = {},
): Bordslager {
  return skapaBordslager({ behorig: async () => true, ...val, pool: val.pool ?? bas.som('spelserver') });
}

// Spelet, genom publiceringens kod ----------------------------------------------------------------------------------

export type Utlagt = { spelId: string; bordId: string };
export type Versionsval = { sprak?: 'sv' | 'en'; forval?: string };

const operatorId = ID.bolag.a;
/** Fixturens första scen, som bolag A är tilldelat. Bordsformen gäller bara ett val av ett annat bord. */
const SCENPROV: Scenprov = {
  sceneId: ID.scener.scen1, sceneVersion: 1, godkand: true, rattighet: 'cleared', dealer: 'docka', bordsform: 'halvcirkel', valtBordsform: null,
};

/** Inloggningen är långsam, så aktörerna och poolen som webb delas av allt som görs i samma databas. */
type Kontoret = { webb: Databaspool; bolagets(): Promise<Aktor>; scouts(): Promise<ScoutAktor> };
const kontoren = new WeakMap<Databasbas, Kontoret>();
function kontoret(bas: Databasbas): Kontoret {
  const fore = kontoren.get(bas);
  if (fore) return fore;
  const webb = bas.som('webb');
  const inloggning = { som: () => webb };
  let bolagets: Promise<Aktor> | undefined;
  let scouts: Promise<ScoutAktor> | undefined;
  const nytt: Kontoret = {
    webb,
    bolagets: () => (bolagets ??= provaktor(inloggning, 'aAdmin').then(({ aktor }) => aktor)),
    scouts: () => (scouts ??= provaktor(inloggning, 'scout').then(({ aktor }) => {
      assert.ok(aktor.slag === 'scout');
      return aktor;
    })),
  };
  kontoren.set(bas, nytt);
  return nytt;
}

const iWebben = <T>(bas: Databasbas, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(kontoret(bas).webb, arbete);

async function revisionen(bas: Databasbas, tabell: 'publish.games' | 'identity.operators', id: string): Promise<number> {
  const { rows } = await bas.admin.query<{ revision: number }>(`SELECT revision FROM ${tabell} WHERE id = $1`, [id]);
  assert.ok(rows[0], `raden finns inte i ${tabell}`);
  return rows[0].revision;
}

async function publicera(bas: Databasbas, spelId: string, { sprak = 'sv', forval = 'casual' }: Versionsval): Promise<number> {
  const [aktor, expectedRevision] = [await kontoret(bas).bolagets(), await revisionen(bas, 'publish.games', spelId)];
  const { version } = await iWebben(bas, (tx) =>
    publiceraVersion(tx, aktor, {
      operatorId, gameId: spelId, expectedRevision, regelprov: provaRegler({ sprak, forval }), scenprov: SCENPROV, backgroundId: null,
      tableDesignId: null, requestId: randomUUID(),
    }));
  return version;
}

/**
 * Ett nytt, öppet spel hos bolag A, i SEK, som webb: skapa, publicera version 1 och öppna. Databasen lägger själv bordet.
 * Förvalet är svenska och nivån casual: 100 till 50 000 ören, högst 5 000 i sidoinsats, och marker från 100 till 10 000.
 */
export async function laggUtSpel(bas: Databasbas, val: Versionsval = {}): Promise<Utlagt> {
  const aktor = await kontoret(bas).bolagets();
  const { spel } = await iWebben(bas, (tx) =>
    skapaSpel(tx, aktor, { operatorId, spel: 'blackjack', namn: 'Provbordet', adress: null, requestId: randomUUID() }));
  await publicera(bas, spel.id, val);
  const bord = await lasBordForSpel(bas.admin, spel.id);
  assert.ok(bord, 'spelet fick inget bord');
  const utlagt = { spelId: spel.id, bordId: bord.bordId };
  await sattSpelet(bas, utlagt, 'live');
  return utlagt;
}

/** Nästa version med publiceringens kod. Svarar med numret. Språk och nivå är förvalen om inget sägs, inte den förra versionens. */
export const nyVersion = (bas: Databasbas, spel: Utlagt, val: Versionsval = {}): Promise<number> => publicera(bas, spel.spelId, val);

/**
 * En version som provaRegler aldrig ger, med SQL som ägaren. Scenen är den förra versionens. Databasen prövar talen: varje
 * belopp är delbart med 100, och ingen marker är mindre än minsta insatsen. Svarar med numret.
 */
export function laggInVersion(
  bas: Databasbas, spel: Utlagt, { granser: g, tider, sprak = 'sv' }: { granser: Granser; tider: Tider; sprak?: 'sv' | 'en' },
): Promise<number> {
  return transaktion(bas.admin, async (tx) => {
    const { rows } = await tx.query<{ version: number }>(
      `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, background_id, table_design_id, language,
         limit_preset, min_minor, max_minor, side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id,
         published_by)
       SELECT v.game_id, v.version + 1, v.operator_id, v.scene_id, v.scene_version, v.background_id, v.table_design_id, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12, gen_random_uuid(), v.published_by
       FROM publish.games s JOIN publish.game_versions v ON v.game_id = s.id AND v.version = s.current_version
       WHERE s.id = $1 RETURNING version`,
      [
        spel.spelId, sprak, g.forval, g.minMinor, g.maxMinor, g.sidoMaxMinor, g.pafyllningMinor, g.markerMinor, tider.insatsMs, tider.beslutMs,
        tider.ledMs, tider.kortMs,
      ],
    );
    assert.ok(rows[0], 'spelet saknar en publicerad version');
    const { version } = rows[0];
    // Efter raden: nyckeln från bordet till versionen prövas direkt.
    await tx.query('UPDATE publish.games SET current_version = $2, revision = revision + 1 WHERE id = $1', [spel.spelId, version]);
    return version;
  });
}

/** Öppnar eller pausar spelet, som bolagets chef. */
export async function sattSpelet(bas: Databasbas, spel: Utlagt, lage: 'live' | 'paused'): Promise<void> {
  const [aktor, expectedRevision] = [await kontoret(bas).bolagets(), await revisionen(bas, 'publish.games', spel.spelId)];
  await iWebben(bas, (tx) => sattLage(tx, aktor, { operatorId, gameId: spel.spelId, lage, expectedRevision, requestId: randomUUID() }));
}

/** För alltid, som Scouts chef. */
export async function taBortSpelet(bas: Databasbas, spel: Utlagt): Promise<void> {
  const aktor = await kontoret(bas).scouts();
  const val = { operatorId, gameId: spel.spelId };
  await iWebben(bas, async (tx) => {
    const { namn, kvitto } = await provaBorttagning(tx, aktor, val);
    await taBortSpel(tx, aktor, { ...val, namn, kvitto, requestId: randomUUID() });
  });
}

/**
 * Stänger av eller öppnar bolag A, som Scouts chef. Spelarnas konton rörs inte: bolagets egna spelare kan fortfarande satsa vid
 * bordet. Att spelarens bolag är aktivt ska tillträdet i steg 7 pröva.
 */
export async function sattBolaget(bas: Databasbas, lage: 'active' | 'suspended'): Promise<void> {
  const [aktor, expectedRevision] = [await kontoret(bas).scouts(), await revisionen(bas, 'identity.operators', operatorId)];
  await iWebben(bas, (tx) => sattBolagslage(tx, aktor, { operatorId, lage, expectedRevision, requestId: randomUUID() }));
}

/** Tar bort bolag A och alla dess spel för alltid, som Scouts chef. */
export async function taBortBolaget(bas: Databasbas): Promise<void> {
  const aktor = await kontoret(bas).scouts();
  await iWebben(bas, async (tx) => {
    const { namn, kvitto } = await provaBolagsborttagning(tx, aktor, operatorId);
    await taBortBolagMedSpel(tx, aktor, { operatorId, namn, kvitto, requestId: randomUUID() });
  });
}

// Facit och ingrepp, som ägaren ---------------------------------------------------------------------------------------

/**
 * Lägger korten överst i skon, i den ordning de dras: ett kort till varje plats från höger, dealerns öppna, ett kort till
 * varje plats och dealerns dolda. Bordet måste ha en sko, så anropa den efter den första insatsen. Skobeviset för den skon
 * faller sedan, för ordningen är inte den som låstes.
 */
export function laggSko(bas: Databasbas, bordId: string, valorer: readonly Valor[]): Promise<void> {
  return transaktion(bas.admin, async (tx) => {
    const { rows } = await tx.query<{ state: Bordstillstand | null }>('SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [bordId]);
    const tillstand = rows[0]?.state;
    laggOverst(tillstand, valorer);
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [bordId, JSON.stringify(tillstand)]);
  });
}

/**
 * Alla rader i varje tabell under play, som text och i ordning. Två lika svar: inget är sparat däremellan. En tabell heter
 * som i databasen, utan play.
 */
export async function allt(bas: Databasbas): Promise<Record<string, readonly string[]>> {
  return transaktion(bas.admin, async (tx) => {
    const { rows: tabeller } = await tx.query<{ namn: string }>(
      `SELECT c.relname::text AS namn FROM pg_class c WHERE c.relnamespace = 'play'::regnamespace AND c.relkind = 'r' ORDER BY c.relname`,
    );
    const svar: Record<string, readonly string[]> = {};
    for (const { namn } of tabeller) {
      const { rows } = await tx.query<Rad & { rad: string }>(`SELECT row_to_json(r)::text AS rad FROM play.${namn} r ORDER BY 1`);
      svar[namn] = rows.map(({ rad }) => rad);
    }
    return svar;
  }, { lage: 'las' });
}

/** Bordets avräkningar i ordning: vem, insatsen och det som kom åter. */
export async function avrakningar(bas: Databasbas, bordId: string): Promise<unknown[][]> {
  const { rows } = await bas.admin.query(
    'SELECT player_id, staked_minor, returned_minor FROM play.settlements WHERE table_id = $1 ORDER BY settled_at, player_id', [bordId],
  );
  return rows.map((rad) => [rad.player_id, rad.staked_minor, rad.returned_minor]);
}

/** Väntar tills minst så många anslutningar i provets databas står på ett lås. Högst fyra sekunder: låsets egen gräns är fem. */
export async function vantarPaLas(bas: Databasbas, antal: number): Promise<void> {
  const slut = performance.now() + 4_000;
  let nu = 0;
  while (performance.now() < slut) {
    const { rows } = await bas.admin.query<{ antal: number }>(
      "SELECT count(*)::int AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    nu = rows[0]!.antal;
    if (nu >= antal) return;
    await vanta(10);
  }
  throw new Error(`${nu} av ${antal} anslutningar väntade på ett lås efter fyra sekunder.`);
}
