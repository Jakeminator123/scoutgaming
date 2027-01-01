// Granskningens dörrar i innehall/dockor mot databasen, med rollernas riktiga rättigheter: bockarna, Godkänn dealern och Godkänn inte.
// Paketet får inte ha prov med en databas, så de ligger här. Dockorna, rörelserna och namnen är påhittade: raderna finns, men ingen
// fil. De tre sista proven kör två anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { MATT } from '@scout/innehall-bord/matt';
import { DOCKDELAR, type Dockdel, RORELSEPROVET } from '@scout/innehall-dockor/format';
import {
  godkannDockversion, godkannGranskad, laggTillBakad, lasDockor, lasGranskning, sattBock, skapaDealer, sparaBakning, taEmotDockversion, underkannDockversion,
} from '@scout/innehall-dockor/lagring';
import { borjaRadera, lamnaSamtycke, raderingsfoljd } from '@scout/innehall-personer/lagring';
import { sparaRorelse } from '@scout/innehall-rorelser/lagring';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { laggInBord } from './startinnehall/bord.ts';
import { DEALERN, laggInDealern } from './startinnehall/dealern.ts';
import { DOCKSCENER, laggInDockscener, SCHEMAT } from './startinnehall/dockscener.ts';

type Bock = Parameters<typeof sattBock>[1];

