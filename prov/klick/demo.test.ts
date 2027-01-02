// Demospelet hela vägen mot en egen databas: från bara ett Scoutkonto till ett spelbord i båda lobbyerna och en provspelare.
// Webben och Chrome behövs inte. Fallen går i ordning och delar databasen.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { bjudIn, hittaBolag } from '@scout/grund-bolag';
import { type Databaspool, type Rad, skapaPool, transaktion, type Tx } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { type Aktor, oppen, registreraSpelare, skyddad, svar } from '@scout/grund-konton';
import { skapaSpelare } from '@scout/grund-planbok/konto';
import { bytNamn, lasAktuellVersion, lasBolagslista, lasBolagslobby, sattLage, type Spel } from '@scout/grund-publicering';
import { lasBordForSpel } from '@scout/grund-spelbord/uppslag';
import { frysStillbild } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { regler } from '@scout/spel-blackjack/spelbord';
import { laggInStartinnehallet } from './demo/startinnehall.ts';
import { type Demo, type Demokonto, DEMOSPELARE, Demostopp, laggUtDemot } from './demo/utlaggning.ts';
import { EN_STARTKREDIT, lasSparad } from './startat/sidan/registreringen.ts';
import { startaDatabas } from './startprogram/databasen.ts';
import { loggaInMed, provapp } from './startprogram/spelen.ts';
import type { Databas } from './startprogram/typer.ts';

const URSPRUNG = 'http://localhost';
const hemligt = (): string => randomBytes(12).toString('base64url');
const SCOUT = { namn: 'scout-prov', losenord: hemligt() };
const BOLAGETS = { namn: 'bolag-prov@provbolaget.test', losenord: hemligt() };
const SPELARENS = hemligt();

let databas: Databas;
let agaren: Databaspool;
let webb: Databaspool;
let scoutId: string;
let forsta: Demo;

before(async () => {
  databas = await startaDatabas();
  agaren = skapaPool({ adress: databas.migrator, ca: databas.ca, max: 1, namn: 'demoprov' });
  webb = skapaPool({ adress: databas.webb, ca: databas.ca, max: 2, namn: 'demoprov' });
  await skapaForstaScoutkonto(agaren, { anvandarnamn: SCOUT.namn, visningsnamn: 'Scout prov', losenord: SCOUT.losenord });
  scoutId = (await agaren.query<{ id: string }>('SELECT id FROM identity.accounts')).rows[0]!.id;
});
after(async () => {
  await Promise.allSettled([agaren?.end(), webb?.end()]);
  await databas?.stang();
});

type Korning = { demo: Demo | undefined; fel: unknown; fragor: readonly string[]; utskrift: string };

/**
 * Lägger ut demot som någon som svarar på frågorna. Varje fråga ska vara dold, för alla gäller lösenord. Inget lösenord och
 * inget ur databasens adress får stå i utskriften eller i felet.
 */
async function kor(
  val: { scout?: Demokonto; bolagets?: Demokonto; svara?: Record<string, string> } & Pick<Parameters<typeof laggUtDemot>[0], 'innehall' | 'spelare'> = {},
): Promise<Korning> {
  const svara: Record<string, string> = { Scouts: SCOUT.losenord, bolagets: BOLAGETS.losenord, [DEMOSPELARE]: SPELARENS, ...val.svara };
  const [fragor, rader]: [string[], string[]] = [[], []];
  let senast = '';
  const loggen = mock.method(console, 'error', (...delar: unknown[]) => void rader.push(delar.join(' ')));
  let demo: Demo | undefined;
  let fel: unknown;
  try {
    demo = await laggUtDemot({
      pool: webb,
      scout: val.scout ?? { namn: SCOUT.namn },
      bolagets: val.bolagets ?? { namn: BOLAGETS.namn },
      fraga: async (text, fragan) => {
        assert.equal(fragan?.dolt, true, text);
        fragor.push(text);
        senast = Object.entries(svara).find(([vem]) => text.includes(vem))?.[1] ?? senast;
        return senast;
      },
      rad: (text) => void rader.push(text),
      ...(val.innehall && { innehall: val.innehall }),
      ...(val.spelare && { spelare: val.spelare }),
    });
  } catch (orsak) {
    fel = orsak;
  } finally {
    loggen.mock.restore();
  }
  const utskrift = [...fragor, ...rader, fel instanceof Error ? `${fel.stack} ${JSON.stringify(fel)} ${String(fel.cause)}` : ''].join('\n');
  const { port, password } = new URL(databas.webb);
  const hemligheter = [SCOUT.losenord, BOLAGETS.losenord, SPELARENS, ...Object.values(svara), databas.webb, password, `127.0.0.1:${port}`];
  for (const hemlig of hemligheter) assert.ok(!utskrift.includes(hemlig), 'En hemlighet står i utskriften.');
  return { demo, fel, fragor, utskrift };
}

