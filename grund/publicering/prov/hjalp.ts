// Det som provfilerna här delar: fixturen i en databas, riktiga aktörer, bevisen, en egen scen och behörighetsraderna.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { Aktor, Handling } from '@scout/grund-bolag';
import { type Databaspool, type Rad, type Roll, SakertFel, saktDatabasfel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor, type Provperson } from '@scout/prov-fixtur/aktor';
import type { Spelval } from '../lagring/gemensamt.ts';
import type { Granser, Regelprov, Scenprov, Tider } from '../typer.ts';

type Vy = 'chef' | 'utvecklare';
export type Varld = {
  /** Ordnar data och läser facit. Bevisar aldrig en rättighet. */
  admin: Databaspool;
  webb: Databaspool;
  /** I PostgreSQL ger varje anrop en ny pool med högst åtta anslutningar. */
  som(roll: Roll): Databaspool;
  /** En riktig inloggning. Den tar en stund, så aktören sparas och samma person får samma aktör. */
  aktor(vem: Provperson, vy?: Vy): Promise<Aktor>;
};

/** PGlite, eller en egen databas i PostgreSQL med riktig. Lås och samtidighet syns bara där. */
export async function varld(t: TestContext, val: { riktig?: boolean } = {}): Promise<Varld> {
  let db: { admin: Databaspool; som(roll: Roll): Databaspool };
  if (val.riktig) db = await nyProvdatabas(t);
  else {
    const { pool, som } = await nyPglite(t);
    db = { admin: pool, som };
  }
  await laggInFixtur(db.admin);

  const webb = db.som('webb');
  // Inloggningarna går genom samma pool som resten av provet.
  const inloggning = { som: () => webb };
  const sparade = new Map<string, Promise<Aktor>>();
  return {
    admin: db.admin, webb, som: (roll) => db.som(roll),
    aktor(vem, vy) {
      const nyckel = `${vem} ${vy ?? ''}`;
      const aktor = sparade.get(nyckel) ?? provaktor(inloggning, vem, vy ? { vy } : {}).then((svar) => svar.aktor);
      sparade.set(nyckel, aktor);
      return aktor;
    },
  };
}

/** En skrivande transaktion som rollen webb, utan det globala låset. */
export const skriver = <T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(v.webb, arbete);