/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const OKAND = nyttId(799);
const PERSON_A = { id: nyttId(711), namn: 'Provperson A' };
/** En docka utan person, en docka av Provperson A, en av Provperson B som aldrig har sagt ja, och en film. */
const DOCKA = DEALERN.id;
const [PERSONDOCKA, UTAN_JA, FILM] = [nyttId(721), nyttId(722), nyttId(723)];
const [av, annan] = [ID.konton.scout, ID.konton.aAdmin];
const MATTEN = { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' };

/** Provets fem rörelser i databasen, och en sjätte som inte hör till provet: vilan på stället, som varje schema måste ha. */
const RUTOR = 30;
const ankaret = (namn: string): { namn: string; version: string } => ({ namn, version: `${namn}-1` });
const RORELSER = [...RORELSEPROVET, { ...RORELSEPROVET[0]!, till: 'A1' }].map(({ handling, plats, hand, kort, fran, till }, nr) => ({
  // Vilan på stället får det lägsta id:t, så att den tas först om läsningen glömmer vart rörelsen går.
  id: nyttId(736 - nr), handling, fran: ankaret(fran), till: ankaret(till),
  mal: plats === null || hand === null || kort === null ? {} : { plats, hand, kort },
}));

const laggIn = async (pool: Databaspool, tabell: string, rad: Rad): Promise<void> => {
  const kolumner = Object.keys(rad);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
};

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

/** Riggen, dealrarna, personerna och rörelserna. Provperson A har sagt ja, med en bevisfil. */
async function varldUr({ admin, som }: { admin: Databaspool; som: (roll: 'studio' | 'dealerworker' | 'webb') => Databaspool }) {
  const [studio, arbetare] = [som('studio'), som('dealerworker')];
  await laggInFixtur(admin);
  /** En fil i registret. En persons fil är privat och bär märket. */
  const fil = async (kind: string, person_id: string | null, store = person_id === null ? 'public' : 'blob'): Promise<string> => {
    const id = randomUUID();
    await laggIn(admin, 'studio.assets', { id, kind, store, path: `prov/granskning/${id}`, sha256: 'ab'.repeat(32), bytes: 1, content_type: 'model/gltf-binary', person_id });
    return id;
  };
  for (const [id, label] of [[PERSON_A.id, PERSON_A.namn], [nyttId(712), 'Provperson B']] as const) {
    await laggIn(admin, 'studio.persons', { id, slug: `person-${id.slice(-3)}`, label, created_by: av });
  }
  const bevisFilId = await fil('personer', PERSON_A.id);
  const spar = await fil('rorelser', null, 'blob');
  await gor(studio, async (tx) => {
    await laggInBord(tx);
    await laggInDealern(tx);
    await skapaDealer(tx, { id: FILM, namn: 'Provfilmen', slag: 'film', person: null, agare: 'scout' });
    for (const [nr, rorelse] of RORELSER.entries()) {
      await sparaRorelse(tx, {
        ...rorelse, slug: `prov-rorelse-${nr}`, namn: `Provrörelse ${nr}`, version: 1, filId: spar, bilderPerSekund: 30, rutor: RUTOR, handbyte: null,
        bordsform: MATT.form, kalla: 'drawn', rattighet: 'cleared',
      });
    }
    await lamnaSamtycke(tx, {
      personId: PERSON_A.id, samtycke: 'bygga-och-visa', textversion: 'prov-1', satt: 'papper', bevisFilId, kontoId: av, nu: new Date(Date.now() - 60_000),
    });
  });
  for (const [id, person_id] of [[PERSONDOCKA, PERSON_A.id], [UTAN_JA, nyttId(712)]] as const) {
    await laggIn(admin, 'studio.dealers', { id, kind: 'docka', slug: `provdealer-${id.slice(-3)}`, label: 'Provdealer', person_id });
  }

  const personen = async (dealerId: string): Promise<string | null> =>
    (await admin.query<{ person_id: string | null }>('SELECT person_id FROM studio.dealers WHERE id = $1', [dealerId])).rows[0]!.person_id;
  /** Det som jobbet sparar när en ny docka är mottagen, utan provets rörelser. */
  const mottagning = async (dealerId = DOCKA) => {
    const person = await personen(dealerId);
    const [kalla, dator, telefon] = [await fil('dockor', person, 'blob'), await fil('dockor', person), await fil('dockor', person)];
    return (tx: Tx) => taEmotDockversion(tx, { dealerId, kalla, dator, telefon, kallhojdMm: 1750, rad: MATTEN });
  };
  const nyVersion = async (dealerId = DOCKA): Promise<number> => (await gor(arbetare, await mottagning(dealerId))).version;
  const bakade = async (dealerId: string, rorelser = RORELSER.slice(0, 5)) => {
    const person = await personen(dealerId);
    return Promise.all(rorelser.map(async ({ id }) => ({ id, version: 1, filId: await fil('rorelser', person), rad: MATTEN })));
  };
  /** Provets fem rörelser, som dealerworkern. Svaret är filerna i spelordning. */
  const baka = async (version: number, dealerId = DOCKA): Promise<string[]> => {
    const rorelser = await bakade(dealerId);
    // Baklänges, så att läsningens ordning aldrig är den som raderna skrevs i.
    assert.deepEqual(await gor(arbetare, (tx) => laggTillBakad(tx, { dealerId, version, rorelser: rorelser.toReversed() })), { bakning: 1, utfall: 'ny' });
    return rorelser.map(({ filId }) => filId);
  };
  const medgrind = (version: number, andrat: Partial<Bock>) => ({ dealerId: DOCKA, version, av, personfilerOppna: false, nu: new Date(), ...andrat });
  const bocka = (version: number, del: Dockdel, andrat: Partial<Bock> = {}, pool = studio) =>
    gor(pool, (tx) => sattBock(tx, { ...medgrind(version, andrat), del }));
  return {
    admin, som, studio, arbetare, mottagning, nyVersion, bakade, baka, bocka,
    bockaAlla: async (version: number, andrat: Partial<Bock> = {}): Promise<void> => {
      for (const del of DOCKDELAR) assert.equal(await bocka(version, del, andrat), 'ny');
    },
    godkann: (version: number, andrat: Partial<Bock> = {}, pool = studio) => gor(pool, (tx) => godkannGranskad(tx, medgrind(version, andrat))),
    underkann: (version: number, andrat: Partial<Bock> = {}, pool = studio) =>
      gor(pool, (tx) => underkannDockversion(tx, { dealerId: DOCKA, version, av, ...andrat })),
    /** Granskningen. Listan på steg 2 säger alltid samma version och samma läge. */
    las: async (dealerId = DOCKA) => {
      const granskningen = await lasGranskning(studio, dealerId);
      const iListan = (await lasDockor(studio)).find(({ id }) => id === dealerId);
      assert.deepEqual([iListan?.version ?? null, iListan?.lage ?? null], [granskningen?.version ?? null, granskningen?.lage ?? null], 'listan');
      return granskningen;
    },
    /** Versionens svar och dealerns läge. */
    laget: async (version: number, dealerId = DOCKA): Promise<unknown[]> => {
      const { rows: [rad] } = await admin.query<{ review: string; av: string | null; status: string }>(
        `SELECT v.review, v.reviewed_by AS av, d.status FROM studio.dealer_versions v JOIN studio.dealers d ON d.id = v.dealer_id
        WHERE v.dealer_id = $1 AND v.version = $2`, [dealerId, version]);
      return [rad!.review, rad!.av, rad!.status];
    },
  };
}

async function varld(t: TestContext) {
  const { pool: admin, som } = await nyPglite(t);
  return varldUr({ admin, som });
}

/** Koden, och att felet inte bär något värde: högst namnet på ett fält. */
const nekas = (arbete: Promise<unknown>, kod: string, vad?: string): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad ?? ''} ${String(fel)}`);
    assert.equal(fel.kod, kod, vad);
    assert.match(fel.message, /^[a-z_]+(?:: [a-zA-Z]+)?$/, vad);
    return true;
  }, vad);

/** Varje rad som ett godkännande skulle kunna röra, som text i databasens form. */
async function raderna(admin: Databaspool): Promise<Record<string, Rad[]>> {
  const svar: Record<string, Rad[]> = {};
  for (const tabell of ['assets', 'dealers', 'dealer_versions', 'dealer_version_checks', 'motion_bakes', 'motion_schedule_items', 'scenes', 'scene_versions']) {
    svar[tabell] = (await admin.query<{ rad: Rad }>(`SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY to_jsonb(r)::text`)).rows.map(({ rad }) => rad);
  }
  return svar;
}

test('läsningen visar provet och svaren för den senaste versionen', async (t) => {
  const { som, nyVersion, baka, bocka, bockaAlla, godkann, las } = await varld(t);
  assert.equal(await las(), null, 'ingen version');
  const version = await nyVersion();
  assert.deepEqual(await las(), { version, lage: 'vantar', granskad: null, rorelser: null, bockar: [] });
  const filer = await baka(version);
  const rorelser = RORELSEPROVET.map((rorelse, nr) => ({ ...rorelse, fil: filer[nr]! }));
  assert.deepEqual(await las(), { version, lage: 'vantar', granskad: null, rorelser, bockar: [] });

  // Händerna först: svaret står ändå i delarnas ordning.
  await bocka(version, 'hander', { av: annan });
  await bocka(version, 'ansikte');
  assert.deepEqual((await las())!.bockar.map((bock) => [bock.del, bock.av, bock.nar instanceof Date]), [['ansikte', av, true], ['hander', annan, true]]);
  await bocka(version, 'ogon');
  await godkann(version, { av: annan });
  const svar = await las();
  assert.deepEqual([svar!.lage, svar!.granskad?.av, svar!.granskad?.nar instanceof Date, svar!.bockar.length], ['godkand', annan, true, 3]);

  const nasta = await nyVersion();
  assert.deepEqual(await las(), { version: nasta, lage: 'vantar', granskad: null, rorelser: null, bockar: [] });
  await baka(nasta);
  await bockaAlla(nasta);
  assert.equal((await las())!.bockar.length, 3);

  for (const dealerId of [FILM, PERSONDOCKA, OKAND]) assert.equal(await las(dealerId), null);
  await nekas(las('x'), 'ogiltigt');
  for (const roll of ['webb', 'dealerworker'] as const) await assert.rejects(lasGranskning(som(roll), DOCKA), SakertFel, roll);
});

test('samma bock en gång till ändrar varken vem eller när', async (t) => {
  const { admin, nyVersion, baka, bocka } = await varld(t);
  const version = await nyVersion();
  await baka(version);
  assert.equal(await bocka(version, 'ogon'), 'ny');
  const { dealer_version_checks: fore } = await raderna(admin);
  assert.equal(fore!.length, 1);
  assert.equal(await bocka(version, 'ogon', { av: annan }), 'fanns');
  for (const [vad, del, andrat] of [
    ['en okänd del', 'fotter' as 'ogon', {}], ['ett id i versaler', 'ansikte', { dealerId: DOCKA.toUpperCase() }], ['ett konto som inte är ett id', 'ansikte', { av: 'x' }],
    ['en filmdealer', 'ansikte', { dealerId: FILM }],
  ] as const) await nekas(bocka(version, del, andrat), 'ogiltigt', vad);
  await nekas(bocka(version + 1, 'ansikte'), 'saknas', 'en okänd version');
  await nekas(bocka(version, 'ansikte', { dealerId: OKAND }), 'saknas', 'en okänd dealer');
  assert.deepEqual((await raderna(admin)).dealer_version_checks, fore);
});

test('två bockar räcker inte, och bockar på en äldre version räknas aldrig', async (t) => {
  const { nyVersion, baka, bocka, bockaAlla, godkann, laget } = await varld(t);
  const forsta = await nyVersion();
  await baka(forsta);
  await nekas(godkann(forsta), 'inaktuell', 'inga bockar');
  await bocka(forsta, 'ansikte');
  await bocka(forsta, 'ogon');
  await nekas(godkann(forsta), 'inaktuell', 'två bockar');
  await bocka(forsta, 'hander');

  const andra = await nyVersion();
  await baka(andra);
  await nekas(godkann(andra), 'inaktuell', 'bockarna gäller den äldre');
  await nekas(godkann(forsta), 'inaktuell', 'den äldre är inte den senaste');
  await nekas(bocka(forsta, 'ansikte'), 'inaktuell', 'en bock på den äldre');
  assert.deepEqual([await laget(forsta), await laget(andra)], [['pending', null, 'draft'], ['pending', null, 'draft']]);
  await bockaAlla(andra);
  assert.equal(await godkann(andra), 'ny');
  assert.deepEqual([await laget(forsta), await laget(andra)], [['pending', null, 'ready'], ['approved', av, 'ready']]);
});

test('en bock gäller filerna som provet spelade: görs de om räknas bara nya, men andra rörelser rör dem inte', async (t) => {
  const { arbetare, nyVersion, bakade, baka, bocka, bockaAlla, godkann, las, laget } = await varld(t);
  const version = await nyVersion();
  await baka(version);
  await bockaAlla(version);
  /** Som jobbet baka-rorelser efter en ny version av koden: nya filer och nya mått, i ett steg. */
  const gorOm = async (kod: string, urval = RORELSER) => {
    const rorelser = (await bakade(DOCKA, urval)).map((rorelse) => ({ ...rorelse, rad: { ...MATTEN, code_version: kod } }));
    return (await gor(arbetare, (tx) => laggTillBakad(tx, { dealerId: DOCKA, version, rorelser }))).bakning;
  };
  const utanforProvet = RORELSER.slice(5);
  assert.deepEqual([await gorOm('prov-1', utanforProvet), await gorOm('prov-2', utanforProvet)], [1, 2]);
  assert.equal((await las())!.bockar.length, 3, 'kopiorna i den nya bakningen har samma filer');

  // En enda av de fem räcker.
  assert.equal(await gorOm('prov-2', RORELSER.slice(3, 4)), 3);
  const omgjord = (await las())!;
  assert.deepEqual([omgjord.lage, omgjord.rorelser?.length, omgjord.bockar], ['vantar', 5, []]);
  await nekas(godkann(version), 'inaktuell', 'bockarna gäller de gamla filerna');
  assert.equal(await bocka(version, 'ansikte', { av: annan }), 'ny');
  await bocka(version, 'ogon');
  await nekas(godkann(version), 'inaktuell', 'två nya bockar');
  assert.deepEqual(await laget(version), ['pending', null, 'draft']);
  await bocka(version, 'hander');
  assert.deepEqual((await las())!.bockar.map((bock) => [bock.del, bock.av]), [['ansikte', annan], ['ogon', av], ['hander', av]]);
  assert.equal(await godkann(version), 'ny');

  // Godkännandet gäller versionen, men ingen bock är satt för de nya filerna.
  assert.equal(await gorOm('prov-3'), 4);
  const efter = (await las())!;
  assert.deepEqual([efter.lage, efter.bockar, await laget(version)], ['godkand', [], ['approved', av, 'ready']]);
});

/** En låst scen med den första versionen, ur startinnehållets egna dörrar. Schemat har provets rörelser och vilan. */
async function lasScenen({ admin, studio }: Awaited<ReturnType<typeof varld>>): Promise<void> {
  const rummet = RUMMEN.find(({ id }) => id === 'takvaning')!;
  const bild = randomUUID();
  await laggIn(admin, 'studio.assets', { id: bild, kind: 'bakgrunder', store: 'public', path: `prov/granskning/${bild}`, sha256: 'ab'.repeat(32), bytes: 1, content_type: 'image/webp' });
  const rader = RORELSER.map(({ id, handling, mal, fran, till }, nr): { rad: Schemarad; rorelse: { id: string; version: number } } => ({
    rad: {
      handling, mal, niva: 1, kravs: handling !== 'fran-skon', fran, till, kedja: [{ avtryck: `${nr}`.repeat(64), start: 0, rutor: RUTOR, fran, till }], rutor: RUTOR,
      val: 'forval', hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false,
    },
    rorelse: { id, version: 1 },
  }));
  const svar = await gor(studio, async (tx) => {
    await sparaBakgrund(tx, { id: DOCKSCENER[0]!.bakgrund, namn: rummet.namn, ursprung: rummet.ursprung, visning: rummet.visning, filer: { bild, telefonbild: null } });
    await frysSchema(tx, { ...SCHEMAT, namn: 'Provets schema', bordsform: MATT.form, tider: { ledMs: 2_000, kortMs: 1_500 }, rader });
    return laggInDockscener(tx, av);
  });
  assert.deepEqual(svar.map((rad) => rad.includes('väntar')), [false, true, true], svar.join('\n'));
}

test('bara studion godkänner, och godkännandet ändrar precis versionens svar och dealerns läge', async (t) => {
  const v = await varld(t);
  const { admin, som, studio, nyVersion, bakade, baka, bocka, bockaAlla, godkann, underkann } = v;
  const forsta = await nyVersion();
  const allaRorelser = await bakade(DOCKA, RORELSER);
  await gor(studio, (tx) => sparaBakning(tx, { dealerId: DOCKA, version: forsta, bakning: 1, rorelser: allaRorelser }));
  // Som startinnehållet: utan bockar. Dealern blir ett utkast igen, så att det syns vad godkännandet av nästa version ändrar.
  await gor(studio, (tx) => godkannDockversion(tx, { dealerId: DOCKA, version: forsta, av }));
  await lasScenen(v);
  await admin.query("UPDATE studio.dealers SET status = 'draft' WHERE id = $1", [DOCKA]);

  const andra = await nyVersion();
  await baka(andra);
  await bockaAlla(andra);
  const fore = await raderna(admin);
  // Allt utom rollen är som det ska. Databasen nekar antingen läsningen eller raden.
  const utanRatt = (fel: unknown): boolean => (fel instanceof SakertFel ? fel.kod === 'otillganglig' : (fel as { code?: unknown }).code === '42501');
  for (const roll of ['webb', 'dealerworker'] as const) {
    for (const del of DOCKDELAR) await assert.rejects(bocka(andra, del, {}, som(roll)), utanRatt, `${roll} bockar`);
    await assert.rejects(godkann(andra, {}, som(roll)), utanRatt, `${roll} godkänner`);
    await assert.rejects(underkann(andra, {}, som(roll)), utanRatt, `${roll} underkänner`);
  }
  assert.deepEqual(await raderna(admin), fore);

  assert.equal(await godkann(andra, { av: annan }), 'ny');
  const efter = await raderna(admin);
  const versionen = efter.dealer_versions!.find((rad) => rad.dealer_id === DOCKA && rad.version === andra)!;
  assert.equal(typeof versionen.reviewed_at, 'string');
  const vantat = structuredClone(fore);
  Object.assign(vantat.dealer_versions!.find((rad) => rad.dealer_id === DOCKA && rad.version === andra)!,
    { review: 'approved', reviewed_by: annan, reviewed_at: versionen.reviewed_at });
  vantat.dealers!.find((rad) => rad.id === DOCKA)!.status = 'ready';
  const sorterat = (rader: Record<string, Rad[]>): unknown => Object.entries(rader).map(([tabell, alla]) => [tabell, alla.map((rad) => JSON.stringify(rad)).sort()]);
  assert.deepEqual(sorterat(efter), sorterat(vantat));
  assert.ok(efter.scene_versions!.some((rad) => rad.dealer_id === DOCKA && rad.dealer_version === forsta), 'den låsta scenen har kvar sin docka');

  assert.equal(await godkann(andra), 'fanns');
  assert.deepEqual(await raderna(admin), efter, 'samma vem och när');
});

test('Godkänn inte gäller bara den version som väntar, och en äldre godkänd version gäller vidare', async (t) => {
  const { admin, studio, nyVersion, bakade, baka, bocka, bockaAlla, godkann, underkann, laget } = await varld(t);
  const forsta = await nyVersion();
  // Utan prov: en docka vars ögon inte rör sig går att underkänna.
  assert.equal(await underkann(forsta), 'ny');
  assert.deepEqual(await laget(forsta), ['rejected', av, 'draft']);
  const fore = await raderna(admin);
  assert.equal(await underkann(forsta, { av: annan }), 'fanns');
  assert.deepEqual(await raderna(admin), fore, 'samma vem och när');
  // Jobben får inte lägga till något i en underkänd version, så provet sparas som en hel bakning. Då är det bara svaret som hindrar.
  await nekas(baka(forsta), 'inaktuell', 'provet i en underkänd');
  const provet = await bakade(DOCKA);
  await gor(studio, (tx) => sparaBakning(tx, { dealerId: DOCKA, version: forsta, bakning: 1, rorelser: provet }));
  await nekas(bocka(forsta, 'ansikte'), 'inaktuell', 'en bock på en underkänd');
  await nekas(godkann(forsta), 'inaktuell', 'en underkänd');

  const andra = await nyVersion();
  await baka(andra);
  await bockaAlla(andra);
  await godkann(andra);
  await nekas(underkann(andra), 'inaktuell', 'en godkänd');
  const tredje = await nyVersion();
  await baka(tredje);
  await bockaAlla(tredje);
  await nekas(underkann(andra), 'inaktuell', 'en äldre');
  await nekas(underkann(tredje + 1), 'saknas', 'en okänd version');
  assert.equal(await underkann(tredje), 'ny');
  await nekas(godkann(tredje), 'inaktuell', 'en underkänd med alla bockar');
  assert.deepEqual([await laget(andra), await laget(tredje)], [['approved', av, 'ready'], ['rejected', av, 'ready']]);
});

test('utan hela provet i den högsta bakningen går dockan varken att bocka eller godkänna', async (t) => {
  const { admin, studio, arbetare, nyVersion, bakade, baka, bocka, bockaAlla, godkann, las, laget } = await varld(t);
  const forsta = await nyVersion();
  await nekas(bocka(forsta, 'ansikte'), 'inaktuell', 'ingen bakning');
  const hel = await bakade(DOCKA, RORELSER);
  const provbaka = (version: number, rorelser: typeof hel) => gor(arbetare, (tx) => laggTillBakad(tx, { dealerId: DOCKA, version, rorelser }));
  await nekas(provbaka(forsta, []), 'ogiltigt', 'ingen rörelse');
  await nekas(provbaka(forsta + 1, hel), 'saknas', 'en okänd version');
  await baka(forsta);
  await bockaAlla(forsta);

  // En högre bakning utan den sista rörelsen. Provet spelas aldrig ur två bakningar.
  const spara = (bakning: number, rorelser: typeof hel) => gor(studio, (tx) => sparaBakning(tx, { dealerId: DOCKA, version: forsta, bakning, rorelser }));
  await spara(2, hel.filter((_, nr) => nr !== 4));
  assert.equal((await las())!.rorelser, null);
  await nekas(godkann(forsta), 'inaktuell', 'den högsta bakningen saknar en rörelse');
  // Provet en gång till, som när samma docka tas emot igen. Rörelsen utanför provet följer med, så att den aldrig skyms.
  const provet = await bakade(DOCKA);
  assert.deepEqual(await provbaka(forsta, provet), { bakning: 3, utfall: 'ny' });
  assert.deepEqual((await las())!.rorelser?.map(({ fil }) => fil), provet.map(({ filId }) => filId));
  const iTrean = (await raderna(admin)).motion_bakes!.filter((rad) => rad.bake_version === 3).map((rad) => rad.asset_id);
  assert.deepEqual(new Set(iTrean), new Set([...provet, hel[5]!].map(({ filId }) => filId)));

  await spara(4, hel);
  assert.deepEqual((await las())!.rorelser?.map(({ fil }) => fil), hel.slice(0, 5).map(({ filId }) => filId));
  await admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [DOCKA]);
  await nekas(bocka(forsta, 'ansikte'), 'inaktuell', 'ur bruk');
  await nekas(godkann(forsta), 'inaktuell', 'ur bruk');
  assert.equal(await las(), null);
  await admin.query("UPDATE studio.dealers SET status = 'draft' WHERE id = $1", [DOCKA]);

  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [hel[2]!.filId]);
  assert.equal((await las())!.rorelser, null);
  await nekas(godkann(forsta), 'inaktuell', 'en fil på väg bort');
  assert.deepEqual(await laget(forsta), ['pending', null, 'draft']);
});

test('en persons docka kräver grinden och personens ja, men Godkänn inte kräver inget av dem', async (t) => {
  const { admin, nyVersion, baka, bocka, bockaAlla, godkann, underkann, las, laget } = await varld(t);
  const [med, utan] = [{ dealerId: PERSONDOCKA, personfilerOppna: true }, { dealerId: UTAN_JA, personfilerOppna: true }];
  const version = await nyVersion(PERSONDOCKA);
  await baka(version, PERSONDOCKA);
  const stangd = { ...med, personfilerOppna: false };
  await nekas(bocka(version, 'ansikte', stangd), 'nekad', 'en bock med stängd grind');
  // En rutt utan typer kan skicka något annat än sant.
  await nekas(bocka(version, 'ansikte', { ...med, personfilerOppna: 'nej' as unknown as boolean }), 'nekad', 'grinden är inte sant');
  await bockaAlla(version, med);
  await nekas(godkann(version, stangd), 'nekad', 'ett godkännande med stängd grind');

  const derasVersion = await nyVersion(UTAN_JA);
  await baka(derasVersion, UTAN_JA);
  await nekas(bocka(derasVersion, 'ansikte', utan), 'samtycke_saknas', 'en person som inte har sagt ja');
  await nekas(godkann(derasVersion, utan), 'samtycke_saknas', 'en person som inte har sagt ja');
  assert.equal(await underkann(derasVersion, { dealerId: UTAN_JA }), 'ny');

  await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [PERSON_A.id]);
  await nekas(bocka(version, 'ansikte', med), 'samtycke_saknas', 'ett återkallat ja');
  await nekas(godkann(version, med), 'samtycke_saknas', 'ett återkallat ja');
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON_A.id]);
  await nekas(godkann(version, med), 'ogiltigt', 'en person som raderas');
  assert.equal(await las(PERSONDOCKA), null);
  assert.deepEqual([await laget(version, PERSONDOCKA), await laget(derasVersion, UTAN_JA)], [['pending', null, 'draft'], ['rejected', av, 'draft']]);
});

// Två anslutningar -------------------------------------------------------------------------------------------------------

/**
 * Den första stannar så fort den har sitt första lås av klassen, och fortsätter när den andra står i databasens låskö. Väntan läses
 * där, aldrig med en paus. Tar någon låset delat först och sedan ensamt väntar de två på varandra, och databasen fäller den ena.
 */
async function samtidigt<A, B>(
  admin: Databaspool, pool: Databaspool, klass: 10 | 11, forst: (tx: Tx) => Promise<A>, sedan: [Databaspool, (tx: Tx) => Promise<B>],
): Promise<[PromiseSettledResult<A>, PromiseSettledResult<B>]> {
  const [last, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const pausande: Databaspool = {
    query: pool.query.bind(pool),
    end: () => pool.end(),
    async connect() {
      const klient = await pool.connect();
      const query = async (sql: string, varden?: readonly unknown[]): Promise<unknown> => {
        const svar = await klient.query(sql, varden);
        if (new RegExp(`advisory_xact_lock(?:_shared)?\\(${klass},`).test(sql)) {
          last.resolve();
          await grind.promise;
        }
        return svar;
      };
      return { query: query as typeof klient.query, release: (kasta) => klient.release(kasta) };
    },
  };
  const forsta = gor(pausande, forst);
  await Promise.race([last.promise, forsta]);
  const andra = gor(sedan[0], sedan[1]);
  const bada = Promise.allSettled([forsta, andra]);
  const ko = "SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  try {
    for (const slut = Date.now() + 30_000; (await admin.query(ko)).rows.length !== 1; await vanta(10)) {
      assert.ok(Date.now() < slut, 'den andra skulle vänta på den första');
    }
  } finally {
    grind.resolve();
  }
  return bada;
}

const svaret = (utfall: PromiseSettledResult<unknown>): unknown =>
  utfall.status === 'fulfilled' ? utfall.value : utfall.reason instanceof SakertFel ? utfall.reason.kod : utfall.reason;

test('två som godkänner samtidigt ger ett godkännande, den förstas', async (t) => {
  const { admin, studio, nyVersion, baka, bockaAlla, laget } = await varldUr(await nyProvdatabas(t));
  const version = await nyVersion();
  await baka(version);
  await bockaAlla(version);
  const godkann = (vem: string) => (tx: Tx) => godkannGranskad(tx, { dealerId: DOCKA, version, av: vem, personfilerOppna: false, nu: new Date() });
  const svar = await samtidigt(admin, studio, 11, godkann(av), [studio, godkann(annan)]);
  assert.deepEqual(svar.map(svaret), ['ny', 'fanns']);
  assert.deepEqual(await laget(version), ['approved', av, 'ready']);
});

test('ett godkännande och en ny version väntar på varandra, och den gamla godkänns aldrig efteråt', async (t) => {
  const { admin, studio, arbetare, mottagning, nyVersion, baka, bockaAlla, laget } = await varldUr(await nyProvdatabas(t));
  const forsta = await nyVersion();
  await baka(forsta);
  await bockaAlla(forsta);
  const godkann = (version: number) => (tx: Tx) => godkannGranskad(tx, { dealerId: DOCKA, version, av, personfilerOppna: false, nu: new Date() });
  const andra = forsta + 1;
  const forstGodkand = await samtidigt(admin, studio, 11, godkann(forsta), [arbetare, await mottagning()]);
  assert.deepEqual(forstGodkand.map(svaret), ['ny', { version: andra, utfall: 'ny' }]);
  assert.deepEqual([await laget(forsta), await laget(andra)], [['approved', av, 'ready'], ['pending', null, 'ready']]);

  await baka(andra);
  await bockaAlla(andra);
  const forstMottagen = await samtidigt(admin, arbetare, 11, await mottagning(), [studio, godkann(andra)]);
  assert.deepEqual(forstMottagen.map(svaret), [{ version: andra + 1, utfall: 'ny' }, 'inaktuell']);
  assert.deepEqual(await laget(andra), ['pending', null, 'ready']);
});

test('ett godkännande och en radering av personen väntar på varandra, och efter raderingen godkänns inget', async (t) => {
  const { admin, studio, nyVersion, baka, bockaAlla, laget } = await varldUr(await nyProvdatabas(t));
  const version = await nyVersion(PERSONDOCKA);
  await baka(version, PERSONDOCKA);
  await bockaAlla(version, { dealerId: PERSONDOCKA, personfilerOppna: true });
  const godkann = (tx: Tx) => godkannGranskad(tx, { dealerId: PERSONDOCKA, version, av, personfilerOppna: true, nu: new Date() });
  const { kvitto } = await raderingsfoljd(studio, PERSON_A.id);
  const radera = (tx: Tx) => borjaRadera(tx, { personId: PERSON_A.id, namn: PERSON_A.namn, kvitto, kontoId: av, nu: new Date() });

  // En radering går inte att ångra, så i den första ordningen rullas den tillbaka.
  const AVBRUTEN = new SakertFel('provet_angrar', 409);
  const [forst, sedan] = await samtidigt(admin, studio, 10, godkann, [studio, async (tx) => {
    assert.equal((await radera(tx)).ny, true);
    throw AVBRUTEN;
  }]);
  assert.deepEqual([svaret(forst), svaret(sedan)], ['ny', 'provet_angrar']);
  assert.deepEqual(await laget(version, PERSONDOCKA), ['approved', av, 'ready']);
  // Godkännandet tas bort, så att den andra ordningen börjar likadant.
  await admin.query("UPDATE studio.dealer_versions SET review = 'pending', reviewed_by = NULL, reviewed_at = NULL WHERE dealer_id = $1", [PERSONDOCKA]);
  await admin.query("UPDATE studio.dealers SET status = 'draft' WHERE id = $1", [PERSONDOCKA]);

  const [raderad, nekad] = await samtidigt(admin, studio, 10, radera, [studio, godkann]);
  assert.equal(raderad.status, 'fulfilled');
  assert.equal(svaret(nekad), 'ogiltigt');
  assert.deepEqual(await laget(version, PERSONDOCKA), ['pending', null, 'draft']);
});
