// Spelarens egna uppgifter mot en riktig databas, som rollen webb: node --test prov/klick/startat/sidan/uppgifterna.test.ts
// Läsningarna bakom Profil och Historik, rutten som sparar namnet och språket, och rutten som ger bordet dess scen. Det är
// webbens egna filer som körs, med riktiga inloggningar. Bara databasen startas, varken webben eller Chrome.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Databaspool, skapaPool, transaktion, type Tx } from '@scout/grund-databas';
import { type App, provaSida, type Rutt, type Sidkrav, type SpelarAktor, type Yta } from '@scout/grund-konton';
import type { Spelarhistorik, Spelarrunda } from '@scout/grund-planbok/rapport';
import { type Fixturid, ID, INLOGGNING, laggInFixtur, laggInRunda, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';

const { bolag: BOLAG, spel: SPEL, bord: BORD, spelare: SPELARE } = ID;
const URSPRUNG = 'http://localhost';

// Databasen och rundorna -----------------------------------------------------------------------------------------

const databas = await startaDatabas();
const admin = skapaPool({ adress: kravEgenDator(databas.migrator), ca: databas.ca, max: 2, namn: 'prov' });
let webbpool: Databaspool | undefined;
after(async () => {
  await webbpool?.end();
  await admin.end();
  await databas.stang();
});
await laggInFixtur(admin);

const forNu = (dygn: number): Date => new Date(NU.getTime() - dygn * 24 * 60 * 60 * 1000);
/** Samma runda för tre spelare, med var sin insats. */
const [DELAD, LIKA, BORTTAGEN, BOLAG_B] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
/** I en annan ordning än den de spelades i. Den sista är ett spel som är borttaget. */
const RUNDOR = [
  { id: LIKA, bord: BORD.oppet, vid: forNu(3), spelarna: [[SPELARE.a1, 5_000, 5_000]] },
  { id: DELAD, bord: BORD.oppet, vid: forNu(1), spelarna: [[SPELARE.a1, 10_000, 2_500], [SPELARE.a2, 5_000, 10_000], [SPELARE.scout1, 7_000, 0]] },
  { id: BOLAG_B, bord: BORD.bOppet, vid: forNu(1), spelarna: [[SPELARE.b1, 33_300, 0]] },
  { id: BORTTAGEN, bord: BORD.borttaget, vid: forNu(2), spelarna: [[SPELARE.a1, 2_000, 6_000]] },
] as const;
for (const { id, bord, vid, spelarna } of RUNDOR) {
  await transaktion(admin, async (tx) => {
    await laggInRunda(tx, { bord, id, avgjord: true });
    for (const [spelare, insats, ater] of spelarna) {
      const { rowCount } = await tx.query(
        `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency,
           staked_minor, returned_minor, settled_at)
         SELECT $1::uuid, p.id, b.operator_id, p.operator_id, b.game_id, b.id, p.currency, $4::bigint, $5::bigint, $6::timestamptz
         FROM play.tables b, play.players p WHERE b.id = $2::uuid AND p.id = $3::uuid`,
        [id, bord, spelare, insats, ater, vid.toISOString()],
      );
      assert.equal(rowCount, 1);
    }
  });
}

// Webbens egen miljö ---------------------------------------------------------------------------------------------

// Före importen av webbens filer: de läser adressen en gång, och poolen tar Nodes egna certifikat.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT']) delete process.env[namn];
Object.assign(process.env, { PUBLIK_ADRESS: URSPRUNG, WEBB_DATABAS_URL: kravEgenDator(databas.webb) });

// Webben är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till.
type Sprak = 'sv' | 'en';
type Uppgifter = {
  spelare: { namn: string; sprak: Sprak; saldo: number | null; valuta: string | null };
  bolag: { slug: string; namn: string } | null;
};
type Historiken = Uppgifter & { summor: Spelarhistorik | null; rundor: readonly Spelarrunda[]; namn: ReadonlyMap<string, string> };
type Las<T> = (tx: Tx, aktor: SpelarAktor) => Promise<T>;
type Scenpaket = {
  version: number; scen: { sceneId: string; version: number; dealer: { slag: string } } | null; klipp: readonly unknown[]; utseende: unknown;
};
type Sidlistan = { SIDOR: readonly { vag: string; skydd: unknown }[] };
const webbens = async <T>(fil: string): Promise<T> =>
  (await import(pathToFileURL(join(import.meta.dirname, '../../../../ytor/webb', fil)).href)) as T;

const { app: hamtaApp, pool } = await webbens<{ app(): App; pool(): Promise<Databaspool> }>('miljo.ts');
webbpool = await pool();
const app = hamtaApp();
const { SIDOR } = await webbens<Sidlistan>('sidor.ts');
const { lasSpelaruppgifter } = await webbens<{ lasSpelaruppgifter: Las<Uppgifter> }>('app/profil/spelaruppgifter.ts');
const { lasHistoriken } = await webbens<{ lasHistoriken: Las<Historiken> }>('app/historik/historiken.ts');
const { PUT } = await webbens<{ PUT: Rutt }>('app/api/spelare/profil/route.ts');
const { GET: hamtaScen } = await webbens<{ GET: Rutt }>('app/api/spelare/scen/route.ts');

type Person = keyof Fixturid['konton'] | keyof Fixturid['spelare'];
const ytanFor = (vem: Person): Yta => (vem === 'scout' ? 'scout' : vem in SPELARE ? 'player' : 'operator');
const kakor = new Map<Person, Promise<string>>();
/** En inloggning per person, och ingen kaka för den som är utloggad. Kakan stannar i minnet. */
const kakaFor = async (vem: Person | null): Promise<string> => {
  if (vem === null) return '';
  const inne = kakor.get(vem) ?? loggaInMed(app, { namn: INLOGGNING[vem], losenord: PROVLOSENORD }, ytanFor(vem))
    .then((svaret) => svaret.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; '));
  kakor.set(vem, inne);
  return inne;
};

/** Sidan i listan, med dess eget skydd, som skyddadSida kör den. Ett nej är ordet som sidan får. */
async function oppna<T>(vag: '/profil' | '/historik', vem: Person | null, las: Las<T>): Promise<T | string> {
  const rad = SIDOR.find((en) => en.vag === vag) ?? assert.fail(vag);
  const utfall = await provaSida<'player', T>(app, rad.skydd as Sidkrav<'player'>, { huvuden: new Headers({ cookie: await kakaFor(vem) }), vag }, las);
  return 'data' in utfall ? utfall.data : utfall.nej;
}
async function historiken(vem: Person): Promise<Historiken> {
  const data = await oppna('/historik', vem, lasHistoriken);
  return typeof data === 'string' ? assert.fail(`${vem}: sidan sa ${data}`) : data;
}
/** Ingen av de här fick ett svar med uppgifter i. */
const UTANFOR: readonly (Person | null)[] = [null, 'scout', 'aAdmin', 'aLasare'];

test('var och en ser bara sina egna rundor, senast först, med spelets namn och i sin egen valuta', async () => {
  const runda = (rundaId: string, spelId: string, insats: number, ater: number, valuta: string, dygn: number) =>
    ({ rundaId, spelId, insats, ater, netto: ater - insats, valuta, vid: forNu(dygn) });
  const [A1, A3, B1] = [[SPEL.oppet, 'Spel A1'], [SPEL.borttaget, 'Spel A3'], [SPEL.bOppet, 'Spel B1']] as const;
  const vantat = {
    // Spel A3 är borttaget. Namnet och pengarna står kvar.
    a1: {
      namn: 'Spelare A1', bolag: { slug: 'bolag-a', namn: 'Bolag A' }, spelen: [A1, A3], summor: ['SEK', 3, 1, 1, 17_000, 13_500, -3_500],
      rundor: [runda(DELAD, SPEL.oppet, 10_000, 2_500, 'SEK', 1), runda(BORTTAGEN, SPEL.borttaget, 2_000, 6_000, 'SEK', 2), runda(LIKA, SPEL.oppet, 5_000, 5_000, 'SEK', 3)],
    },
    a2: {
      namn: 'Spelare A2', bolag: { slug: 'bolag-a', namn: 'Bolag A' }, spelen: [A1], summor: ['SEK', 1, 1, 0, 5_000, 10_000, 5_000],
      rundor: [runda(DELAD, SPEL.oppet, 5_000, 10_000, 'SEK', 1)],
    },
    b1: {
      namn: 'Spelare B1', bolag: { slug: 'bolag-b', namn: 'Bolag B' }, spelen: [B1], summor: ['EUR', 1, 0, 1, 33_300, 0, -33_300],
      rundor: [runda(BOLAG_B, SPEL.bOppet, 33_300, 0, 'EUR', 1)],
    },
    // Scouts egen spelare vid bolag A:s bord. Hon hör inte till bolag A.
    scout1: {
      namn: 'Spelare Scout 1', bolag: null, spelen: [A1], summor: ['SEK', 1, 0, 1, 7_000, 0, -7_000],
      rundor: [runda(DELAD, SPEL.oppet, 7_000, 0, 'SEK', 1)],
    },
    // Utan rundor är summorna nollor i spelarens valuta. De är lästa, inte okända.
    b2: { namn: 'Spelare B2', bolag: { slug: 'bolag-b', namn: 'Bolag B' }, spelen: [], summor: ['EUR', 0, 0, 0, 0, 0, 0], rundor: [] },
    // Bolaget är stängt, så det finns ingen lobby att gå till.
    avstangt1: { namn: 'Spelare C1', bolag: null, spelen: [], summor: ['SEK', 0, 0, 0, 0, 0, 0], rundor: [] },
  } as const;
  for (const [vem, vad] of Object.entries(vantat) as [keyof typeof vantat, (typeof vantat)[keyof typeof vantat]][]) {
    const { spelare, bolag, summor, rundor, namn } = await historiken(vem);
    assert.deepEqual(rundor, vad.rundor, vem);
    assert.deepEqual([...namn].sort(), [...vad.spelen].sort(), vem);
    const [valuta, antal, vunna, forlorade, insats, ater, netto] = vad.summor;
    const { senaste, ...resten } = summor!;
    assert.deepEqual(resten, { valuta, rundor: antal, vunna, forlorade, insats, ater, netto }, vem);
    assert.deepEqual(senaste?.vid, vad.rundor[0]?.vid, vem);
    assert.deepEqual([spelare, bolag], [{ namn: vad.namn, sprak: 'sv', saldo: 100_000, valuta }, vad.bolag], vem);
    // Profil läser samma uppgifter.
    assert.deepEqual(await oppna('/profil', vem, lasSpelaruppgifter), { spelare, bolag }, vem);
  }
});

test('utloggad, Scouts konto och bolagets konton skickas till inloggningen, och läsningen körs aldrig', async () => {
  let korda = 0;
  for (const vag of ['/profil', '/historik'] as const) {
    for (const vem of UTANFOR) {
      const las = async (): Promise<true> => {
        korda += 1;
        return true;
      };
      assert.equal(await oppna(vag, vem, las), 'logga_in', `${vem} ${vag}`);
    }
  }
  assert.equal(korda, 0);
});

// Rutten ---------------------------------------------------------------------------------------------------------

type Svaret = [status: number, kropp: unknown];
/** Statusen, och koden eller kroppen. En sträng som kropp skickas som den är. */
async function spara(vem: Person | null, kropp: unknown, ursprung = URSPRUNG): Promise<Svaret> {
  const svaret = await PUT(new Request(`${URSPRUNG}/api/spelare/profil`, {
    method: 'PUT', headers: { origin: ursprung, 'content-type': 'application/json', cookie: await kakaFor(vem) },
    body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
  }), { params: Promise.resolve({}) });
  const { begaran: _, ...resten } = (await svaret.json()) as Record<string, unknown>;
  return [svaret.status, resten.kod ?? resten];
}

const TABELLER = ['identity.accounts', 'play.players', 'play.ledger'] as const;
/** Ett avtryck av varje rad i kontona, spelarna och bokföringen. */
const sparat = async (): Promise<ReadonlyMap<string, string>> => {
  const { rows } = await admin.query<{ rad: string; avtryck: string }>(
    TABELLER.map((tabell) => `SELECT '${tabell} ' || id AS rad, md5(t::text) AS avtryck FROM ${tabell} t`).join(' UNION ALL '),
  );
  return new Map(rows.map(({ rad, avtryck }) => [rad, avtryck]));
};
/** Raderna som är nya, borta eller ändrade. */
const andrade = (fore: ReadonlyMap<string, string>, efter: ReadonlyMap<string, string>): string[] =>
  [...new Set([...fore.keys(), ...efter.keys()])].filter((rad) => fore.get(rad) !== efter.get(rad));
const profilen = async (spelare: string): Promise<{ visningsnamn: string; sprak: string }> => (await admin.query<{ visningsnamn: string; sprak: string }>(
  'SELECT display_name AS visningsnamn, locale AS sprak FROM identity.accounts WHERE id = $1', [spelare])).rows[0]!;

const NY = { visningsnamn: 'Nytt namn', sprak: 'en' };

test('spelaren ändrar bara sin egen rad, och sidan har det nya namnet och språket', async () => {
  const fore = await sparat();
  assert.ok(TABELLER.every((tabell) => [...fore.keys()].some((rad) => rad.startsWith(tabell))));
  // Blanksteg för mycket städas, och svaret är det som sparades.
  assert.deepEqual(await spara('a1', { ...NY, visningsnamn: '  Nytt   namn ' }), [200, NY]);
  assert.deepEqual(andrade(fore, await sparat()), [`identity.accounts ${SPELARE.a1}`]);
  const { spelare, rundor } = await historiken('a1');
  assert.deepEqual([spelare, rundor.length], [{ namn: 'Nytt namn', sprak: 'en', saldo: 100_000, valuta: 'SEK' }, 3]);
  assert.equal((await historiken('a2')).spelare.namn, 'Spelare A2');
});

test('två tryck i samma ögonblick ger båda ja, och det som är sparat är en hel sparning, aldrig en blandning', async () => {
  const [ett, tva] = [{ visningsnamn: 'Namn ett', sprak: 'sv' }, { visningsnamn: 'Namn två', sprak: 'en' }];
  assert.deepEqual(await Promise.all([spara('a2', ett), spara('a2', ett)]), [[200, ett], [200, ett]]);
  assert.deepEqual(await profilen(SPELARE.a2), ett);
  const fore = await sparat();
  // Samma sak en gång till ändrar ingenting.
  assert.deepEqual(await spara('a2', ett), [200, ett]);
  assert.deepEqual(andrade(fore, await sparat()), []);
  for (let varv = 0; varv < 5; varv += 1) {
    assert.deepEqual(await Promise.all([spara('a2', ett), spara('a2', tva)]), [[200, ett], [200, tva]]);
    const nu = await profilen(SPELARE.a2);
    assert.deepEqual(nu, nu.sprak === 'sv' ? ett : tva);
  }
  assert.ok(andrade(fore, await sparat()).every((rad) => rad === `identity.accounts ${SPELARE.a2}`));
});

test('ett annat konto, ett saldo, en valuta eller ett bolag i kroppen är ett nej, och inget ändras', async () => {
  const fore = await sparat();
  const extra = [
    { id: SPELARE.a2 }, { spelarId: SPELARE.a2 }, { kontoId: SPELARE.a2 }, { saldo: 1 }, { balance_minor: 1 }, { valuta: 'EUR' },
    { bolag: BOLAG.b }, { namn: INLOGGNING.a2 }, { roll: 'admin' },
  ].map((falt) => ({ ...NY, ...falt }));
  const fel = [{}, { visningsnamn: 'Bara namnet' }, { sprak: 'sv' }, { ...NY, sprak: 'de' }, { ...NY, visningsnamn: 'A' },
    { ...NY, visningsnamn: 'a'.repeat(41) }, { ...NY, visningsnamn: 'Rad\nbrott' }, { ...NY, visningsnamn: 1 }];
  for (const kropp of [...extra, ...fel]) assert.deepEqual(await spara('b1', kropp), [422, 'ogiltigt'], JSON.stringify(kropp));
  // Det som inte ens är ett objekt stoppas före fälten.
  for (const kropp of ['{', [], [NY], null]) assert.deepEqual(await spara('b1', kropp), [400, 'felformad'], JSON.stringify(kropp));
  assert.deepEqual(await spara('b1', NY, 'https://annan.example'), [403, 'nekad']);
  assert.deepEqual(andrade(fore, await sparat()), []);
  // Samma konto med bara de två fälten. Annars hade nejen kunnat bero på kontot.
  assert.deepEqual(await spara('b1', NY), [200, NY]);
});

test('utloggad, Scouts konto, bolagets konton och en spelare som har stängts av får 401, och inget ändras', async () => {
  await kakaFor('b2');
  await admin.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [SPELARE.b2]);
  const fore = await sparat();
  for (const vem of [...UTANFOR, 'b2'] as const) {
    assert.deepEqual(await spara(vem, NY), [401, 'ej_inloggad'], String(vem));
    // Lika för en kropp som inte duger: svaret säger inget om den.
    assert.deepEqual(await spara(vem, {}), [401, 'ej_inloggad'], String(vem));
    assert.deepEqual(andrade(fore, await sparat()), [], String(vem));
  }
  assert.equal(await oppna('/historik', 'b2', lasHistoriken), 'logga_in');
});

// Bordets scen ---------------------------------------------------------------------------------------------------

async function fragaScenen(vem: Person | null, sok: Record<string, string>): Promise<Svaret> {
  const svaret = await hamtaScen(new Request(`${URSPRUNG}/api/spelare/scen?${new URLSearchParams(sok)}`, {
    headers: { cookie: await kakaFor(vem) },
  }), { params: Promise.resolve({}) });
  const { begaran: _, ...resten } = (await svaret.json()) as Record<string, unknown>;
  return [svaret.status, resten];
}
const scenen = (vem: Person | null, bord: string, version: number): Promise<Svaret> => fragaScenen(vem, { bord, version: String(version) });

test('bordets scen går bara till den som får spela där, och varje nej är samma svar som för ett bord som inte finns', async (t) => {
  // Fixturens filer ligger i det privata lagret, och då är varje bord platt. Här får spelaren se dem.
  await admin.query("UPDATE studio.assets SET store = 'public'");
  process.env.FILVARD = 'lager.example.test';
  t.after(() => { delete process.env.FILVARD; });

  /** Spelets version, och scenen med sin egen version. */
  const last = async (vem: Person, bord: string, version: number): Promise<unknown> => {
    const [status, kropp] = await scenen(vem, bord, version);
    const { version: spelets, scen, klipp, utseende, ...mer } = kropp as Scenpaket;
    assert.deepEqual([status, klipp, mer], [200, [], {}], vem);
    // Bolagets id stannar på servern, också i listan att välja ur.
    assert.doesNotMatch(JSON.stringify({ scen, utseende }), new RegExp(Object.values(BOLAG).join('|')));
    return [spelets, scen?.sceneId, scen?.version, scen?.dealer.slag];
  };
  const { scen1, scen2 } = ID.scener;
  for (const vem of ['a1', 'scout1'] as const) assert.deepEqual(await last(vem, BORD.oppet, 2), [2, scen1, 2, 'docka'], vem);
  // Bordet kan ha kvar en äldre version tills nästa runda.
  assert.deepEqual(await last('a1', BORD.oppet, 1), [1, scen1, 1, 'docka']);
  assert.deepEqual(await last('b1', BORD.bOppet, 1), [1, scen2, 1, 'docka']);

  const finnsInte: Svaret = [404, { kod: 'saknas' }];
  const nej: readonly (readonly [string, Person, string, number])[] = [
    ['ett okänt bord', 'a1', randomUUID(), 1], ['inget id', 'a1', 'x', 1],
    ['ett annat bolags bord', 'b1', BORD.oppet, 2], ['ett annat bolags bord, åt andra hållet', 'a1', BORD.bOppet, 1],
    ['ett stängt bolags spelare', 'avstangt1', BORD.oppet, 2],
    ['ett pausat spel', 'a1', BORD.pausat, 1], ['ett borttaget spel', 'a1', BORD.borttaget, 1],
    ['en version som inte gäller än', 'a1', BORD.oppet, 3], ['version 0', 'a1', BORD.oppet, 0],
  ];
  for (const [vad, vem, bord, version] of nej) assert.deepEqual(await scenen(vem, bord, version), finnsInte, vad);
  // En fråga som saknar något är samma svar för varje bord. Den som inte är inloggad får 401 först.
  const halva: readonly Record<string, string>[] = [{}, { bord: BORD.oppet }, { bord: BORD.bOppet }, { version: '2' }];
  for (const sok of halva) assert.deepEqual(await fragaScenen('a1', sok), [422, { kod: 'ogiltigt' }], JSON.stringify(sok));
  for (const vem of UTANFOR) {
    for (const bord of [BORD.oppet, randomUUID()]) assert.deepEqual(await scenen(vem, bord, 2), [401, { kod: 'ej_inloggad' }], String(vem));
    assert.deepEqual(await fragaScenen(vem, {}), [401, { kod: 'ej_inloggad' }], String(vem));
  }
});
