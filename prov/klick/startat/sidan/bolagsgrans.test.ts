// Gränsen mellan bolagen, mot en riktig databas och som rollen webb: node --test prov/klick/startat/sidan/bolagsgrans.test.ts
// Inloggningarna är riktiga, och det som körs är sidornas egna läsningar. Bara databasen startas, varken webben eller Chrome.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { bjudIn, type Bolag, type BolagsAktor, lasBolagEnsam, type Ratt, type ScoutAktor, skapaBolag, skrivJournal } from '@scout/grund-bolag';
import { type Databaspool, type Lasbevis, SakertFel, skapaPool, transaktion, type Tx } from '@scout/grund-databas';
import type { Ekonomirad, Journalrad, Lista, Scoutdel } from '@scout/grund-planbok/rapport';
import {
  type Aktor, type AktorFor, bjudInScout, provaSida, type Sidkrav, skapaApp, skyddad, svar, taBortScout, type Yta,
} from '@scout/grund-konton';
import { provaBolagsborttagning, taBortBolagMedSpel } from '@scout/grund-publicering';
import { type Fixturid, ID, INLOGGNING, laggInFixtur, laggInRunda, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { medPool } from '../../startprogram/konton.ts';
import { loggaInMed, provapp } from '../../startprogram/spelen.ts';

// Webben är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till. --------------

type Bolagslage = { tx: Tx; aktor: BolagsAktor; bolag: Bolag; bevis: Lasbevis };
type Arbete<T> = (p: Bolagslage) => Promise<T>;
type Skyddet = { medBolag<T>(ratt: Ratt, gor: Arbete<T>): (tx: Tx, aktor: BolagsAktor, p: { delar: Record<string, string> }) => Promise<T> };
type Lasningen = { lasKalla<T extends {}>(namn: string, las: (tx: Tx) => Promise<T>, hamtaPool: () => Promise<Databaspool>): Promise<T | null> };
type Spelen = readonly { id: string; namn: string }[];
type Summor = readonly { valuta: string; rundor: number; netto: number }[];
type Bolagets = {
  lasSpelsidan: Arbete<{ bolag: Bolag; harFlera: boolean; spelen: Spelen }>;
  lasRundor(nu: Date): Arbete<ReadonlyMap<string, number>>;
};
type I = { val: { dagar: 7 | 30; valuta: string | null }; nu: Date };
type Rapport = {
  valutor: readonly string[];
  summa: Ekonomirad;
  fore: Ekonomirad | null;
  scout: Scoutdel | null;
  spelen: readonly { namn: string; rundor: number }[];
};
type Rapporten = { lasEgenRapport(tx: Tx, aktor: BolagsAktor, slug: string, i: I): Promise<Rapport> };
type Oversikten = { lasOversikten(tx: Tx, aktor: ScoutAktor, i: I): Promise<Pick<Rapport, 'valutor' | 'summa'> & { bolagen: readonly { namn: string | null; slug: string | null }[] }> };
type Vantar = { lasVantar(tx: Tx, aktor: ScoutAktor): Promise<readonly { slag: string; namn: string; slug: string }[]> };
type Chefens = {
  lasBolaget(tx: Tx, aktor: ScoutAktor, slug: string): Promise<{ bolag: Bolag; spelen: Spelen } | null>;
  lasBolagetsRapport(tx: Tx, aktor: ScoutAktor, bolag: Bolag, i: I): Promise<Rapport>;
  lasScener(tx: Tx, aktor: ScoutAktor, bolagId: string): Promise<readonly { namn: string; rattighet: string | null }[]>;
};
type Teamets = { lasTeamsidan: Arbete<{ rader: readonly { konto: string; kan: string | null }[]; farBjudaIn: boolean }> };
type Listan = {
  lasBolagslistan(tx: Tx, aktor: ScoutAktor): Promise<readonly { bolag: Bolag; oppna: number }[]>;
  lasResultaten(tx: Tx, aktor: ScoutAktor, nu: Date): Promise<ReadonlyMap<string, Summor>>;
};
type Spelaren = { id: string; namn: string | null; bolag: string | null };
type Kontona = {
  lasSpelarna(tx: Tx, aktor: ScoutAktor, sokord: string): Promise<Lista<Spelaren>>;
  lasSpelaren(tx: Tx, aktor: ScoutAktor, id: string): Promise<Spelaren | null>;
  lasHandelserna(tx: Tx, aktor: ScoutAktor, id: string): Promise<Lista<Journalrad>>;
};
type Personalens = { lasPersonalen(tx: Tx, aktor: ScoutAktor): Promise<readonly { id: string; du: boolean }[]> };
type Handelse = { nr: number; vem: string | null; vad: string; om: string | null; bolag: string | null };
type Journalens = {
  lasHandelser(tx: Tx, aktor: ScoutAktor, i: { bolagId: string | null; fore?: number }): Promise<{ rader: readonly Handelse[]; nasta: number | null }>;
};
type Sidlistan = { SIDOR: readonly { vag: string; sok: readonly string[]; skydd: unknown }[] };

const webbens = async <T>(fil: string): Promise<T> =>
  (await import(pathToFileURL(join(import.meta.dirname, '../../../../ytor/webb', fil)).href)) as T;
const { medBolag } = await webbens<Skyddet>('delar/med-bolag.ts');
const { lasKalla } = await webbens<Lasningen>('delar/las.ts');
const { lasSpelsidan, lasRundor } = await webbens<Bolagets>('app/spelbolag/[bolag]/spelen.ts');
const { lasBolaget, lasBolagetsRapport, lasScener } = await webbens<Chefens>('app/chef/bolag/bolaget.ts');
const { lasEgenRapport } = await webbens<Rapporten>('app/spelbolag/[bolag]/rapport/rapporten.ts');
const { lasOversikten } = await webbens<Oversikten>('app/chef/oversikten.ts');
const { lasVantar } = await webbens<Vantar>('app/chef/vantar.ts');
const { lasTeamsidan } = await webbens<Teamets>('app/spelbolag/[bolag]/team/teamet.ts');
const { lasBolagslistan, lasResultaten } = await webbens<Listan>('app/chef/bolag/bolagslista.ts');
const { lasSpelarna, lasSpelaren, lasHandelserna } = await webbens<Kontona>('app/chef/konton/spelare.ts');
const { lasPersonalen } = await webbens<Personalens>('app/chef/konton/personal/personalen.ts');
const { lasHandelser } = await webbens<Journalens>('app/chef/bolag/journalen.ts');
const { SIDOR } = await webbens<Sidlistan>('sidor.ts');

// Databasen, kontona och rundorna --------------------------------------------------------------------------------

const DYGN = 24 * 60 * 60 * 1000;
const forNu = (dygn: number): Date => new Date(NU.getTime() - dygn * DYGN);
const { bolag: BOLAG, spel: SPEL, bord: BORD, spelare: SPELARE, konton: KONTON } = ID;

const databas = await startaDatabas();
after(databas.stang);
const somMigrator = (arbete: (pool: Databaspool) => Promise<void>): Promise<void> => medPool(databas.migrator, databas.ca, arbete);

type Runda = { bord: string; spelare: string; insats: number; ater: number; vid: Date };
/** En avgjord runda med en spelare, så som planboken bokför den. */
async function laggInAvgjord(pool: Databaspool, { bord, spelare, insats, ater, vid }: Runda): Promise<void> {
  const id = randomUUID();
  await transaktion(pool, async (tx) => {
    await laggInRunda(tx, { bord, id, avgjord: true });
    await tx.query(
      `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency,
         staked_minor, returned_minor, settled_at)
       SELECT $1::uuid, p.id, b.operator_id, p.operator_id, b.game_id, b.id, p.currency, $4::bigint, $5::bigint, $6::timestamptz
       FROM play.tables b, play.players p WHERE b.id = $2::uuid AND p.id = $3::uuid`,
      [id, bord, spelare, insats, ater, vid.toISOString()],
    );
  });
}

await somMigrator(async (pool) => {
  await laggInFixtur(pool);
  // Med i det avstängda bolaget, så att det är bolagets läge som prövas och inte ett medlemskap som saknas.
  await pool.query(`INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')`, [
    BOLAG.avstangt, KONTON.aAdmin,
  ]);
  const rundor = [
    { bord: BORD.oppet, spelare: SPELARE.a1, insats: 10_000, ater: 2_500, vid: forNu(1) },
    { bord: BORD.oppet, spelare: SPELARE.a2, insats: 5_000, ater: 10_000, vid: forNu(6) },
    // Äldre än sju dygn, så den räknas inte.
    { bord: BORD.oppet, spelare: SPELARE.a1, insats: 70_000, ater: 0, vid: forNu(8) },
    { bord: BORD.bOppet, spelare: SPELARE.b1, insats: 33_300, ater: 0, vid: forNu(1) },
  ];
  for (const runda of rundor) await laggInAvgjord(pool, runda);
});

const pool = skapaPool({ adress: kravEgenDator(databas.webb), ca: databas.ca, max: 2, namn: 'webb' });
after(() => pool.end());
const hamtaPool = async (): Promise<Databaspool> => pool;

const URSPRUNG = 'http://localhost';
const inloggningen = provapp(URSPRUNG, pool);
/** Webbens egna sidor, så att varje adress prövas mot listan som i webben. */
const app = skapaApp({
  ursprung: URSPRUNG, pool: hamtaPool, mejl: null, lankvag: '/logga-in/valj-losenord', sidor: SIDOR, klientadress: () => null, logg: () => {},
});

type Person = keyof Fixturid['konton'] | keyof Fixturid['spelare'];
const kakor = new Map<Person, Promise<Headers>>();
const kakan = async (namn: string, yta: Yta): Promise<Headers> => {
  const svaret = await loggaInMed(inloggningen, { namn, losenord: PROVLOSENORD }, yta);
  return new Headers({ cookie: svaret.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ') });
};
/** En inloggning per person. Kakan stannar i minnet. */
const som = (vem: Person, yta: Yta): Promise<Headers> => {
  const inne = kakor.get(vem) ?? kakan(INLOGGNING[vem], yta);
  kakor.set(vem, inne);
  return inne;
};

/** Sidan i listan, med dess eget skydd, som skyddadSida kör den. led är bolaget eller spelaren i adressen. */
const oppna = <Y extends Yta, T>(vag: string, led: string, huvuden: Headers, las: (tx: Tx, aktor: AktorFor<Y>) => Promise<T>) => {
  const rad = SIDOR.find((en) => en.vag === vag) ?? assert.fail(vag);
  return provaSida<Y, T>(app, rad.skydd as Sidkrav<Y>, { huvuden, vag: vag.replace(/\[\w+\]/, led) }, las);
};
const bolagets = <T>(huvuden: Headers, slug: string, ratt: Ratt, gor: Arbete<T>) =>
  oppna<'operator', T>('/spelbolag/[bolag]', slug, huvuden, (tx, aktor) => medBolag(ratt, gor)(tx, aktor, { delar: { bolag: slug } }));

/** Som en rutt under [bolag]: status och koden. */
async function rutt<T>(huvuden: Headers, slug: string, ratt: Ratt, gor: Arbete<T>): Promise<{ status: number; kod: unknown; text: string }> {
  const kor = skyddad(app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
    await medBolag(ratt, gor)(tx, aktor, { delar });
    return svar(200, { ok: true });
  });
  const svaret = await kor(new Request(`${URSPRUNG}/api/prov`, { headers: huvuden }), { params: Promise.resolve({ bolag: slug }) });
  const { begaran: _, ...kropp } = (await svaret.json()) as Record<string, unknown>;
  return { status: svaret.status, kod: kropp.kod, text: JSON.stringify(kropp) };
}

const data = <T>(utfall: { data: T } | { nej: string }): T => ('data' in utfall ? utfall.data : assert.fail(`Sidan sa ${utfall.nej}`));
const namnen = (spelen: Spelen): string[] => spelen.map(({ namn }) => namn).sort();
/** De senaste sju dagarna, i valutan som sidan väljer själv. */
const VECKAN: I = { val: { dagar: 7, valuta: null }, nu: NU };
/** Bolag A:s två rundor i VECKAN, räknade för hand. */
const A_VECKAN = { valuta: 'SEK', rundor: 2, insats: 15_000, ater: 12_500, netto: 2_500 };
/** Allt som hade avslöjat något om bolag B eller C. */
const AVSLOJAR = ['Bolag B', 'Bolag C', 'bolag-b', 'bolag-c', 'Spel B', 'EUR', BOLAG.b, BOLAG.avstangt, SPEL.bOppet];

test('bolagets administratör och läsare får bolagets egna spel och rundor, aldrig ett annat bolags eller ett borttaget', async () => {
  for (const vem of ['aAdmin', 'aLasare'] as const) {
    const huvuden = await som(vem, 'operator');
    const sidan = data(await bolagets(huvuden, 'bolag-a', 'spel.lasa', lasSpelsidan));
    assert.deepEqual([sidan.bolag.namn, sidan.harFlera], ['Bolag A', false], vem);
    assert.deepEqual(namnen(sidan.spelen), ['Spel A1', 'Spel A2'], vem);
    // Två rundor de senaste sju dygnen. Den äldre och bolag B:s står inte med.
    assert.deepEqual([...data(await bolagets(huvuden, 'bolag-a', 'rapport.lasa', lasRundor(NU)))], [[SPEL.oppet, 2]], vem);
    for (const ord of AVSLOJAR) assert.ok(!JSON.stringify(sidan).includes(ord), `${vem}: ${ord}`);
  }
  const b = data(await bolagets(await som('bLasare', 'operator'), 'bolag-b', 'spel.lasa', lasSpelsidan));
  assert.deepEqual(namnen(b.spelen), ['Spel B1']);
});

test('ett annat bolag, ett okänt, ett avstängt och ett avstängt medlemskap ger samma svar, utan något om bolaget', async () => {
  const fall: [Person, string][] = [
    ['aAdmin', 'finns-inte'], ['aAdmin', 'bolag-b'], ['aAdmin', 'bolag-c'], ['aAdmin', 'scout'], ['aAdmin', 'Bolag-A'],
    ['aLasare', 'bolag-b'], ['bAdmin', 'bolag-a'], ['avstangtMedlemskap', 'bolag-a'],
  ];
  let korda = 0;
  const gor = async (p: Bolagslage) => {
    korda += 1;
    return lasSpelsidan(p);
  };
  for (const [vem, slug] of fall) {
    const huvuden = await som(vem, 'operator');
    assert.deepEqual(await bolagets(huvuden, slug, 'spel.lasa', gor), { nej: 'nekad' }, `${vem} ${slug}`);
    assert.deepEqual(await rutt(huvuden, slug, 'spel.lasa', gor), { status: 404, kod: 'saknas', text: '{"kod":"saknas"}' }, `${vem} ${slug}`);
    // Pengarna läses för sig, och prövas därför en gång till.
    assert.deepEqual(await bolagets(huvuden, slug, 'rapport.lasa', lasRundor(NU)), { nej: 'nekad' }, `${vem} ${slug}`);
  }
  assert.equal(korda, 0);
});

test('ett Scoutkonto, en spelare och en utloggad når aldrig arbetet i bolagets yta', async () => {
  let korda = 0;
  const gor = async () => {
    korda += 1;
    return true;
  };
  const [scout, spelaren] = [await som('scout', 'scout'), await som('a1', 'player')];
  for (const huvuden of [scout, spelaren, new Headers()]) {
    assert.deepEqual(await bolagets(huvuden, 'bolag-a', 'spel.lasa', gor), { nej: 'logga_in' });
    assert.equal((await rutt(huvuden, 'bolag-a', 'spel.lasa', gor)).status, 401);
  }
  // En sida som av misstag säger fel yta: medBolag nekar själv, fast chefen har rätten i sin egen vy.
  const fel = async <Y extends Yta>(krav: Sidkrav<Y>, vag: string, huvuden: Headers) => {
    let kod: unknown;
    const utfall = await provaSida<Y, true>(app, krav, { huvuden, vag }, async (tx, aktor: Aktor) => {
      try {
        return (await medBolag('spel.lasa', gor)(tx, aktor as BolagsAktor, { delar: { bolag: 'bolag-a' } })) as true;
      } catch (orsak) {
        kod = orsak instanceof SakertFel ? orsak.kod : 'okant';
        throw orsak;
      }
    });
    assert.deepEqual([utfall, kod], [{ nej: 'nekad' }, 'nekad'], vag);
  };
  await fel<'scout'>({ yta: 'scout', vy: 'chef', ratt: 'bolag.lasa' }, '/chef/bolag/bolag-a', scout);
  await fel<'player'>({ yta: 'player' }, '/lobby', spelaren);
  assert.equal(korda, 0);
});

test('en läsare får nej till det som bara administratören får, och arbetet körs inte', async () => {
  const korda: string[] = [];
  const gor = async ({ aktor }: Bolagslage) => korda.push(aktor.kontoId);
  for (const ratt of ['spel.skapa', 'spel.publicera', 'spel.lage', 'team.bjud_in'] as const) {
    korda.length = 0;
    const lasaren = await som('aLasare', 'operator');
    assert.deepEqual(await bolagets(lasaren, 'bolag-a', ratt, gor), { nej: 'nekad' }, ratt);
    const nej = await rutt(lasaren, 'bolag-a', ratt, gor);
    assert.deepEqual([nej.status, nej.kod], [403, 'nekad'], ratt);
    assert.deepEqual(korda, [], ratt);
    assert.equal((await rutt(await som('aAdmin', 'operator'), 'bolag-a', ratt, gor)).status, 200, ratt);
    assert.deepEqual(korda, [KONTON.aAdmin], ratt);
  }
});

test('teamsidan visas för båda rollerna, med knappar och formulär bara för administratören', async () => {
  const sidan = async (vem: Person) => data(await bolagets(await som(vem, 'operator'), 'bolag-a', 'team.lasa', lasTeamsidan));
  const [admin, lasare] = [await sidan('aAdmin'), await sidan('aLasare')];
  assert.deepEqual([admin.farBjudaIn, lasare.farBjudaIn], [true, false]);
  assert.deepEqual(lasare.rader.map(({ konto }) => konto), admin.rader.map(({ konto }) => konto));
  assert.ok(admin.rader.some(({ kan }) => kan !== null) && lasare.rader.every(({ kan }) => kan === null));
  assert.deepEqual(await bolagets(await som('bAdmin', 'operator'), 'bolag-a', 'team.lasa', lasTeamsidan), { nej: 'nekad' });
});

test('chefen ser i listan när rättigheterna till en scen är oklara eller spärrade', async () => {
  const chefen = await som('scout', 'scout');
  const ratten = async () => new Set(data(await oppna<'scout', Awaited<ReturnType<typeof lasScener>>>(
    '/chef/bolag/[bolag]', 'bolag-a', chefen, (tx, aktor) => lasScener(tx, aktor, BOLAG.a))).map(({ rattighet }) => rattighet));
  const satt = (villkor: string) => somMigrator(async (admin) => void (await admin.query(`UPDATE studio.motion_versions SET rights = ${villkor}`)));
  assert.deepEqual(await ratten(), new Set(['cleared']));
  try {
    for (const slag of ['unclear', 'blocked']) {
      await satt(`'${slag}'`);
      assert.deepEqual(await ratten(), new Set([slag]));
    }
    // Utan godkänd version finns scenen kvar i listan, utan ett ord om rättigheterna.
    await somMigrator(async (admin) => void (await admin.query("UPDATE studio.dealer_versions SET review = 'rejected'")));
    assert.deepEqual(await ratten(), new Set([null]));
  } finally {
    await satt("'cleared'");
    await somMigrator(async (admin) => void (await admin.query("UPDATE studio.dealer_versions SET review = 'approved'")));
  }
});

test('ett läsbevis för en annan rätt, eller från en stängd transaktion, ger inga pengar', async () => {
  const huvuden = await som('aAdmin', 'operator');
  const nekad = (fel: unknown) => fel instanceof SakertFel && fel.kod === 'nekad';
  assert.deepEqual(await bolagets(huvuden, 'bolag-a', 'spel.lasa', lasRundor(NU)), { nej: 'nekad' });
  const gammal = data(await bolagets(huvuden, 'bolag-a', 'rapport.lasa', async (p) => p));
  await assert.rejects(lasRundor(NU)(gammal), (fel) => fel instanceof SakertFel && fel.kod === 'ogiltig_transaktion');
  const prova = bolagets(huvuden, 'bolag-a', 'rapport.lasa', async (p) => {
    // I en ny transaktion gäller bara det nya beviset.
    await assert.rejects(lasRundor(NU)({ ...p, bevis: gammal.bevis }), nekad);
    return (await lasRundor(NU)(p)).size;
  });
  assert.equal(data(await prova), 1);
});

test('går pengarna inte att läsa blir de null, och spelen och bolagen står kvar', async (t) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  const [chefen, a] = [await som('scout', 'scout'), await som('aAdmin', 'operator')];
  const las = async () => {
    const listan = await oppna<'scout', Awaited<ReturnType<typeof lasBolagslistan>>>('/chef/bolag', '', chefen, lasBolagslistan);
    const bolaget = await oppna<'scout', Awaited<ReturnType<typeof lasBolaget>>>('/chef/bolag/[bolag]', 'bolag-a', chefen, (tx, aktor) => lasBolaget(tx, aktor, 'bolag-a'));
    const sidan = await bolagets(a, 'bolag-a', 'spel.lasa', lasSpelsidan);
    if (!('aktor' in listan) || !('aktor' in sidan)) assert.fail('En sida gick inte att läsa');
    const { bolag: bolagA } = listan.data.find(({ bolag }) => bolag.id === BOLAG.a)!;
    return {
      // Det som sidan kräver.
      bolagen: listan.data.map(({ bolag, oppna: antal }) => [bolag.namn, bolag.lage, antal]),
      chefens: namnen(data(bolaget)?.spelen ?? []),
      spelen: namnen(sidan.data.spelen),
      // Det som läses för sig, som sidorna gör det.
      resultaten: await lasKalla('Resultaten', (tx) => lasResultaten(tx, listan.aktor, NU), hamtaPool),
      veckan: await lasKalla('Veckan', (tx) => lasBolagetsRapport(tx, listan.aktor, bolagA, VECKAN), hamtaPool),
      rundor: await lasKalla('Rundorna', (tx) => medBolag('rapport.lasa', lasRundor(NU))(tx, sidan.aktor, { delar: { bolag: 'bolag-a' } }), hamtaPool),
    };
  };

  const fore = await las();
  assert.deepEqual(fore.bolagen.slice(1), [['Bolag A', 'active', 1], ['Bolag B', 'active', 1], ['Bolag C', 'suspended', 0]]);
  assert.deepEqual([fore.chefens, fore.spelen], [['Spel A1', 'Spel A2'], ['Spel A1', 'Spel A2']]);
  assert.deepEqual([fore.veckan?.summa, fore.veckan?.valutor], [A_VECKAN, ['SEK']]);
  assert.deepEqual(fore.resultaten, new Map([
    [BOLAG.a, [A_VECKAN]], [BOLAG.b, [{ valuta: 'EUR', rundor: 1, insats: 33_300, ater: 0, netto: 33_300 }]],
  ]));
  assert.deepEqual(fore.rundor, new Map([[SPEL.oppet, 2]]));
  assert.equal(mock.callCount(), 0);

  await somMigrator(async (admin) => void (await admin.query('REVOKE SELECT ON play.settlements FROM webb')));
  try {
    assert.deepEqual(await las(), { ...fore, resultaten: null, veckan: null, rundor: null });
  } finally {
    await somMigrator(async (admin) => void (await admin.query('GRANT SELECT ON play.settlements TO webb')));
  }
  // Bara källans ord och koden, aldrig frågan eller tabellen.
  assert.deepEqual(mock.calls.map(({ arguments: rad }) => rad), ['Resultaten', 'Veckan', 'Rundorna'].map((namn) => [`${namn} kunde inte läsas: otillganglig 42501`]));
  assert.deepEqual(await las(), fore);
});

// Rapporten och översikten ---------------------------------------------------------------------------------------

/** Bolagets rapport på sin egen rad i listan. fel är det som läsningen kastade: samma nej ska ha samma orsak. */
async function rapporten(huvuden: Headers, slug: string, i: I = VECKAN) {
  let fel: unknown = null;
  const utfall = await oppna<'operator', Rapport>('/spelbolag/[bolag]/rapport', slug, huvuden, async (tx, aktor) => {
    try {
      return await lasEgenRapport(tx, aktor, slug, i);
    } catch (orsak) {
      fel = orsak instanceof SakertFel ? [orsak.kod, orsak.status, orsak.message] : 'okant';
      throw orsak;
    }
  });
  return 'data' in utfall ? { rapport: utfall.data, fel } : { nej: utfall.nej, fel };
}

test('rapporten är bolagets egen: ett annat, ett okänt och ett avstängt bolag ger samma svar, och andra konton når den inte', async () => {
  for (const vem of ['aAdmin', 'aLasare'] as const) {
    const { rapport } = await rapporten(await som(vem, 'operator'), 'bolag-a');
    assert.ok(rapport, vem);
    // Rundan för åtta dagar sedan är med i jämförelsen, men inte i summan.
    assert.deepEqual([rapport.summa, rapport.fore, rapport.valutor], [A_VECKAN, { valuta: 'SEK', rundor: 1, insats: 70_000, ater: 0, netto: 70_000 }, ['SEK']]);
    assert.deepEqual([rapport.spelen.map(({ namn, rundor }) => [namn, rundor]), rapport.scout], [[['Spel A1', 2]], null], vem);
    for (const ord of AVSLOJAR) assert.ok(!JSON.stringify(rapport).includes(ord), `${vem}: ${ord}`);
  }
  const b = await rapporten(await som('bLasare', 'operator'), 'bolag-b');
  assert.deepEqual(b.rapport?.summa, { valuta: 'EUR', rundor: 1, insats: 33_300, ater: 0, netto: 33_300 });
  // En annan valuta i adressen visar inget om någon annan.
  const euro = await rapporten(await som('aAdmin', 'operator'), 'bolag-a', { ...VECKAN, val: { dagar: 7, valuta: 'EUR' } });
  assert.deepEqual([euro.rapport?.summa, euro.rapport?.valutor], [A_VECKAN, ['SEK']]);

  const okant = await rapporten(await som('aAdmin', 'operator'), 'finns-inte');
  assert.ok(okant.nej === 'nekad' && Array.isArray(okant.fel) && okant.fel[0] === 'saknas', JSON.stringify(okant));
  for (const [vem, slug] of [
    ['aAdmin', 'bolag-b'], ['aLasare', 'bolag-b'], ['bAdmin', 'bolag-a'], ['aAdmin', 'bolag-c'], ['aAdmin', 'scout'], ['avstangtMedlemskap', 'bolag-a'],
  ] as const) assert.deepEqual(await rapporten(await som(vem, 'operator'), slug), okant, `${vem} ${slug}`);

  const scout = await som('scout', 'scout');
  for (const huvuden of [scout, await som('a1', 'player'), new Headers()]) {
    assert.deepEqual(await rapporten(huvuden, 'bolag-a'), { nej: 'logga_in', fel: null });
  }
  // Läsningen nekar själv ett Scoutkonto, också från en sida som släpper in det. Chefen har en egen läsning.
  const fran = await oppna<'scout', Rapport>('/chef', '', scout, (tx, aktor) => lasEgenRapport(tx, aktor as unknown as BolagsAktor, 'bolag-a', VECKAN));
  assert.deepEqual(fran, { nej: 'nekad' });
});

test('översikten och chefens rapport nekar bolagets konto och en utvecklare', async () => {
  const UTVECKLAREN = 'utvecklare-prov';
  // Fixturen har ingen utvecklare. Kontot får samma avtryck av lösenordet som Scouts.
  await somMigrator(async (admin) => void (await admin.query(
    `WITH ny AS (
       INSERT INTO identity.accounts (role, display_name, password_salt, password_hash)
       SELECT 'developer', 'Utvecklare prov', password_salt, password_hash FROM identity.accounts WHERE id = $1 RETURNING id
     ) INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT $2, id, 'name' FROM ny`, [KONTON.scout, UTVECKLAREN],
  )));
  const [chefen, utvecklaren, aAdmins] = [await som('scout', 'scout'), await kakan(UTVECKLAREN, 'scout'), await som('aAdmin', 'operator')];
  const LASNINGAR: Record<string, (tx: Tx, aktor: ScoutAktor) => Promise<unknown>> = {
    oversikten: (tx, aktor) => lasOversikten(tx, aktor, VECKAN),
    vantar: lasVantar,
    rapporten: async (tx, aktor) => lasBolagetsRapport(tx, aktor, (await lasBolaget(tx, aktor, 'bolag-a'))!.bolag, VECKAN),
  };
  for (const [namn, las] of Object.entries(LASNINGAR)) {
    let korda = 0;
    const gor = (tx: Tx, aktor: ScoutAktor): Promise<unknown> => {
      korda += 1;
      return las(tx, aktor);
    };
    assert.ok(data(await oppna<'scout', unknown>('/chef', '', chefen, gor)), namn);
    assert.deepEqual(await oppna<'scout', unknown>('/chef', '', utvecklaren, gor), { nej: 'nekad' }, namn);
    for (const huvuden of [aAdmins, new Headers()]) assert.deepEqual(await oppna<'scout', unknown>('/chef', '', huvuden, gor), { nej: 'logga_in' }, namn);
    assert.equal(korda, 1, `${namn} kördes bara för chefen`);
  }
  // Pengarna nekas också av läsningen själv, från en sida som en utvecklare når. Där är Scouts eget konto också utvecklare.
  for (const huvuden of [utvecklaren, chefen]) {
    for (const namn of ['oversikten', 'rapporten']) {
      const utfall = await provaSida<'scout', unknown>(app, { yta: 'scout', vy: 'utvecklare', ratt: 'bolag.lasa' }, { huvuden, vag: '/chef' }, LASNINGAR[namn]!);
      assert.deepEqual(utfall, { nej: 'nekad' }, namn);
    }
  }
});

test('utan läsrätt på avräkningarna blir rapporten och översiktens tal null, och Väntar står kvar', async (t) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  const [chefens, aAdmins] = [
    await oppna<'scout', Awaited<ReturnType<typeof lasBolaget>>>('/chef/bolag/[bolag]', 'bolag-a', await som('scout', 'scout'), (tx, aktor) => lasBolaget(tx, aktor, 'bolag-a')),
    await bolagets(await som('aAdmin', 'operator'), 'bolag-a', 'rapport.lasa', async ({ bolag }) => bolag),
  ];
  if (!('aktor' in chefens) || !chefens.data || !('aktor' in aAdmins)) assert.fail('En sida gick inte att läsa');
  const { aktor, data: { bolag } } = chefens;
  // Var källa för sig, som sidorna läser dem.
  const las = async () => ({
    egen: await lasKalla('Rapporten', (tx) => lasEgenRapport(tx, aAdmins.aktor, 'bolag-a', VECKAN), hamtaPool),
    chefens: await lasKalla('Chefens', (tx) => lasBolagetsRapport(tx, aktor, bolag, VECKAN), hamtaPool),
    oversikten: await lasKalla('Översikten', (tx) => lasOversikten(tx, aktor, VECKAN), hamtaPool),
    vantar: await lasKalla('Väntar', (tx) => lasVantar(tx, aktor), hamtaPool),
  });
  const fore = await las();
  assert.deepEqual([fore.egen?.summa, fore.chefens?.summa], [A_VECKAN, A_VECKAN]);
  // Två valutor, en i taget. Bolag B har störst insats, och det är en annan valuta än A:s.
  assert.deepEqual([fore.oversikten?.summa.valuta, fore.oversikten?.valutor, fore.oversikten?.bolagen.map(({ namn }) => namn)], ['EUR', ['EUR', 'SEK'], ['Bolag B']]);
  assert.deepEqual(fore.vantar?.filter(({ slug }) => slug === 'bolag-a').map(({ slag, namn }) => [slag, namn]), [['pausat', 'Spel A2']]);
  assert.equal(mock.callCount(), 0);

  await somMigrator(async (admin) => void (await admin.query('REVOKE SELECT ON play.settlements FROM webb')));
  try {
    assert.deepEqual(await las(), { egen: null, chefens: null, oversikten: null, vantar: fore.vantar });
  } finally {
    await somMigrator(async (admin) => void (await admin.query('GRANT SELECT ON play.settlements TO webb')));
  }
  assert.deepEqual(mock.calls.map(({ arguments: rad }) => rad), ['Rapporten', 'Chefens', 'Översikten'].map((namn) => [`${namn} kunde inte läsas: otillganglig 42501`]));
  assert.deepEqual(await las(), fore);
});