async function klart(val?: Parameters<typeof kor>[0]): Promise<Korning & { demo: Demo }> {
  const korning = await kor(val);
  if (!korning.demo) throw korning.fel;
  return { ...korning, demo: korning.demo };
}

/** Allt som demot kan lägga till eller ändra. Sessionerna och försöksräkningen är inte med: varje inloggning rör dem. */
async function lasAllt(): Promise<Rad> {
  const { rows } = await agaren.query(`SELECT
    (SELECT count(*) FROM identity.accounts)::int AS konton, (SELECT count(*) FROM identity.operators)::int AS bolag,
    (SELECT count(*) FROM identity.operator_memberships)::int AS medlemskap,
    (SELECT count(*) FROM publish.operator_scenes)::int AS tilldelningar, (SELECT count(*) FROM publish.games)::int AS spel,
    (SELECT count(*) FROM publish.game_versions)::int AS versioner, (SELECT count(*) FROM play.tables)::int AS bord,
    (SELECT count(*) FROM identity.journal)::int AS journal, (SELECT count(*) FROM play.ledger)::int AS saldobok,
    (SELECT coalesce(sum(balance_minor), 0) FROM play.players)::float8 AS saldon,
    (SELECT json_agg(json_build_array(g.id, g.name, g.status, g.current_version, g.revision) ORDER BY g.id) FROM publish.games g) AS spelen`);
  return rows[0]!;
}

/** Något som bolaget eller Scout gör på sin sida, genom samma dörrar som sidan. */
async function gor(som: 'bolaget' | 'chef' | 'utvecklare', arbete: (tx: Tx, aktor: Aktor, begaran: string) => Promise<unknown>): Promise<void> {
  const app = provapp(URSPRUNG, webb);
  const inne = await (som === 'bolaget' ? loggaInMed(app, BOLAGETS, 'operator') : loggaInMed(app, SCOUT, 'scout'));
  const cookie = inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
  const gorDet = async ({ tx, aktor, begaran }: { tx: Tx; aktor: Aktor; begaran: string }) => {
    await arbete(tx, aktor, begaran);
    return svar(200, { ok: true });
  };
  const rutt = som === 'bolaget'
    ? skyddad(app, { slag: 'skriv', yta: 'operator' }, gorDet)
    : skyddad(app, { slag: 'skriv', yta: 'scout', vy: som, ratt: 'bolag.lasa' }, gorDet);
  const begaran = new Request(`${URSPRUNG}/prov`, { method: 'POST', headers: { origin: URSPRUNG, cookie } });
  const svaret = await rutt(begaran, { params: Promise.resolve({}) });
  assert.equal(svaret.status, 200, await svaret.text());
}

const lasSpelrad = async (id: string): Promise<Pick<Spel, 'operatorId' | 'revision' | 'namn' | 'lage'>> =>
  (await agaren.query<Pick<Spel, 'operatorId' | 'revision' | 'namn' | 'lage'>>(
    'SELECT operator_id AS "operatorId", revision, name AS namn, status AS lage FROM publish.games WHERE id = $1', [id],
  )).rows[0]!;

test('utan startscenen stannar det innan något är skrivet', async () => {
  const fore = await lasAllt();
  const { fel, fragor } = await kor();
  assert.ok(fel instanceof Demostopp);
  assert.match(fel.message, /Lägg in startinnehållet först/);
  assert.equal(fragor.length, 1, 'Bara Scouts lösenord ska ha frågats efter.');
  assert.deepEqual(await lasAllt(), fore);
});

