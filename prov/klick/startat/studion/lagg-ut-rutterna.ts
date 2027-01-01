// Stegen i proven av Lägg ut och förkontrollen, för scenrutterna.test.ts: dealern, spelen på en scen, personen som raderas och två
// anslutningar som väntar på varandra. Har inga egna prov. Databasen och anropen kommer in som argument.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as vanta } from 'node:timers/promises';
import { lasBolagEnsam } from '@scout/grund-bolag';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import type { Aktor } from '@scout/grund-konton';
import { publiceraVersion } from '@scout/grund-publicering';
import { borjaRadera, korRadering, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { lasScenunderlag } from '@scout/innehall-scener/lagring';
import { ID } from '@scout/prov-fixtur';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';
import { provaRegler } from '@scout/spel-blackjack/spelbord';
import { laggInStartinnehallet } from '../../demo/startinnehall.ts';
import { medBilderna } from '../../startprogram/bilderna.ts';
import { skrivDockmapp } from '../../startprogram/dockmapp.ts';
import { type LokalaFiler, medFiler, PUBLIKT } from '../../startprogram/filerna.ts';
import type { Databas } from '../../startprogram/typer.ts';

/** Ett utkast som går att lägga ut: startinnehållets docka, en egen färg och utbudets egna koder. */
export const KLART = { dealer: 'docka', bakgrund: 'farg-1a2b3c', bord: 'grafit', sko: 'klar', slask: 'rokig' };

/** Standarddealern, godkänd och med provdockans rörelser. Körs en gång per databas, efter fixturen. */
export async function laggInDealern(databas: Databas): Promise<void> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-provdocka-'));
  try {
    await skrivDockmapp(mapp);
    await laggInStartinnehallet({ databas, kontoId: ID.konton.scout, docka: mapp });
  } finally {
    await rm(mapp, { recursive: true, force: true });
  }
}

// Scenens bild ---------------------------------------------------------------------------------------------------------------

/** En JPEG med riktigt huvud i rätt mått. `tecken` är bildens innehåll, så att två går att skilja åt. */
export function provbild(tecken: number, { bredd = 1280, hojd = 720, antal = 8 } = {}): string {
  const ram = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  ram.writeUInt16BE(hojd, 5);
  ram.writeUInt16BE(bredd, 7);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]), ram, Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0]), Buffer.alloc(antal, tecken), Buffer.from([0xff, 0xd9]),
  ]).toString('base64');
}

/**
 * Startprogrammets sida för scenernas bilder, utan resten av det. `fore` körs innan en bild tas emot, och där kan provet göra något
 * emellan. `miljo` är det som studion får.
 */
export async function oppnaBildlagret() {
  const filer: Pick<LokalaFiler, 'svar' | 'rorelser'> = { svar: new Map(), rorelser: new Map() };
  const nyckel = 'n'.repeat(43);
  const lage: { fore: (() => Promise<void>) | null } = { fore: null };
  const svara = medBilderna(medFiler((_fraga, ut) => void ut.writeHead(404).end(), filer), filer, nyckel);
  const server = createServer(async (fraga, ut) => {
    if (fraga.method === 'PUT') await lage.fore?.();
    svara(fraga, ut);
  }).listen(0, 'localhost');
  await once(server, 'listening');
  return {
    lage,
    miljo: { FILLAGER: `http://localhost:${(server.address() as AddressInfo).port}/lokala-filer/lager`, FILLAGER_NYCKEL: nyckel, FILMFILER: PUBLIKT },
    /** Sökvägarna som ligger i lagret, i ordning. */
    sokvagar: (): string[] => [...filer.svar.keys()].map((adress) => adress.slice(PUBLIKT.length + 1)).sort(),
    async stang(): Promise<void> {
      server.close();
      server.closeAllConnections();
      await once(server, 'close');
    },
  };
}

type Spelval = { lage?: 'draft' | 'live' | 'paused' | 'removed'; scenversion?: number; bakgrund?: string | null; bord?: string | null };
export type Rutterna = {
  /** Sparar en ny scen och ger dess id. */
  nyScen(namn: string): Promise<string>;
};