// Konton ----------------------------------------------------------------------------------------------------------

/** Ett id som ingen har. */
const INGEN = '00000000-0000-4000-8000-0000000002ff';

test('chefen hittar båda bolagens spelare, och ett bolag får samma svar om sin egen spelare, en annans och en som inte finns', async () => {
  const chefen = await som('scout', 'scout');
  const sok = async (ord: string) =>
    data(await oppna<'scout', Lista<Spelaren>>('/chef/konton', '', chefen, (tx, aktor) => lasSpelarna(tx, aktor, ord))).rader.map(({ id, namn, bolag }) => [id, namn, bolag]);
  const [a1, a2, b1] = [[SPELARE.a1, 'Spelare A1', 'Bolag A'], [SPELARE.a2, 'Spelare A2', 'Bolag A'], [SPELARE.b1, 'Spelare B1', 'Bolag B']];
  assert.deepEqual([await sok('spelare a'), await sok('spelare-b1'), await sok('finns inte')], [[a1, a2], [b1], []]);
  const spelaren = async (id: string) => data(await oppna<'scout', Spelaren | null>('/chef/konton/[spelare]', id, chefen, (tx, aktor) => lasSpelaren(tx, aktor, id)));
  assert.deepEqual([(await spelaren(SPELARE.a1))?.namn, (await spelaren(SPELARE.b1))?.namn], ['Spelare A1', 'Spelare B1']);
  // null är sidans 404. Ett id för någon i personalen säger alltså inte att hon finns.
  for (const id of [INGEN, KONTON.scout, KONTON.aAdmin, 'finns-inte']) assert.equal(await spelaren(id), null, id);

  let korda = 0;
  for (const huvuden of [await som('aAdmin', 'operator'), await som('aLasare', 'operator'), await som('a1', 'player'), new Headers()]) {
    for (const [vag, led] of [
      ['/chef/konton', ''], ['/chef/konton/personal', ''], ...[SPELARE.a1, SPELARE.b1, INGEN].map((id) => ['/chef/konton/[spelare]', id] as const),
    ] as const) {
      assert.deepEqual(await oppna<'scout', number>(vag, led, huvuden, async () => (korda += 1)), { nej: 'logga_in' }, `${vag} ${led}`);
    }
  }
  assert.equal(korda, 0);

  // Läsningarna nekar själva, också från en sida som släpper in bolaget. Felet säger aldrig om någon finns.
  const bolagets = await som('aAdmin', 'operator');
  const LASNINGAR: readonly ((tx: Tx, aktor: ScoutAktor) => Promise<unknown>)[] = [
    lasPersonalen,
    ...['Spelare A1', 'Spelare B1', 'finns inte', ''].map((ord) => (tx: Tx, aktor: ScoutAktor) => lasSpelarna(tx, aktor, ord)),
    ...[SPELARE.a1, SPELARE.b1, INGEN].flatMap((id) => [lasSpelaren, lasHandelserna].map((las) => (tx: Tx, aktor: ScoutAktor) => las(tx, aktor, id))),
  ];
  for (const [nr, las] of LASNINGAR.entries()) {
    let fel: unknown;
    const utfall = await oppna<'operator', unknown>('/spelbolag', '', bolagets, (tx, aktor) => las(tx, aktor as unknown as ScoutAktor).catch((orsak: unknown) => {
      fel = orsak instanceof SakertFel ? [orsak.kod, orsak.status, orsak.message] : orsak;
      throw orsak;
    }));
    assert.deepEqual([utfall, fel], [{ nej: 'nekad' }, ['nekad', 403, 'nekad']], `läsning ${nr}`);
  }

  // Sidan läser personalen i en egen transaktion, efter sin första.
  const inne = await oppna<'scout', true>('/chef/konton/personal', '', chefen, async () => true);
  if (!('aktor' in inne)) assert.fail('Sidan gick inte att läsa');
  const personalen = await lasKalla('Personalen', (tx) => lasPersonalen(tx, inne.aktor), hamtaPool);
  assert.deepEqual(personalen?.filter(({ du }) => du).map(({ id }) => id), [KONTON.scout], 'personalen gick inte att läsa');
});