test('startinnehållet nekar en annan värd, säger till när det inte går och lägger annars in scenen', async () => {
  const annan = new URL(databas.studio);
  annan.hostname = 'databas.exempel.test';
  await assert.rejects(laggInStartinnehallet({ databas: { studio: annan.href, ca: databas.ca }, kontoId: scoutId }), (fel) =>
    fel instanceof Demostopp && /inte på den egna datorn/.test(fel.message) && !fel.message.includes('exempel'));
  const okant = '00000000-0000-4000-8000-000000000000';
  await assert.rejects(laggInStartinnehallet({ databas, kontoId: okant }), (fel) => fel instanceof Demostopp && /slutkod 1/.test(fel.message));
  await laggInStartinnehallet({ databas, kontoId: scoutId });
  const { rows } = await agaren.query(
    'SELECT 1 FROM studio.scene_versions WHERE scene_id = $1 AND version = $2', [STARTSCEN.sceneId, STARTSCEN.version],
  );
  assert.equal(rows.length, 1);
});

test('från bara ett Scoutkonto till ett bord i båda lobbyerna, som spelservern kan läsa', async () => {
  const { demo, fragor } = await klart();
  forsta = demo;
  assert.equal(fragor.length, 5, 'Scouts lösenord en gång och de två nya två gånger var.');
  assert.deepEqual((await lasBolagslista(webb)).map(({ slug }) => slug).sort(), ['provbolaget', 'scout']);
  for (const [slug, namn, adress] of [['scout', 'Demobordet', 'demobordet'], ['provbolaget', 'Provbordet', 'provbordet']] as const) {
    const { bolag, spel } = await lasBolagslobby(webb, slug);
    const mitt = demo.spel.find((ett) => ett.bolag === bolag.namn)!;
    assert.deepEqual([mitt.namn, mitt.lage], [namn, 'nytt']);
    assert.equal(spel.length, 1);
    const { id, sprak, minMinor, maxMinor, valuta, ...resten } = spel[0]!;
    assert.deepEqual([id, sprak, minMinor, maxMinor, valuta], [mitt.gameId, 'sv', 500, 200_000, 'SEK']);
    assert.deepEqual([resten.namn, resten.adress], [namn, adress]);
    assert.ok(mitt.bordId);
    assert.deepEqual(await lasBordForSpel(webb, id), { bordId: mitt.bordId });
    const nu = await lasAktuellVersion(webb, id);
    assert.ok(nu?.oppet);
    assert.deepEqual(regler(nu.version).limits, { min: 500, max: 200_000, sideMax: 20_000 });
    assert.equal(regler(nu.version).configVersion, 1);
  }
});

test('en körning till ger samma bord och lägger inte till något', async () => {
  const fore = await lasAllt();
  // Givna lösenord frågas inte efter.
  const { demo, fragor } = await klart({ scout: SCOUT, bolagets: BOLAGETS });
  assert.deepEqual(demo, { ...forsta, spel: forsta.spel.map((ett) => ({ ...ett, lage: 'fanns' })) });
  assert.equal(fragor.length, 1, 'Bara provspelarens lösenord ska ha frågats efter, en gång.');
  assert.deepEqual(await lasAllt(), fore);
});

test('provspelaren hör till Scout och har en enda startkredit', async () => {
  const sparad = await lasSparad(agaren, DEMOSPELARE);
  assert.ok(sparad);
  assert.deepEqual(sparad.rader, EN_STARTKREDIT);
  const { roll, bolag, valuta, saldo, status } = sparad.konto;
  assert.deepEqual([roll, bolag, valuta, saldo, status], ['player', 'scout', 'SEK', EN_STARTKREDIT[0].belopp, 'active']);
});