/** En läsande ögonblicksbild som rollen webb. */
export const laser = <T>(v: Varld, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(v.webb, arbete, { lage: 'las' });

/** ja, eller felets kod. Allt annat än ett säkert fel fäller provet. */
export async function utfall(arbete: () => Promise<unknown>): Promise<string> {
  try {
    await arbete();
    return 'ja';
  } catch (fel) {
    if (!(fel instanceof SakertFel)) throw fel;
    return fel.kod;
  }
}

/** Alla rader, i ordning. Kolumnerna heter som i databasen. */
export async function journalen(v: Varld): Promise<readonly Rad[]> {
  const { rows } = await v.admin.query(
    `SELECT id, at, operator_id, actor_id, action, subject_kind, subject_id, revision_before, revision_after, detail, request_id
     FROM identity.journal ORDER BY id`,
  );
  return rows;
}

/** Hela publish, bolagens rader och journalen. Två lika avtryck betyder att inget är skrivet däremellan. */
export async function avtryck(v: Varld): Promise<unknown> {
  const rader = async (sql: string): Promise<readonly Rad[]> => (await v.admin.query(sql)).rows;
  return {
    tilldelningar: await rader('SELECT * FROM publish.operator_scenes ORDER BY operator_id, scene_id'),
    spel: await rader('SELECT * FROM publish.games ORDER BY id'),
    adresser: await rader('SELECT * FROM publish.game_addresses ORDER BY operator_id, address'),
    versioner: await rader('SELECT * FROM publish.game_versions ORDER BY game_id, version'),
    bolag: await rader('SELECT * FROM identity.operators ORDER BY id'),
    journal: await journalen(v),
  };
}

/**
 * En pool som skriver upp varje sats, och värdena på samma plats i varden. En fråga vid sidan av transaktionen är ett fel.
 */
export function avlyssnad(pool: Databaspool): {
  pool: Databaspool; satser: string[]; varden: (readonly unknown[] | undefined)[]; anslutningar(): number;
} {
  const satser: string[] = [];
  const alla: (readonly unknown[] | undefined)[] = [];
  let anslutningar = 0;
  return {
    satser, varden: alla, anslutningar: () => anslutningar,
    pool: {
      query: () => Promise.reject(new Error('En fråga gick utanför transaktionen')),
      end: async () => {},
      async connect() {
        anslutningar += 1;
        const klient = await pool.connect();
        return {
          query: (sql, varden) => {
            satser.push(sql);
            alla.push(varden);
            return klient.query(sql, varden);
          },
          release: (kasta) => klient.release(kasta),
        };
      },
    },
  };
}

/** Väntar tills minst så många anslutningar i provets databas står på ett lås. Högst fyra sekunder, sedan fel:
 *  under last tar det en stund att nå låset, och låsets egen gräns är fem. */
export async function vantarPaLas(v: Varld, antal: number): Promise<void> {
  const slut = performance.now() + 4_000;
  let nu = 0;
  while (performance.now() < slut) {
    const { rows } = await v.admin.query<{ antal: number }>(
      "SELECT count(*)::int AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    );
    nu = rows[0]!.antal;
    if (nu >= antal) return;
    await setTimeout(10);
  }
  throw new Error(`${nu} av ${antal} anslutningar väntade på ett lås efter fyra sekunder.`);
}

type Arbete<T> = (tx: Tx) => Promise<T>;
export type Utfall<T> = { kod: string; svar: T | null };

/** Kastar aldrig, så att den andra inte blir ett ohanterat fel medan den första väntar. Ett rått databasfel blir en egen kod. */
export const gor = <T>(v: Varld, arbete: Arbete<T>): Promise<Utfall<T>> => skriver(v, arbete).then(
  (svar) => ({ kod: 'ja', svar }),
  (fel: unknown) => ({ kod: fel instanceof SakertFel ? fel.kod : saktDatabasfel(fel).kod, svar: null }),
);

/** Gör arbetet och står kvar före COMMIT tills slapp anropas. */
export async function hall<T>(v: Varld, arbete: Arbete<T>): Promise<{ slapp(): void; klart: Promise<Utfall<T>> }> {
  const [framme, vidare] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const klart = gor(v, async (tx) => {
    const svar = await arbete(tx);
    framme.resolve();
    await vidare.promise;
    return svar;
  });
  // Faller arbetet kommer den aldrig fram.
  await Promise.race([framme.promise, klart]);
  return { slapp: vidare.resolve, klart };
}

/**
 * Den andra börjar när den första är klar men inte har sparat, och ska då vänta på ett lås. Väntar den aldrig faller
 * provet. Två anrop i Promise.all går ofta efter varandra av en slump, och då är provet grönt också utan låset.
 */
export async function iFoljd<T, U>(v: Varld, forst: Arbete<T>, sedan: Arbete<U>): Promise<[Utfall<T>, Utfall<U>]> {
  const { slapp, klart } = await hall(v, forst);
  const andra = gor(v, sedan);
  try {
    await vantarPaLas(v, 1);
  } finally {
    slapp();
    await Promise.all([klart, andra]);
  }
  return [await klart, await andra];
}

// Bevisen --------------------------------------------------------------------------------------------------------

const GRANSER: Granser = {
  forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [100, 500, 1_000],
};
const TIDER: Tider = { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 };

/** Det enda stället utanför spel som bygger ett Regelprov. */
export function regelprov(andrat: { sprak?: 'en' | 'sv'; granser?: Partial<Granser>; tider?: Partial<Tider> } = {}): Regelprov {
  return {
    spel: 'blackjack', sprak: andrat.sprak ?? 'sv', granser: { ...GRANSER, ...andrat.granser }, tider: { ...TIDER, ...andrat.tider },
  } as Regelprov;
}

/** Fixturens första scen, första versionen, med en docka och scenens eget bord. Bolag A har den, bolag B inte. */
export function scenprov(andrat: Partial<Scenprov> = {}): Scenprov {
  return {
    sceneId: ID.scener.scen1, sceneVersion: 1, godkand: true, rattighet: 'cleared', dealer: 'docka', bordsform: 'form-1',
    valtBordsform: null, ...andrat,
  };
}

/**
 * En egen scen med egen bakgrund och eget bord, inlagd som admin och tilldelad de bolag som anges. Resten är som i
 * fixturens första scen, med samma docka. Med film får scenen en egen filmdealer, godkänd och gjord för scenens bord men
 * utan klipp: varken databasen eller publiceringen frågar efter dem. En stillbild har ingen dealer.
 */
export async function egenScen(
  v: Varld,
  u: { bolag?: readonly string[]; bordsform?: string; dealer?: Scenprov['dealer'] } = {},
): Promise<{ sceneId: string; sceneVersion: number; backgroundId: string; tableDesignId: string }> {
  const nyRad = async (sql: string, varden: readonly unknown[]): Promise<string> =>
    (await v.admin.query<{ id: string }>(`${sql} RETURNING id`, varden)).rows[0]!.id;
  const { scen1 } = ID.scener;
  const { bordsform = 'form-1', dealer = 'docka' } = u;
  // Kopian tar alla kolumner ur raden som fixturens första scen pekar på, och byter bara det som står i andrat.
  // En ny kolumn i tabellen fäller då inte hjälpen.
  const kopia = (tabell: string, pekare: string, andrat: string): string =>
    `INSERT INTO ${tabell}
     SELECT (jsonb_populate_record(NULL::${tabell}, to_jsonb(r) || jsonb_build_object('id', gen_random_uuid()) || ${andrat})).*
     FROM ${tabell} r JOIN studio.scene_versions s ON s.${pekare} = r.id WHERE s.scene_id = $1 AND s.version = 1`;
  const backgroundId = await nyRad(
    kopia('studio.backgrounds', 'background_id', "jsonb_build_object('label', 'Egen bakgrund')"),
    [scen1],
  );
  const tableDesignId = await nyRad(
    kopia('studio.table_designs', 'table_design_id', "jsonb_build_object('label', 'Eget bord', 'table_shape', $2::text)"),
    [scen1, bordsform],
  );
  const sceneId = await nyRad("INSERT INTO studio.scenes (label, created_by) VALUES ('Egen scen', $1)", [ID.konton.scout]);
  const utanDocka: Rad = { dealer_kind: dealer, dealer_id: null, dealer_version: null, bake_version: null };
  let slaget: Rad = {};
  if (dealer === 'film') slaget = { ...utanDocka, film_dealer_id: await nyFilmdealer(v, bordsform), film_dealer_version: 1 };
  if (dealer === 'stillbild') slaget = { ...utanDocka, schedule_id: null, schedule_version: null };
  await v.admin.query(
    `INSERT INTO studio.scene_versions
     SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`,
    [scen1, JSON.stringify({ scene_id: sceneId, table_design_id: tableDesignId, background_id: backgroundId, ...slaget })],
  );
  for (const bolag of u.bolag ?? []) {
    await v.admin.query('INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) VALUES ($1, $2, $3)', [
      bolag, sceneId, ID.konton.scout,
    ]);
  }
  return { sceneId, sceneVersion: 1, backgroundId, tableDesignId };
}

/** En ny version av scenen, lik dess första utom det som anges. dealerUr: scenen som dealern tas ur, med slag och schema. utanStillbild: ingen egen bild. */
export async function nyScenversion(
  v: Varld, sceneId: string, version: number, andrat: { dealerUr?: string; backgroundId?: string; tableDesignId?: string; utanStillbild?: true } = {},
): Promise<void> {
  const { rows } = await v.admin.query(
    `INSERT INTO studio.scene_versions
     SELECT (jsonb_populate_record(s, jsonb_build_object(
       'version', $2::int, 'table_design_id', coalesce($4::uuid, s.table_design_id), 'background_id', coalesce($5::uuid, s.background_id),
       'dealer_kind', d.dealer_kind, 'dealer_id', d.dealer_id, 'dealer_version', d.dealer_version, 'bake_version', d.bake_version,
       'film_dealer_id', d.film_dealer_id, 'film_dealer_version', d.film_dealer_version,
       'schedule_id', d.schedule_id, 'schedule_version', d.schedule_version,
       'still_asset_id', CASE WHEN NOT $6 THEN s.still_asset_id END))).*
     FROM studio.scene_versions s JOIN studio.scene_versions d ON d.scene_id = coalesce($3::uuid, s.scene_id) AND d.version = 1
     WHERE s.scene_id = $1 AND s.version = 1 RETURNING version`,
    [sceneId, version, andrat.dealerUr ?? null, andrat.tableDesignId ?? null, andrat.backgroundId ?? null, andrat.utanStillbild ?? false],
  );
  assert.equal(rows.length, 1);
}

/**
 * En ny nuvarande version av spelet, lik den förra, där scenens bord används och bolagets eget är sparat. Så lämnar
 * foljScenen spelet. Revisionen är orörd. Ger numret.
 */
export async function sparatBord(v: Varld, gameId: string, tableDesignId: string): Promise<number> {
  const { rows } = await v.admin.query<{ version: number }>(
    `INSERT INTO publish.game_versions
     SELECT (jsonb_populate_record(n, jsonb_build_object('version', (SELECT max(x.version) + 1 FROM publish.game_versions x WHERE x.game_id = g.id),
       'request_id', gen_random_uuid(), 'table_design_id', NULL, 'own_table_design_id', $2::uuid))).*
     FROM publish.games g JOIN publish.game_versions n ON n.game_id = g.id AND n.version = g.current_version WHERE g.id = $1 RETURNING version`,
    [gameId, tableDesignId],
  );
  const { version } = rows[0]!;
  await v.admin.query('UPDATE publish.games SET current_version = $2 WHERE id = $1', [gameId, version]);
  return version;
}

/** En egen filmdealer med en godkänd version och samma schema som fixturens första scen. Fixturen har ingen att kopiera. */
async function nyFilmdealer(v: Varld, bordsform: string): Promise<string> {
  const { rows } = await v.admin.query<{ dealer_id: string }>(
    `WITH d AS (
       INSERT INTO studio.dealers (kind, slug, label, status) VALUES ('film', 'film-' || gen_random_uuid(), 'Egen filmdealer', 'ready') RETURNING id
     )
     INSERT INTO studio.film_dealer_versions (dealer_id, version, table_shape, camera, schedule_id, schedule_version, review, reviewed_by, reviewed_at)
     SELECT d.id, 1, $2, 'kamera-1', s.schedule_id, s.schedule_version, 'approved', $3, now()
     FROM d, studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1 RETURNING dealer_id`,
    [ID.scener.scen1, bordsform, ID.konton.scout],
  );
  return rows[0]!.dealer_id;
}

// Behörighetsraderna ---------------------------------------------------------------------------------------------

export type Svar = 'ja' | 'nekad' | 'saknas';
const PERSONER = {
  aAdmin: ['aAdmin'], aLasare: ['aLasare'], bAdmin: ['bAdmin'], chef: ['scout', 'chef'], utvecklare: ['scout', 'utvecklare'],
  spelare: ['a1'],
} as const satisfies Record<string, readonly [Provperson, Vy?]>;
type Person = keyof typeof PERSONER;
const ALLA = Object.keys(PERSONER) as Person[];

export type Behorighetsrad = {
  namn: string;
  /** Raden i journalen, eller alla rader i ordning när funktionen skriver flera. null: funktionen skriver inget. */
  handling: Handling | readonly Handling[] | null;
  /** Skrivs ut för hand och räknas aldrig fram ur rättslistan. */
  svar: Readonly<Record<Person, Svar>>;
  /** Får bolag A och dess öppna spel. Transaktionen skriver och går som webb. */
  gor(tx: Tx, aktor: Aktor, val: Spelval): Promise<unknown>;
  /** Sant: prövas också med ett annat bolags spel. */
  medSpel: boolean;
};

const VAL: Spelval = { operatorId: ID.bolag.a, gameId: ID.spel.oppet };
const OKANT_SPEL = '00000000-0000-4000-8000-0000000000ff';
const enPerson = (v: Varld, person: Person): Promise<Aktor> => {
  const [vem, vy] = PERSONER[person] as readonly [Provperson, Vy?];
  return v.aktor(vem, vy);
};

/** Kör arbetet och rullar alltid tillbaka det. Ger felet, eller null när det gick. */
async function ochTillbaka(v: Varld, arbete: (tx: Tx) => Promise<unknown>): Promise<unknown> {
  const klart = new Error('Rullas tillbaka');
  try {
    await skriver(v, async (tx) => {
      await arbete(tx);
      throw klart;
    });
  } catch (fel) {
    return fel === klart ? null : fel;
  }
  throw new Error('Transaktionen rullades inte tillbaka');
}

/** Det som anroparen ser av svaret. Allt annat än ett säkert fel fäller provet. */
function synligt(fel: unknown): { kod: string; status: number; text: string } {
  if (fel === null) return { kod: 'ja', status: 200, text: '' };
  if (!(fel instanceof SakertFel)) throw fel;
  return { kod: fel.kod, status: fel.status, text: fel.message };
}

/** Kör varje rad i en egen transaktion som alltid rullas tillbaka, så att raderna inte påverkar varandra. */
export async function provaRader(v: Varld, rader: readonly Behorighetsrad[]): Promise<void> {
  assert.ok(rader.length > 0, 'Inga rader att pröva');
  for (const { namn, svar, gor, medSpel } of rader) {
    const fatt: Partial<Record<Person, string>> = {};
    for (const person of ALLA) {
      const aktor = await enPerson(v, person);
      const anropa = async (gameId: string) => synligt(await ochTillbaka(v, (tx) => gor(tx, aktor, { ...VAL, gameId })));
      fatt[person] = (await anropa(VAL.gameId)).kod;
      if (!medSpel) continue;
      const annatBolags = await anropa(ID.spel.bOppet);
      assert.deepEqual(annatBolags, await anropa(OKANT_SPEL), `${namn}, ${person}: ett annat bolags spel syns i svaret`);
      assert.equal(annatBolags.kod, svar[person] === 'ja' ? 'saknas' : svar[person], `${namn}, ${person}: ett annat bolags spel`);
    }
    assert.deepEqual(fatt, svar, namn);
  }
}

/**
 * Med en spärr på identity.journal faller varje skrivande rad och inget är skrivet. Utan den blir det exakt raden
 * handling. Går som den första personen som får.
 */
export async function provaJournalfel(v: Varld, rader: readonly Behorighetsrad[]): Promise<void> {
  const skrivande = rader.filter(({ handling }) => handling !== null);
  assert.ok(skrivande.length > 0, 'Inga skrivande rader att pröva');
  for (const { namn, handling, svar, gor } of skrivande) {
    const person = ALLA.find((ett) => svar[ett] === 'ja');
    assert.ok(person, `${namn}: ingen får göra det`);
    const aktor = await enPerson(v, person);
    const fore = await avtryck(v);

    await v.admin.query('ALTER TABLE identity.journal ADD CONSTRAINT prov_sparr CHECK (false) NOT VALID');
    try {
      // Utan ochTillbaka, så att det som ändå sparas syns i avtrycket.
      await assert.rejects(skriver(v, (tx) => gor(tx, aktor, VAL)), (fel) => {
        assert.equal(saktDatabasfel(fel).regel, 'prov_sparr', `${namn}: föll på något annat än journalen`);
        return true;
      });
    } finally {
      await v.admin.query('ALTER TABLE identity.journal DROP CONSTRAINT prov_sparr');
    }
    assert.deepEqual(await avtryck(v), fore, `${namn}: något är skrivet utan raden i journalen`);

    let skrivna: string[] = [];
    const fel = await ochTillbaka(v, async (tx) => {
      const lasRader = async () =>
        (await tx.query<{ id: number; action: string }>('SELECT id, action FROM identity.journal ORDER BY id')).rows;
      const antal = (await lasRader()).length;
      await gor(tx, aktor, VAL);
      skrivna = (await lasRader()).slice(antal).map(({ action }) => action);
    });
    if (fel !== null) throw fel;
    assert.deepEqual(skrivna, [handling].flat(), `${namn}: raderna i journalen`);
  }
}