test('utan läsrätt på spelarna eller bokföringen blir listan och händelserna null, aldrig tomma', async (t) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  const inne = await oppna<'scout', true>('/chef/konton', '', await som('scout', 'scout'), async () => true);
  if (!('aktor' in inne)) assert.fail('Sidan gick inte att läsa');
  const { aktor } = inne;
  const las = async () => ({
    listan: await lasKalla('Spelarna', (tx) => lasSpelarna(tx, aktor, ''), hamtaPool),
    sokningen: await lasKalla('Sökningen', (tx) => lasSpelarna(tx, aktor, 'Spelare A1'), hamtaPool),
    handelserna: await lasKalla('Händelserna', (tx) => lasHandelserna(tx, aktor, SPELARE.a1), hamtaPool),
  });
  const fore = await las();
  assert.deepEqual([fore.listan?.rader.length, fore.sokningen?.rader.length], [Object.keys(SPELARE).length, 1]);
  assert.deepEqual(fore.handelserna?.rader.map(({ slag, belopp, saldoEfter }) => [slag, belopp, saldoEfter]), [['start_credit', 100_000, 100_000]]);
  assert.equal(mock.callCount(), 0);
  for (const [tabell, vantat] of [
    ['play.players', { listan: null, sokningen: null, handelserna: null }], ['play.ledger', { ...fore, handelserna: null }],
  ] as const) {
    await somMigrator(async (admin) => void (await admin.query(`REVOKE SELECT ON ${tabell} FROM webb`)));
    try {
      assert.deepEqual(await las(), vantat, tabell);
    } finally {
      await somMigrator(async (admin) => void (await admin.query(`GRANT SELECT ON ${tabell} TO webb`)));
    }
  }
  assert.deepEqual(await las(), fore);
});