test('ett namn som redan är spelare hos ett annat bolag godtas inte som provspelare, och kontot lämnas orört', async () => {
  const [namn, losenord] = ['bolagsspelare', hemligt()];
  const app = provapp(URSPRUNG, webb);
  const { rows: [provbolaget] } = await agaren.query<{ id: string }>("SELECT id FROM identity.operators WHERE slug = 'provbolaget'");
  const rutt = oppen(app, { slag: 'skriv' }, ({ begaran }) =>
    registreraSpelare(app, { namn, losenord, sprak: 'sv', bolagId: provbolaget!.id, begaran }, skapaSpelare));
  const svaret = await rutt(new Request(`${URSPRUNG}/prov`, { method: 'POST', headers: { origin: URSPRUNG } }), { params: Promise.resolve({}) });
  assert.equal(svaret.status, 200, await svaret.text());
  const [fore, kontot] = [await lasAllt(), await lasSparad(agaren, namn)];
  assert.equal(kontot?.konto.bolag, 'provbolaget');

  // Lösenordet stämmer, men spelaren når inte Scouts bord. Kommandot får inte säga att allt är klart.
  const { demo, fel } = await kor({ spelare: namn, svara: { [namn]: losenord } });
  assert.equal(demo, undefined);
  assert.ok(fel instanceof Demostopp, String(fel));
  assert.match(fel.message, /^bolagsspelare är redan spelare hos ett annat bolag än /);
  assert.deepEqual(await lasAllt(), fore);
  assert.deepEqual(await lasSparad(agaren, namn), kontot);
});

const lasMedlemskap = async (namn: string): Promise<Rad[]> => (await agaren.query(
  `SELECT o.slug, m.role AS roll, m.status AS lage FROM identity.operator_memberships m JOIN identity.operators o ON o.id = m.operator_id
     JOIN identity.account_logins l ON l.account_id = m.account_id WHERE l.name_key = $1`,
  [namn],
)).rows;

test('bolagets konto är administratör i Provbolaget och inte medlem hos Scout', async () => {
  assert.deepEqual(await lasMedlemskap(BOLAGETS.namn), [{ slug: 'provbolaget', roll: 'admin', lage: 'active' }]);
});

test('ett avbrott mellan inbjudan och lösenordet går att köra om', async () => {
  const epost = 'avbruten@provbolaget.test';
  await gor('chef', async (tx, aktor, requestId) => {
    const { id } = (await hittaBolag(tx, { slug: 'provbolaget' }))!;
    await bjudIn(tx, aktor, { operatorId: id, epost, roll: 'admin', requestId });
  });
  assert.deepEqual(await lasMedlemskap(epost), [{ slug: 'provbolaget', roll: 'admin', lage: 'invited' }]);
  const { demo } = await klart({ bolagets: { namn: epost } });
  assert.deepEqual(demo.spel.map(({ gameId }) => gameId), forsta.spel.map(({ gameId }) => gameId));
  assert.deepEqual(await lasMedlemskap(epost), [{ slug: 'provbolaget', roll: 'admin', lage: 'active' }]);
});

test('fel lösenord till något av kontona stoppar, och inget är ändrat', async () => {
  const fore = await lasAllt();
  for (const vem of ['Scouts', 'bolagets', DEMOSPELARE]) {
    const { fel } = await kor({ svara: { [vem]: hemligt() } });
    assert.ok(fel instanceof Demostopp, vem);
    assert.match(fel.message, /^Fel namn eller lösenord till /);
    assert.ok(fel.message.includes(vem), fel.message);
  }
  assert.deepEqual(await lasAllt(), fore);
});

test('ett pausat och ett omdöpt spel lämnas orörda', async () => {
  const [scouts, bolagets] = forsta.spel.map(({ gameId }) => gameId!) as [string, string];
  const val = async (gameId: string) => {
    const { operatorId, revision } = await lasSpelrad(gameId);
    return { operatorId, gameId, expectedRevision: revision };
  };
  const [omdopt, pausat] = [await val(scouts), await val(bolagets)];
  await gor('utvecklare', (tx, aktor, requestId) => bytNamn(tx, aktor, { ...omdopt, namn: 'Vårt eget bord', requestId }));
  await gor('bolaget', (tx, aktor, requestId) => sattLage(tx, aktor, { ...pausat, lage: 'paused', requestId }));
  const fore = await lasAllt();
  const { demo, utskrift } = await klart();
  assert.deepEqual(demo.spel, [
    { ...forsta.spel[0], lage: 'orort', gameId: null, bordId: null },
    { ...forsta.spel[1], lage: 'fanns' },
  ]);
  assert.match(utskrift, /Demobordet hos Scout har fått ett annat namn/);
  assert.match(utskrift, /Provbordet hos Provbolaget är pausat/);
  assert.deepEqual(await lasAllt(), fore);
  assert.equal((await lasSpelrad(scouts)).namn, 'Vårt eget bord');
  assert.equal((await lasSpelrad(bolagets)).lage, 'paused');
});