export function skapaSteg({ admin, studio, arbetare }: { admin: Databaspool; studio: Databaspool; arbetare: Databaspool }, { nyScen }: Rutterna) {
  const skapadAv = ID.konton.scout;
  const rader = async (sql: string, varden: readonly unknown[] = []) => (await admin.query(sql, varden)).rows;

  // Spelen -----------------------------------------------------------------------------------------------------------------

  const tilldela = (bolag: string, sceneId: string): Promise<unknown> => rader(
    'INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [bolag, sceneId, skapadAv]);

  /**
   * Ett spel på scenen, inlagt som admin: publiceringen nekar ett avstängt bolag. Reglerna är inte de som Scouts nya spel får, så att
   * ett byte av dem syns.
   */
  async function spelPa(bolag: string, sceneId: string, namn: string, val: Spelval = {}): Promise<string> {
    const { lage = 'live', scenversion = 1, bakgrund = null, bord = null } = val;
    await tilldela(bolag, sceneId);
    const [nytt] = await rader(
      `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', $2, 'SEK', gen_random_uuid()) RETURNING id`,
      [bolag, namn],
    );
    const andrat = {
      game_id: nytt!.id, operator_id: bolag, version: 1, scene_id: sceneId, scene_version: scenversion, background_id: bakgrund, table_design_id: bord,
      own_table_design_id: null, language: 'en', bet_ms: 21_000, action_ms: 16_000, lead_ms: 1_700, card_ms: 1_300, request_id: randomUUID(),
    };
    await rader(
      `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(n, $1::jsonb)).* FROM publish.game_versions n WHERE n.game_id = $2 AND n.version = 2`,
      [JSON.stringify(andrat), ID.spel.oppet],
    );
    await rader(
      `UPDATE publish.games SET current_version = 1, status = $2, paused_by = CASE $2 WHEN 'paused' THEN 'operator' END,
       removed_at = CASE $2 WHEN 'removed' THEN now() END WHERE id = $1`, [nytt!.id, lage]);
    return String(nytt!.id);
  }

  /** Läget, scenversionen, och resten av spelets nuvarande version som `val`: språket, gränserna, tiderna, bakgrunden och bordet. */
  async function spelet(id: string) {
    const [rad] = await rader(
      `SELECT g.name AS namn, g.status AS lage, g.paused_by AS "pausadAv", n.scene_id AS scen, n.scene_version AS scenversion,
         to_jsonb(n) - '{version,scene_version,request_id,published_at,published_by}'::text[] AS val
       FROM publish.games g JOIN publish.game_versions n ON n.game_id = g.id AND n.version = g.current_version WHERE g.id = $1`, [id]);
    return rad as { namn: string; lage: string; pausadAv: string | null; scen: string; scenversion: number; val: Record<string, unknown> };
  }
  const spelen = (bolag: string, sceneId: string) => rader(
    `SELECT g.id, g.name AS namn, g.status AS lage, n.language AS sprak, n.limit_preset AS forval, n.scene_version AS scenversion
     FROM publish.games g JOIN publish.game_versions n ON n.game_id = g.id AND n.version = g.current_version
     WHERE g.operator_id = $1 AND n.scene_id = $2 ORDER BY g.created_at`, [bolag, sceneId]);
  const versioner = async (sceneId: string): Promise<number> => (await rader('SELECT 1 FROM studio.scene_versions WHERE scene_id = $1', [sceneId])).length;
  const journalen = (handling: string, nyckel: string) =>
    rader("SELECT operator_id AS bolag, subject_id AS id, detail - 'av' AS detalj FROM identity.journal WHERE action = $1 AND request_id = $2 ORDER BY id", [handling, nyckel]);

  /** Bolagets nya version av sitt spel på scenens version 1, med svenska i stället för engelska, som i Ändra spel. */
  async function publicera(tx: Tx, aktor: Aktor, bolag: string, gameId: string, sceneId: string): Promise<void> {
    await lasBolagEnsam(tx, bolag);
    const krav = { handlingar: Object.entries(HANDLINGAR).filter(([, { kravs }]) => kravs).map(([handling]) => handling), tider: speltider() };
    const { brister: _, ...scenprov } = provaScen(await lasScenunderlag(tx, sceneId, 1, null), krav);
    await publiceraVersion(tx, aktor, {
      operatorId: bolag, gameId, expectedRevision: 1, regelprov: provaRegler({ sprak: 'sv', forval: 'casual' }), scenprov,
      backgroundId: null, tableDesignId: null, requestId: randomUUID(),
    });
  }

  // Film och person ----------------------------------------------------------------------------------------------------------

  /** En filmdealer utan klipp, med en version för bord i formen. Den väntar på granskning, utom när den redan är visad. */
  async function nyFilmdealer({ form = 'halvcirkel', person = null as string | null, visad = true } = {}): Promise<string> {
    const [dealer] = await rader(
      `WITH d AS (INSERT INTO studio.dealers (kind, slug, label, status, person_id) VALUES ('film', 'film-' || gen_random_uuid(), 'Filmdealer prov', 'ready', $4) RETURNING id)
       INSERT INTO studio.film_dealer_versions (dealer_id, version, table_shape, camera, schedule_id, schedule_version, review, reviewed_by, reviewed_at)
       SELECT d.id, 1, $2, 'kamera-1', s.schedule_id, s.schedule_version, CASE WHEN $5 THEN 'approved' ELSE 'pending' END,
         CASE WHEN $5 THEN $3::uuid END, CASE WHEN $5 THEN now() END
       FROM d, studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1 RETURNING dealer_id AS id`,
      [ID.scener.scen1, form, skapadAv, person, visad]);
    return String(dealer!.id);
  }

  /** En låst version av scenen med filmdealern, inlagd som admin: rutten lägger inte ut film än. Resten är som i fixturens första scen. */
  const lasFilmscen = (sceneId: string, version: number, film: string, bord: string | null = null): Promise<unknown> => rader(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, jsonb_build_object('scene_id', $2::uuid, 'version', $3::int, 'dealer_kind', 'film',
       'dealer_id', NULL, 'dealer_version', NULL, 'bake_version', NULL, 'film_dealer_id', $4::uuid, 'film_dealer_version', 1, 'still_asset_id', NULL,
       'table_design_id', coalesce($5::uuid, s.table_design_id)))).*
     FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`, [ID.scener.scen1, sceneId, version, film, bord]);

  /** Ett bord som fixturens, i en annan form. */
  const nyttBord = async (form: string): Promise<string> => String((await rader(
    `INSERT INTO studio.table_designs SELECT (jsonb_populate_record(t, jsonb_build_object('id', gen_random_uuid(), 'label', 'Bord ' || $2::text, 'table_shape', $2::text))).*
     FROM studio.table_designs t JOIN studio.scene_versions s ON s.table_design_id = t.id WHERE s.scene_id = $1 AND s.version = 1 RETURNING id`, [ID.scener.scen1, form]))[0]!.id);

  /**
   * En scen som visar en person i version 1, hos ett bolag med ett öppet spel. Utkastet har dockan, så nästa utläggning byter dealer.
   * Raderingen är begärd. `radera` kör den till slut som dealerworkern, och gör om ett varv som fick ett bolag till under väntan. Ger
   * antalet varv.
   */
  async function personensScen(bolag: string, namn: string) {
    const personId = randomUUID();
    const person = { personId, namn };
    await transaktion(studio, (tx) => skapaPerson(tx, { id: personId, namn, kontoId: skapadAv, nu: new Date() }));
    const sceneId = await nyScen('med en person');
    await lasFilmscen(sceneId, 1, await nyFilmdealer({ person: personId }));
    const spel = await spelPa(bolag, sceneId, 'Spelet som visar personen');
    const { kvitto } = await raderingsfoljd(studio, personId);
    const { jobbId } = await transaktion(studio, (tx) => borjaRadera(tx, { ...person, kvitto, kontoId: skapadAv, nu: new Date() }));
    await rader("UPDATE studio.jobs SET status = 'running', started_at = now(), heartbeat_at = now(), worker_id = 'arbetare-1', attempts = 1 WHERE id = $1", [jobbId]);

    const radera = async (): Promise<number> => {
      for (let varv = 1; ; varv++) {
        try {
          assert.equal((await utfor(arbetare, (tx) => korRadering(tx, { personId, jobbId }))).klar, true);
          return varv;
        } catch (fel) {
          // 40001 är databasens ord för ett bolag till. Ett dödläge heter 40P01 och fäller provet.
          if (varv === 3 || !(fel instanceof SakertFel) || fel.cause !== '40001') throw fel;
        }
      }
    };
    return { sceneId, spel, radera };
  }

  // Två anslutningar ---------------------------------------------------------------------------------------------------------

  /** Väntar tills så många anslutningar står i kö på ett lås. Rollen migrator ser andras lås, men inte vad de väntar på. */
  async function iKo(antal: number): Promise<void> {
    const sql = 'SELECT DISTINCT pid FROM pg_locks WHERE NOT granted';
    for (const slut = Date.now() + 30_000; (await rader(sql)).length !== antal; await vanta(10)) assert.ok(Date.now() < slut, `${antal} skulle vänta på ett lås`);
  }

  /** Startar de två i ordning medan bolagets lås är taget, och släpper det när båda står i kö. Den första kommer fram först. */
  async function iTurOchOrdning<A, B>(bolag: string, forsta: () => Promise<A>, andra: () => Promise<B>): Promise<[PromiseSettledResult<A>, PromiseSettledResult<B>]> {
    const laset = await osparad(admin, (tx) => lasBolagEnsam(tx, bolag));
    const a = forsta();
    a.catch(() => {});
    try {
      await iKo(1);
      const b = andra();
      b.catch(() => {});
      await iKo(2);
      laset.slapp();
      return await Promise.allSettled([a, b]);
    } finally {
      laset.slapp();
      await laset.klar;
    }
  }

  return { rader, tilldela, spelPa, spelet, spelen, versioner, journalen, publicera, nyFilmdealer, lasFilmscen, nyttBord, personensScen, iKo, iTurOchOrdning };
}

/** Får vänta länge på ett lås, så att en lastad dator aldrig hinner före den som ska släppa det. */
const utfor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

/** Arbetet är gjort men sparas först när slapp() anropas. */
export async function osparad(pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>): Promise<{ klar: Promise<void>; slapp(): void }> {
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const klar = utfor(pool, async (tx) => {
    await arbete(tx);
    gjort.resolve();
    await grind.promise;
  });
  await Promise.race([gjort.promise, klar]);
  return { klar, slapp: grind.resolve };
}