// Journalen, och namnen efter en borttagning ---------------------------------------------------------------------

/** Chefens aktör, för en läsning eller en ändring i en egen transaktion. */
async function chefensAktor(): Promise<ScoutAktor> {
  const inne = await oppna<'scout', true>('/chef', '', await som('scout', 'scout'), async () => true);
  return 'aktor' in inne ? inne.aktor : assert.fail('Chefen kom inte in');
}

test('journalen för ett bolag bär inget om ett annat, 25 rader åt gången, och ingen utom chefen når den', async () => {
  const MARKORD = 'markord-ur-detaljerna';
  await somMigrator(async (admin) => {
    const skriv = (bolag: string | null, vem: string, vad: string, slag: string, id: string, antal = 1) => admin.query(
      `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id, detail)
       SELECT $1, $2, $3, $4, $5, jsonb_build_object('reason', $6::text) FROM generate_series(1, $7::int)`, [bolag, vem, vad, slag, id, MARKORD, antal],
    );
    await skriv(BOLAG.a, KONTON.aAdmin, 'game.paused', 'game', SPEL.borttaget, 20);
    await skriv(BOLAG.b, KONTON.bAdmin, 'game.opened', 'game', SPEL.bOppet, 3);
    await skriv(BOLAG.a, KONTON.scout, 'player.blocked', 'player', SPELARE.a1, 10);
    await skriv(BOLAG.b, KONTON.scout, 'operator.suspended', 'operator', BOLAG.b);
    await skriv(null, KONTON.scout, 'account.removed', 'account', KONTON.aLasare);
  });
  const huvuden = await som('scout', 'scout');
  const las = async (bolagId: string | null, fore?: number) => data(await oppna<'scout', Awaited<ReturnType<typeof lasHandelser>>>(
    '/chef/bolag/journal', '', huvuden, (tx, aktor) => lasHandelser(tx, aktor, { bolagId, ...(fore === undefined ? {} : { fore }) })));
  const korta = (rader: readonly Handelse[]) => [...new Set(rader.map(({ vem, vad, om, bolag }) => [vem, vad, om, bolag].join('|')))];

  const forsta = await las(BOLAG.a);
  const andra = await las(BOLAG.a, forsta.nasta ?? assert.fail('Det finns äldre rader'));
  assert.deepEqual([forsta.rader.length, andra.rader.length, andra.nasta], [25, 5, null]);
  const nummer = [...forsta.rader, ...andra.rader].map(({ nr }) => nr);
  assert.deepEqual(nummer, [...new Set(nummer)].sort((a, b) => b - a), 'nyast först, och varje rad en gång');
  // Ett borttaget spel har kvar sitt namn. Spelaren som spärrades nämns inte.
  assert.deepEqual(korta([...forsta.rader, ...andra.rader]), ['Scout administratör|Ett spelarkonto spärrades||', 'Administratör A|Spelet pausades|Spel A3|']);
  for (const ord of [...AVSLOJAR, 'Administratör B', 'Spelare A1', SPELARE.a1, MARKORD]) assert.ok(!JSON.stringify([forsta, andra]).includes(ord), ord);

  const alla = await las(null);
  assert.deepEqual(korta(alla.rader), [
    'Scout administratör|Ett konto hos Scout togs bort||', 'Scout administratör|Bolaget stängdes|Bolag B|Bolag B',
    'Scout administratör|Ett spelarkonto spärrades||Bolag A', 'Administratör B|Spelet öppnades|Spel B1|Bolag B', 'Administratör A|Spelet pausades|Spel A3|Bolag A',
  ]);
  for (const ord of ['Läsare A', KONTON.aLasare, MARKORD]) assert.ok(!JSON.stringify(alla).includes(ord), ord);

  let korda = 0;
  const personer = [await som('aAdmin', 'operator'), await som('aLasare', 'operator'), await som('bAdmin', 'operator'), await som('a1', 'player'), new Headers()];
  for (const person of personer) {
    for (const [vag, led] of [['/chef/bolag/journal', ''], ['/chef/bolag/[bolag]/installningar', 'bolag-a']] as const) {
      assert.deepEqual(await oppna<'scout', number>(vag, led, person, async () => (korda += 1)), { nej: 'logga_in' }, vag);
    }
  }
  assert.equal(korda, 0);
  // Läsningen nekar själv, också bolagets administratör om hans eget bolag, och Scouts konto i utvecklarens vy.
  for (const bolagId of [BOLAG.a, BOLAG.b, null]) {
    const fran = await oppna<'operator', unknown>('/spelbolag', '', personer[0]!, (tx, aktor) => lasHandelser(tx, aktor as unknown as ScoutAktor, { bolagId }));
    assert.deepEqual(fran, { nej: 'nekad' }, `administratören ${bolagId}`);
    const utvecklarens = await provaSida<'scout', unknown>(
      app, { yta: 'scout', vy: 'utvecklare', ratt: 'bolag.lasa' }, { huvuden, vag: '/chef/bolag/journal' }, (tx, aktor) => lasHandelser(tx, aktor, { bolagId }));
    assert.deepEqual(utvecklarens, { nej: 'nekad' }, `utvecklaren ${bolagId}`);
  }
});