/** Startscenens nästa version, med samma innehåll, låst av Scouts konto som rollen studio. */
async function frysNastaScen(version: number): Promise<void> {
  const studio = skapaPool({ adress: databas.studio, ca: databas.ca, max: 1, namn: 'demoprov' });
  try {
    const { rows } = await agaren.query<{ bord: string; bakgrund: string; sko: string; slask: string }>(
      `SELECT table_design_id AS bord, background_id AS bakgrund, shoe_id AS sko, discard_id AS slask
       FROM studio.scene_versions WHERE scene_id = $1 AND version = $2`,
      [STARTSCEN.sceneId, STARTSCEN.version],
    );
    await transaktion(studio, (tx) =>
      frysStillbild(tx, { ...rows[0]!, sceneId: STARTSCEN.sceneId, version, stol: null, stillbild: null, skapadAv: scoutId }));
  } finally {
    await studio.end();
  }
}

test('nya tal och en ny scen ger samma spel och bord en ny version var, och pausat förblir pausat', async () => {
  // Demobordet får tillbaka sitt namn och är demots igen. Provbordet är pausat sedan förra provet.
  const { operatorId, revision } = await lasSpelrad(forsta.spel[0]!.gameId!);
  await gor('utvecklare', (tx, aktor, requestId) =>
    bytNamn(tx, aktor, { operatorId, gameId: forsta.spel[0]!.gameId!, expectedRevision: revision, namn: 'Demobordet', requestId }));

  const samma = forsta.spel.map((ett) => ({ ...ett, lage: 'fanns' }));
  const scen = { ...STARTSCEN, version: STARTSCEN.version + 1 };
  const [hog, nyScen, bada] = [{ scen: STARTSCEN, forval: 'high' }, { scen, forval: 'prive' }, { scen, forval: 'high' }];
  for (const [innehall, version] of [[hog, 2], [nyScen, 3], [bada, 4]] as const) {
    // När scenen har fått en nyare version går den gamla inte att lägga ut, så den låses först här.
    if (innehall === nyScen) await frysNastaScen(scen.version);
    const { demo, utskrift } = await klart({ innehall });
    assert.deepEqual(demo.spel, samma, 'Samma spel och samma bord.');
    for (const [nr, lage] of ['live', 'paused'].entries()) {
      const { gameId, namn, bolag } = forsta.spel[nr]!;
      const nu = (await lasAktuellVersion(webb, gameId!))!;
      assert.deepEqual([nu.version.version, nu.version.sceneVersion, nu.version.granser.forval, nu.lage], [version, innehall.scen.version, innehall.forval, lage]);
      assert.ok(utskrift.includes(`${namn} hos ${bolag} har fått en ny version.`));
    }
    assert.doesNotMatch(utskrift, /senare version/);
    const fore = await lasAllt();
    await klart({ innehall });
    assert.deepEqual(await lasAllt(), fore, 'Bara en gång.');
  }

  // Tillbaka till talen före: inget ändras, och kommandot säger att spelen visar något annat.
  const fore = await lasAllt();
  const { demo, utskrift } = await klart({ innehall: nyScen });
  assert.deepEqual(demo.spel, samma);
  for (const { namn, bolag } of samma) assert.ok(utskrift.includes(`${namn} hos ${bolag} visar en senare version än demots.`));
  // Den första scenen har fått en nyare version, så ett äldre kommando stannar innan något är skrivet.
  const { fel } = await kor();
  assert.ok(fel instanceof Demostopp && /Scenen har fått en nyare version/.test(fel.message), String(fel));
  assert.deepEqual(await lasAllt(), fore);
});