test('den som inte har ett eget namn står med sin maskerade adress, också när kollegan är borttagen hos Scout och raderna är många', async () => {
  const aktor = await chefensAktor();
  const skriva = <T>(gor: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, gor);
  for (const epost of ['kollega@scout.test', 'bertil@scout.test']) await skriva((tx) => bjudInScout(tx, aktor, { epost, roll: 'admin' }, skrivJournal));
  await skriva(async (tx) => {
    await lasBolagEnsam(tx, BOLAG.a);
    await bjudIn(tx, aktor, { operatorId: BOLAG.a, epost: 'vera@bolag-a.test', roll: 'admin', requestId: randomUUID() });
  });
  const { rows } = await transaktion(pool, (tx) => tx.query<{ id: string; epost: string }>(
    `SELECT account_id AS id, name_key AS epost FROM identity.account_logins WHERE name_key = ANY($1)`, [['kollega@scout.test', 'bertil@scout.test', 'vera@bolag-a.test']]), { lage: 'las' });
  const id = Object.fromEntries(rows.map((rad) => [rad.epost.split('@')[0], rad.id]));
  await somMigrator(async (admin) => {
    const skriv = (vem: string, antal: number) => admin.query(
      `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id)
       SELECT $1, $2, 'game.paused', 'game', $3 FROM generate_series(1, $4::int)`, [BOLAG.a, vem, SPEL.pausat, antal]);
    // Inbjudningarna hamnar längre bak än en läsning når.
    await skriv(KONTON.aAdmin, 240);
    for (const vem of [id.kollega!, id.bertil!, id.vera!]) await skriv(vem, 1);
  });

  const vilka = async (bolagId: string | null) => (await transaktion(pool, (tx) => lasHandelser(tx, aktor, { bolagId }), { lage: 'las' })).rader.map(({ vem }) => vem);
  for (const bolagId of [BOLAG.a, null]) assert.deepEqual((await vilka(bolagId)).slice(0, 3), ['v***@bolag-a.test', 'b***@scout.test', 'k***@scout.test'], String(bolagId));
  for (const vem of [id.kollega!, id.bertil!]) await skriva((tx) => taBortScout(tx, aktor, { kontoId: vem }, skrivJournal));
  const efter = ['v***@bolag-a.test', 'b***@scout.test (borttagen)', 'k***@scout.test (borttagen)'];
  assert.deepEqual((await vilka(BOLAG.a)).slice(0, 3), efter);
  const alla = await vilka(null);
  assert.deepEqual(alla.slice(2, 5), efter, 'de två borttagningarna står överst');
  for (const hel of ['kollega@', 'bertil@', 'vera@']) assert.ok(!JSON.stringify(alla).includes(hel), hel);
});

test('ett borttaget bolag har kvar sitt namn i översikten, hos spelaren och i journalen för alla bolag', async () => {
  const aktor = await chefensAktor();
  const [spel, spelare] = [randomUUID(), randomUUID()];
  const { id: bolag } = await transaktion(pool, (tx) => skapaBolag(tx, aktor, { slug: 'bolag-kort', namn: 'Bolag Kort', valuta: 'SEK', requestId: randomUUID() }));
  await somMigrator(async (admin) => {
    await admin.query('INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) VALUES ($1, $2, $3)', [bolag, ID.scener.scen1, KONTON.scout]);
    await admin.query(
      `INSERT INTO publish.games (id, operator_id, kind, name, currency, create_request_id) VALUES ($1, $2, 'blackjack', 'Spel Kort', 'SEK', gen_random_uuid())`, [spel, bolag]);
    await admin.query(
      `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(v, jsonb_build_object('game_id', $1::text, 'operator_id', $2::text, 'request_id', gen_random_uuid()))).*
       FROM publish.game_versions v WHERE v.game_id = $3 AND v.version = 1`, [spel, bolag, SPEL.oppet]);
    // Den första versionen ger spelet sitt bord.
    await admin.query('UPDATE publish.games SET current_version = 1 WHERE id = $1', [spel]);
    await admin.query(
      `SELECT play.create_player($1, $2, 'spelare-kort', NULL, 'Spelare Kort', 'sv', a.password_salt, a.password_hash, NULL) FROM identity.accounts a WHERE a.id = $3`,
      [spelare, bolag, KONTON.scout]);
    const { rows: [bord] } = await admin.query<{ id: string }>('SELECT id FROM play.tables WHERE game_id = $1', [spel]);
    await laggInAvgjord(admin, { bord: bord!.id, spelare, insats: 90_000, ater: 0, vid: forNu(1) });
  });

  const lasa = <T>(las: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, las, { lage: 'las' });
  const namnen = async () => ({
    oversikten: (await lasa((tx) => lasOversikten(tx, aktor, { ...VECKAN, val: { dagar: 7, valuta: 'SEK' } }))).bolagen.map(({ namn, slug }) => [namn, slug]),
    spelaren: (await lasa((tx) => lasSpelaren(tx, aktor, spelare)))?.bolag,
    listan: (await lasa((tx) => lasSpelarna(tx, aktor, 'Spelare Kort'))).rader.map((en) => en.bolag),
  });
  const fore = { oversikten: [['Bolag Kort', 'bolag-kort'], ['Bolag A', 'bolag-a']], spelaren: 'Bolag Kort', listan: ['Bolag Kort'] };
  assert.deepEqual(await namnen(), fore);
  await transaktion(pool, async (tx) => {
    const { namn, kvitto } = await provaBolagsborttagning(tx, aktor, bolag);
    await taBortBolagMedSpel(tx, aktor, { operatorId: bolag, namn, kvitto, requestId: randomUUID() });
  });
  // Bara länken försvinner: bolagets sida finns inte längre.
  assert.deepEqual(await namnen(), { ...fore, oversikten: [['Bolag Kort', null], ['Bolag A', 'bolag-a']] });
  assert.equal(await lasa((tx) => lasBolaget(tx, aktor, 'bolag-kort')), null);

  const { rader } = await lasa((tx) => lasHandelser(tx, aktor, { bolagId: null }));
  assert.deepEqual(rader.slice(0, 4).map(({ vem, vad, om, bolag: hos }) => [vem, vad, om, hos]), [
    ['Scout administratör', 'Bolaget togs bort', 'Bolag Kort', 'Bolag Kort'], ['Scout administratör', 'Spelet togs bort', 'Spel Kort', 'Bolag Kort'],
    ['Personen själv', 'Ett spelarkonto skapades', null, 'Bolag Kort'], ['Scout administratör', 'Bolaget skapades', 'Bolag Kort', 'Bolag Kort'],
  ]);
  // Dess egen journal går inte att läsa, så raderna finns bara i den för alla.
  await assert.rejects(lasa((tx) => lasHandelser(tx, aktor, { bolagId: bolag })), (fel) => fel instanceof SakertFel && fel.kod === 'saknas');
});
