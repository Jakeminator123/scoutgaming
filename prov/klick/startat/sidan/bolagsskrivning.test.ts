// Webbens rutter som ändrar ett bolag, en spelare eller personalen, mot en riktig databas: node --test prov/klick/startat/sidan/bolagsskrivning.test.ts
// Det är rutternas egna filer som körs, genom webbens egen miljö.ts och som rollen webb, med riktiga inloggningar. Bara
// databasen startas. Läsningarna prövas i bolagsgrans.test.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { after, test, type TestContext } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Bolag, type BolagsAktor, lasTeam, type Medlem, type Ratt, type ScoutAktor, valjLosenord } from '@scout/grund-bolag';
import { type Databaspool, skapaPool, type Tx } from '@scout/grund-databas';
import { type App, type Brev, type Mejl, oppen, type Rutt, skyddad, type Svar, svar, type Yta } from '@scout/grund-konton';
import { lasAktuellVersion, lasBolagslista, lasBolagslobby, skapaSpel, slaUppAdress, tilldelaScen } from '@scout/grund-publicering';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { spelgranser } from '@scout/spel-blackjack/kontrakt/granser';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { EGNA_SCENER, egnaVersionen, geEgnaScener } from '../../startprogram/egna-scener.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';

const { bolag: BOLAG, bord: BORD, konton: KONTON, scener: SCENER, spel: SPEL, spelare: SPELARE } = ID;
const URSPRUNG = 'http://localhost';

// Databasen, och webbens egen miljö ------------------------------------------------------------------------------

const databas = await startaDatabas();
const admin = skapaPool({ adress: kravEgenDator(databas.migrator), ca: databas.ca, max: 2, namn: 'prov' });
let webbpool: Databaspool | undefined;
after(async () => {
  await webbpool?.end();
  await admin.end();
  await databas.stang();
});
await laggInFixtur(admin);
// Med i det avstängda bolaget, så att det är bolagets läge som prövas och inte ett medlemskap som saknas.
await admin.query(`INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')`, [
  BOLAG.avstangt, KONTON.aAdmin,
]);
// Tre konton till hos Scout, med samma lösenord som fixturens konton. Kollegan är en administratör som det första provet tar bort.
const KOLLEGAN = '00000000-0000-4000-8000-0000000001fe';
for (const [roll, namn, id] of [['developer', 'utvecklare-prov', null], ['chief', 'chef-prov', null], ['admin', 'kollega-prov', KOLLEGAN]]) {
  await admin.query(
    `WITH ny AS (
       INSERT INTO identity.accounts (id, role, display_name, password_salt, password_hash)
       SELECT coalesce($4::uuid, gen_random_uuid()), $2, 'Extra prov', a.password_salt, a.password_hash FROM identity.accounts a WHERE a.id = $1 RETURNING id
     ) INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT $3, id, 'name' FROM ny`,
    [KONTON.scout, roll, namn, id],
  );
}
// Scener som går att lägga ut. Fixturens två har sina filer i det privata lagret och syns inte i valen.
await geEgnaScener({ databas, bolag: 'bolag-a' });
const [START, STUDIO, SALONG] = EGNA_SCENER.map(({ sceneId }) => sceneId) as [string, string, string];

// Allt före importen av rutterna: de läser adressen en gång, och poolen tar Nodes egna certifikat.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT']) delete process.env[namn];
Object.assign(process.env, { PUBLIK_ADRESS: URSPRUNG, WEBB_DATABAS_URL: kravEgenDator(databas.webb) });

// Webben är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till.
type Lage<A> = { tx: Tx; aktor: A; bolag: Bolag };
type Med = { delar: Readonly<Record<string, string>> };
type Skyddet = {
  medBolag<T>(ratt: Ratt, gor: (p: Lage<BolagsAktor>) => Promise<T>): (tx: Tx, aktor: BolagsAktor, p: Med) => Promise<T>;
  medBolagHosChefen<T>(ratt: Ratt, gor: (p: Lage<ScoutAktor>) => Promise<T>): (tx: Tx, aktor: ScoutAktor, p: Med) => Promise<T>;
};
type Inbjudan = { epost: string; roll: 'admin' | 'member'; igen: number | null };
type Inbjudningen = {
  bjudInEnGang(p: Lage<BolagsAktor | ScoutAktor> & { begaran: string }, u: Inbjudan, brevet?: Mejl | null): Promise<() => Promise<Svar>>;
  lasTeamet(tx: Tx, aktor: BolagsAktor | ScoutAktor, bolagId: string, farLasaJournalen: boolean): Promise<{ team: readonly Medlem[]; sedd: number }>;
};
type Teamraden = { konto: string; revision: number; namn: string; kan: string | null };
type Teamets = { lasTeamsidan(p: Lage<BolagsAktor>): Promise<{ rader: readonly Teamraden[]; sedd: number }> };
type Personalen = { bjudInPersonal(p: { tx: Tx; aktor: ScoutAktor }, epost: string, brevet?: Mejl | null): Promise<() => Promise<Svar>> };
const webbens = async <T>(fil: string): Promise<T> =>
  (await import(pathToFileURL(join(import.meta.dirname, '../../../../ytor/webb', fil)).href)) as T;

const { app: hamtaApp, pool } = await webbens<{ app(): App; pool(): Promise<Databaspool> }>('miljo.ts');
webbpool = await pool();
const app = hamtaApp();
const { medBolag, medBolagHosChefen } = await webbens<Skyddet>('delar/med-bolag.ts');
const { bjudInEnGang, lasTeamet } = await webbens<Inbjudningen>('delar/inbjudan.ts');
const { lasTeamsidan } = await webbens<Teamets>('app/spelbolag/[bolag]/team/teamet.ts');
const { teamrader } = await webbens<{ teamrader(team: readonly Medlem[], jag: string): readonly Teamraden[] }>('delar/team.ts');
/** Ändra spel som webbläsaren får det, och kroppen som formuläret gör av valen. */
type Andringssidan = { spel: { revision: number }; valen: object; nu: { bakgrund: string; bord: string; namn: string } };
const { lasSpeletssida } = await webbens<{ lasSpeletssida(p: Lage<BolagsAktor> & Med): Promise<Andringssidan | null> }>('app/spelbolag/[bolag]/spel/[spel]/spelet.ts');
const { andringskropp } = await webbens<{ andringskropp(val: object, valen: object, revision: number): object }>('app/spelbolag/spelval.ts');
/** Nytt spel som webbläsaren får det, och formulärets tryck på Publicera. */
type Nyttsidan = { valen: object; forval: object };
type Nyttforsok = {
  forvalt(valen: object, forval: object): object;
  skapaSpelforsok(p: { visa(lage: object): void; ga(vag: string): void; minne: object; hamta: typeof fetch }): { publicera(p: { bolag: string; val: object; valen: object }): Promise<void> };
};
type Minnet = { skapaForsoksminne(p: { konto: string; bolag: string }, lagring: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): object };
const { lasNyttSpelsidan } = await webbens<{ lasNyttSpelsidan(p: Lage<BolagsAktor>): Promise<Nyttsidan> }>('app/spelbolag/[bolag]/nytt/nytt.ts');
const { forvalt, skapaSpelforsok } = await webbens<Nyttforsok>('app/spelbolag/spelval.ts');
const { skapaForsoksminne } = await webbens<Minnet>('app/spelbolag/forsoksminne.ts');
const { bjudInPersonal } = await webbens<Personalen>('app/chef/konton/personal/personalen.ts');

const VAGAR = {
  nytt: 'chef/bolag', scener: 'chef/bolag/[bolag]/scener', chefensTeam: 'chef/bolag/[bolag]/team', chefensMedlem: 'chef/bolag/[bolag]/team/medlem',
  team: 'spelbolag/[bolag]/team', medlem: 'spelbolag/[bolag]/team/medlem', spel: 'spelbolag/[bolag]/spel',
  andra: 'spelbolag/[bolag]/spel/[spel]', lage: 'spelbolag/[bolag]/spel/[spel]/lage',
  spelare: 'chef/spelare', personal: 'chef/personal', personBort: 'chef/personal/ta-bort',
  spelLage: 'chef/bolag/[bolag]/spel/lage', spelProva: 'chef/bolag/[bolag]/spel/prova', spelBort: 'chef/bolag/[bolag]/spel/ta-bort',
  bolagLage: 'chef/bolag/[bolag]/lage', bolagProva: 'chef/bolag/[bolag]/prova', bolagBort: 'chef/bolag/[bolag]/ta-bort',
  bolagNamn: 'chef/bolag/[bolag]/namn',
} as const;
type Ruttnamn = keyof typeof VAGAR;
const RUTTER = Object.fromEntries(await Promise.all(Object.entries(VAGAR).map(async ([namn, vag]) =>
  [namn, (await webbens<{ POST: Rutt }>(`app/api/${vag}/route.ts`)).POST]))) as Record<Ruttnamn, Rutt>;
/** Chefens kontroll. Också en chef utan administratörens roll har rätten. */
const KONTROLLEN = ['spelLage', 'spelProva', 'spelBort', 'bolagLage', 'bolagProva', 'bolagBort', 'bolagNamn'] as const;
/** De enda som går i ett avstängt bolag. */
const I_AVSTANGT: readonly Ruttnamn[] = ['spelProva', 'spelBort', 'bolagLage', 'bolagProva', 'bolagBort', 'bolagNamn'];
/** Chefens rutter med bolaget i adressen. */
const HOS_BOLAGET = ['scener', 'chefensTeam', 'chefensMedlem', ...KONTROLLEN] as const;
const KONTONAS = ['spelare', 'personal', 'personBort'] as const;
const CHEFENS = ['nytt', ...HOS_BOLAGET, ...KONTONAS] as const;
const BOLAGETS = ['team', 'medlem', 'spel', 'andra', 'lage'] as const;

// Personerna, trycken och det som är sparat ----------------------------------------------------------------------

/** chef är en chef utan administratörens roll. */
const NAMN = { ...INLOGGNING, utvecklare: 'utvecklare-prov', chef: 'chef-prov' };
type Person = keyof typeof NAMN;
const YTAN: Partial<Record<Person, Yta>> = { scout: 'scout', utvecklare: 'scout', chef: 'scout', a1: 'player' };
const kakan = (inne: Response): string => inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');
const kakor = new Map<Person, Promise<string>>();
/** En inloggning per person. Kakan stannar i minnet. */
const kakaFor = (vem: Person): Promise<string> => {
  const inne = kakor.get(vem) ?? loggaInMed(app, { namn: NAMN[vem], losenord: PROVLOSENORD }, YTAN[vem] ?? 'operator').then(kakan);
  kakor.set(vem, inne);
  return inne;
};

type Utfall = { status: number; kropp: Record<string, unknown>; vanta: string | null };
/** Fixturens öppna spel hos bolag A. */
const SPEL_A1 = 'spel-a1';
/**
 * En sträng som kropp skickas som den är. begaran är begärans nummer, och nytt varje gång. spel är spelets adress, och origin
 * sidan som knappen står på.
 */
async function kor(rutt: Rutt, cookie: string, slug: string, kropp: unknown, spel = SPEL_A1, origin = URSPRUNG): Promise<Utfall> {
  const svaret = await rutt(new Request(`${URSPRUNG}/api/prov`, {
    method: 'POST', headers: { origin, 'content-type': 'application/json', cookie },
    body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
  }), { params: Promise.resolve({ bolag: slug, spel }) });
  const { begaran: _, ...resten } = (await svaret.json()) as Record<string, unknown>;
  return { status: svaret.status, kropp: resten, vanta: svaret.headers.get('retry-after') };
}
const tryck = async (vem: Person | null, rutt: Ruttnamn, slug: string, kropp: unknown, spel?: string): Promise<Utfall> =>
  kor(RUTTER[rutt], vem ? await kakaFor(vem) : '', slug, kropp, spel);
const svarade = ({ status, kropp }: Utfall): [number, unknown] => [status, kropp.kod ?? kropp];
const sorterade = (utfall: readonly Utfall[]): [number, unknown][] => utfall.map(svarade).sort(([a], [b]) => a - b);

const TABELLER = [
  'identity.operators', 'identity.accounts', 'identity.operator_memberships', 'identity.account_tokens', 'identity.journal', 'publish.operator_scenes',
  'publish.games', 'publish.game_addresses', 'publish.game_versions', 'play.players', 'play.ledger', 'play.wallet_reservations',
];
/** Antalet rader och ett avtryck av dem, för varje tabell som rutterna skriver i. */
const sparat = async (): Promise<unknown> => (await admin.query(TABELLER.map((tabell) =>
  `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;
const rader = async <T extends object>(fraga: string, varden: unknown[]): Promise<T[]> => (await admin.query(fraga, varden)).rows as T[];
const journalen = async (bolagId: string, handling: string): Promise<number> =>
  (await rader('SELECT 1 FROM identity.journal WHERE operator_id = $1 AND action = $2', [bolagId, handling])).length;
/** Det som sidan får veta när teamet läses nu, och skickar tillbaka med Skicka igen. */
const seddNu = async (bolagId: string): Promise<number> =>
  Number((await rader<{ nr: string | null }>('SELECT max(id) AS nr FROM identity.journal WHERE operator_id = $1', [bolagId]))[0]?.nr ?? 0);
type Medlemsrad = { konto: string; roll: string; lage: string; revision: number; lank: string | null };
/** Medlemmen med den e-posten eller det inloggningsnamnet, och avtrycket av kontots länk. */
const medlemmen = async (bolagId: string, namn: string): Promise<Medlemsrad | undefined> => (await rader<Medlemsrad>(
  `SELECT m.account_id AS konto, m.role AS roll, m.status AS lage, m.revision, t.digest AS lank
   FROM identity.operator_memberships m JOIN identity.account_logins l ON l.account_id = m.account_id
   LEFT JOIN identity.account_tokens t ON t.account_id = m.account_id WHERE m.operator_id = $1 AND l.name_key = $2`, [bolagId, namn]))[0];

type Spelbyte = { scen?: string; [val: string]: unknown };
/** Det som formuläret skickar: startscenen med dess egen bakgrund och eget bord, och en ny nyckel. Versionen är scenens. */
const nyttSpel = ({ scen = START, ...byt }: Spelbyte = {}): object => ({
  nyckel: randomUUID(), namn: 'Nya bordet', sprak: 'sv', grans: 'prive', scen, version: egnaVersionen(scen), bakgrund: null, bord: null, ...byt,
});

const OKAND = '00000000-0000-4000-8000-0000000003ff';
/** Lägger scenen i bolagets lista som utvecklaren. Webben har ingen sådan rutt: på riktigt gör studions Lägg ut det. */
const ge = async (slug: string, scen: string): Promise<void> => {
  const rutt = skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'scen.tilldela', indata: () => ({}) }, ({ tx, aktor, delar, begaran }) =>
    medBolagHosChefen('scen.tilldela', async ({ bolag }) => {
      await tilldelaScen(tx, aktor, { operatorIds: [bolag.id], sceneId: scen, requestId: begaran });
      return svar(200, { ok: true });
    })(tx, aktor, { delar }));
  assert.deepEqual(svarade(await kor(rutt, await kakaFor('utvecklare'), slug, {})), [200, { ok: true }]);
};
/** Chefens Ta bort. */
const taScenen = async (slug: string, scen: string): Promise<void> =>
  assert.deepEqual(svarade(await tryck('scout', 'scener', slug, { scen })), [200, { ok: true }]);

/** Kvittot ur kontrollen, som den som är inne på sidan får det. */
const kvittot = async (slug: string, spel?: string): Promise<string> => {
  const { status, kropp } = await tryck('scout', spel ? 'spelProva' : 'bolagProva', slug, spel ? { spel } : {});
  assert.ok(status === 200 && typeof kropp.kvitto === 'string', JSON.stringify(kropp));
  return kropp.kvitto;
};

/**
 * Kroppar som ändrar något när rätt konto skickar dem till bolag A. Sist i det första provet gör de det, utom de två som bara
 * kontrollerar, och borttagningen av bolaget: den har ett eget bolag längre ner.
 */
const KROPPAR: Readonly<Record<Ruttnamn, object>> = {
  nytt: { namn: 'Nytt bolag', adress: 'nytt-bolag' },
  scener: { scen: SALONG },
  chefensTeam: { epost: 'chefens@bolag-a.test', roll: 'admin', igen: null },
  chefensMedlem: { konto: KONTON.aLasare, revision: 1, lage: 'suspended' },
  team: { epost: 'ny@bolag-a.test', igen: null },
  medlem: { konto: KONTON.aLasare, revision: 2, lage: 'active' },
  spel: nyttSpel(),
  andra: { revision: 1, namn: 'Spel A1 igen', sprak: 'sv', grans: 'prive', scen: SCENER.scen1, version: 2, bakgrund: null, bord: null },
  lage: { revision: 2, lage: 'paused' },
  spelare: { spelare: SPELARE.a2, lage: 'blocked', skal: 'Provet' },
  personal: { epost: 'ny@scout.test' },
  personBort: { konto: KOLLEGAN },
  // Efter andra och lage, på samma spel.
  spelLage: { spel: SPEL.oppet, revision: 3, lage: 'paused' },
  spelProva: { spel: SPEL.pausat },
  spelBort: { spel: SPEL.pausat, namn: 'Spel A2', kvitto: await kvittot('bolag-a', SPEL.pausat) },
  bolagLage: { revision: 1, lage: 'suspended' },
  bolagProva: {},
  bolagBort: { namn: 'Bolag A', kvitto: await kvittot('bolag-a') },
  // Efter bolagLage, så att den går i ett stängt bolag.
  bolagNamn: { namn: 'Bolag Nytt', revision: 2 },
};

test('varje rutt säger nej till alla utom rätt konto, och efter varje nej är allt som förut', async () => {
  const fall: [Person | null, readonly Ruttnamn[], string, [number, string]][] = [
    [null, [...CHEFENS, ...BOLAGETS], 'bolag-a', [401, 'ej_inloggad']],
    ['a1', [...CHEFENS, ...BOLAGETS], 'bolag-a', [401, 'ej_inloggad']],
    ['aAdmin', CHEFENS, 'bolag-a', [401, 'ej_inloggad']],
    ['scout', BOLAGETS, 'bolag-a', [401, 'ej_inloggad']],
    ['utvecklare', CHEFENS, 'bolag-a', [403, 'nekad']],
    ['chef', ['personal'], 'bolag-a', [403, 'nekad']],
    ['aLasare', BOLAGETS, 'bolag-a', [403, 'nekad']],
    ['avstangtMedlemskap', BOLAGETS, 'bolag-a', [404, 'saknas']],
    ['bAdmin', BOLAGETS, 'bolag-a', [404, 'saknas']],
    ['aAdmin', BOLAGETS, 'finns-inte', [404, 'saknas']],
    ['aAdmin', BOLAGETS, 'bolag-c', [404, 'saknas']],
    ['scout', HOS_BOLAGET, 'finns-inte', [404, 'saknas']],
    ['scout', HOS_BOLAGET.filter((rutt) => !I_AVSTANGT.includes(rutt)), 'bolag-c', [403, 'nekad']],
    // Ett annat bolags spel är okänt, och bolag C har spelare kvar.
    ['scout', ['spelProva', 'spelBort'], 'bolag-c', [404, 'saknas']],
    ['scout', ['bolagBort'], 'bolag-c', [409, 'har_spelare']],
  ];
  const fore = await sparat();
  for (const [vem, rutter, slug, nej] of fall) {
    for (const rutt of rutter) {
      assert.deepEqual(svarade(await tryck(vem, rutt, slug, KROPPAR[rutt])), nej, `${vem} ${rutt} ${slug}`);
      assert.deepEqual(await sparat(), fore, `${vem} ${rutt} ${slug} ändrade något`);
    }
  }
  // En knapp på en främmande sida, med chefens kaka.
  for (const rutt of CHEFENS) {
    assert.deepEqual(svarade(await kor(RUTTER[rutt], await kakaFor('scout'), 'bolag-a', KROPPAR[rutt], SPEL_A1, 'https://ond.exempel.invalid')), [403, 'nekad'], rutt);
  }
  assert.deepEqual(await sparat(), fore);
  // Samma kroppar från rätt konto. Annars hade nejen ovan kunnat bero på kroppen.
  const kontrollen: readonly Ruttnamn[] = KONTROLLEN;
  const ratt = (rutt: Ruttnamn): Person => (BOLAGETS.some((en) => en === rutt) ? 'aAdmin' : kontrollen.includes(rutt) ? 'chef' : 'scout');
  // Chefens paus efter bolagets ändringar: bolaget kan inte ändra läget efter den. Stängningen sist: i ett stängt bolag går nästan inget av det andra.
  const SIST: readonly Ruttnamn[] = ['spelLage', 'bolagLage', 'bolagNamn'];
  const ordning = [...CHEFENS, ...BOLAGETS].filter((rutt) => !SIST.includes(rutt) && rutt !== 'bolagBort');
  for (const rutt of [...ordning, ...SIST]) {
    const innan = await sparat();
    const utfall = await tryck(ratt(rutt), rutt, 'bolag-a', KROPPAR[rutt]);
    assert.equal(utfall.status, 200, `${rutt}: ${JSON.stringify(utfall.kropp)}`);
    // De två som bara kontrollerar skriver aldrig något.
    if (rutt.endsWith('Prova')) assert.deepEqual(await sparat(), innan, rutt);
    else assert.notDeepEqual(await sparat(), innan, rutt);
  }
  // Bolaget står stängt nu, med ett nytt namn. Resten av proven behöver det öppet, med sitt gamla namn, och spelet likaså.
  assert.deepEqual(svarade(await tryck('chef', 'bolagNamn', 'bolag-a', { namn: 'Bolag A', revision: 3 })), [200, { ok: true }]);
  assert.deepEqual(svarade(await tryck('chef', 'bolagLage', 'bolag-a', { revision: 4, lage: 'active' })), [200, { ok: true }]);
  assert.deepEqual(svarade(await tryck('chef', 'spelLage', 'bolag-a', { spel: SPEL.oppet, revision: 4, lage: 'live' })), [200, { ok: true }]);
  assert.deepEqual(svarade(await tryck('aAdmin', 'andra', 'bolag-a', { ...KROPPAR.andra, revision: 5, namn: 'Spel A1' })), [200, { adress: SPEL_A1 }]);
  // Scenen som togs bort. Den var den senaste och blir det igen.
  await ge('bolag-a', SALONG);
});

test('ett annat bolag, ett okänt och ett avstängt ger samma svar, också med en trasig kropp', async () => {
  const fore = await sparat();
  for (const rutt of BOLAGETS) {
    const kroppar = [KROPPAR[rutt], {}, { ...KROPPAR[rutt], roll: 'admin' }, { epost: 1, igen: 1 }];
    for (const kropp of kroppar) {
      for (const slug of ['finns-inte', 'bolag-b', 'bolag-c', 'scout', 'Bolag-B', '']) {
        assert.deepEqual(await tryck('aAdmin', rutt, slug, kropp), { status: 404, kropp: { kod: 'saknas' }, vanta: null }, `${rutt} ${slug} ${JSON.stringify(kropp)}`);
      }
    }
    // I det egna bolaget säger samma kropp vad som är fel.
    for (const kropp of kroppar.slice(1)) assert.deepEqual(svarade(await tryck('aAdmin', rutt, 'bolag-a', kropp)), [422, 'ogiltigt'], rutt);
    // Det som inte ens är en kropp stoppas före bolaget, lika för alla.
    for (const slug of ['bolag-a', 'bolag-b', 'finns-inte']) assert.deepEqual(svarade(await tryck('aAdmin', rutt, slug, '{')), [400, 'felformad'], slug);
  }
  assert.deepEqual(await sparat(), fore);
});

test('två samtidiga tryck på Skapa bolag ger ett bolag med Scouts valuta, och en adress som inte duger ger inget', async () => {
  // En annan valuta än fixturens, så att en fast valuta i koden syns.
  await admin.query("UPDATE identity.operators SET default_currency = 'NOK' WHERE is_house");
  const nytt = { namn: ' Norra Kasinot ', adress: 'norra-kasinot' };
  const utfall = await Promise.all([1, 2].map(() => tryck('scout', 'nytt', '', nytt)));
  assert.deepEqual(sorterade(utfall), [[200, { adress: 'norra-kasinot' }], [409, 'adress_upptagen']]);
  const bolagen = await rader<{ id: string }>('SELECT id, name, status, is_house, default_currency FROM identity.operators WHERE slug = $1', ['norra-kasinot']);
  const id = bolagen[0]?.id ?? assert.fail('bolaget saknas');
  assert.deepEqual(bolagen, [{ id, name: 'Norra Kasinot', status: 'active', is_house: false, default_currency: 'NOK' }]);
  assert.equal(await journalen(id, 'operator.created'), 1);

  const fore = await sparat();
  // Upptagen också för ett bolag som är avstängt eller borttaget.
  await admin.query("UPDATE identity.operators SET status = 'removed' WHERE id = $1", [id]);
  const efter = await sparat();
  assert.notDeepEqual(efter, fore);
  for (const adress of ['norra-kasinot', 'bolag-c', 'scout']) assert.deepEqual(svarade(await tryck('scout', 'nytt', '', { ...nytt, adress })), [409, 'adress_upptagen'], adress);
  for (const fel of [
    { adress: 'nytt' }, { adress: 'chef' }, { adress: 'lobby' }, { adress: 'Norra' }, { adress: '' }, { adress: 'a'.repeat(64) },
    { namn: ' ' }, { namn: 'a'.repeat(121) }, { namn: 'Rad\nbrott' }, { valuta: 'EUR' },
  ]) assert.deepEqual(svarade(await tryck('scout', 'nytt', '', { namn: 'Södra', adress: 'sodra', ...fel })), [422, 'ogiltigt'], JSON.stringify(fel));
  assert.deepEqual(await sparat(), efter);
});

test('två Ta bort på samma scen ger en ändring och en journalrad, spelet med scenen är orört, och ingen kropp ger bolaget en scen', async () => {
  const taBort = (scen: string) => tryck('scout', 'scener', 'bolag-b', { scen });
  const hos = async () => (await rader<{ id: string }>(
    'SELECT scene_id AS id FROM publish.operator_scenes WHERE operator_id = $1 AND revoked_at IS NULL ORDER BY scene_id', [BOLAG.b])).map(({ id }) => id);
  const spelen = async () => [
    await rader('SELECT * FROM publish.games WHERE operator_id = $1 ORDER BY id', [BOLAG.b]),
    await rader('SELECT * FROM publish.game_versions WHERE operator_id = $1 ORDER BY game_id, version', [BOLAG.b]),
  ];
  const ja: [number, unknown] = [200, { ok: true }];
  await ge('bolag-b', SCENER.scen1);
  assert.deepEqual(await hos(), [SCENER.scen1, SCENER.scen2]);

  // Den gamla kroppen, också från en sida som stod öppen vid bytet. START har bolaget aldrig haft.
  const fore = await sparat();
  for (const vem of ['scout', 'chef'] as const) {
    for (const scen of [START, SCENER.scen1]) {
      for (const far of [true, false]) assert.deepEqual(svarade(await tryck(vem, 'scener', 'bolag-b', { scen, far })), [422, 'ogiltigt'], `${vem} ${far}`);
    }
  }
  for (const scen of [OKAND, START]) assert.deepEqual(svarade(await taBort(scen)), [404, 'saknas']);
  assert.deepEqual(svarade(await taBort('scen-1')), [422, 'ogiltigt']);
  assert.deepEqual(await sparat(), fore);

  // Bolagets öppna spel använder scen2.
  const spelenFore = await spelen();
  assert.equal((await rader('SELECT 1 FROM publish.game_versions WHERE game_id = $1 AND scene_id = $2', [SPEL.bOppet, SCENER.scen2])).length, 1);
  assert.deepEqual((await Promise.all([1, 2].map(() => taBort(SCENER.scen2)))).map(svarade), [ja, ja]);
  assert.deepEqual([await hos(), await journalen(BOLAG.b, 'scene.revoked')], [[SCENER.scen1], 1]);
  assert.deepEqual(await spelen(), spelenFore);

  // En scen som har spärrats efteråt går ändå att ta bort.
  await admin.query("UPDATE studio.motion_versions SET rights = 'blocked'");
  assert.deepEqual(svarade(await taBort(SCENER.scen1)), ja);
  await admin.query("UPDATE studio.motion_versions SET rights = 'cleared'");
  assert.deepEqual(await hos(), []);
});

test('samma inbjudan två gånger ger en medlem och en länk, igen byter länken, och den sjätte på en timme stoppas', async () => {
  const bjud = (epost: string, igen: number | null = null) => tryck('bAdmin', 'team', 'bolag-b', { epost, igen });
  // Utan mejl säger svaret det, och ingenting mer.
  const ja: [number, unknown] = [200, { skickat: false }];
  const nej: [number, unknown] = [409, 'inbjuden'];
  assert.deepEqual(sorterade(await Promise.all([bjud('ny@bolag-b.test'), bjud(' NY@bolag-b.test')])), [ja, nej]);
  const forsta = await medlemmen(BOLAG.b, 'ny@bolag-b.test');
  assert.deepEqual([forsta?.roll, forsta?.lage, forsta?.revision], ['member', 'invited', 1]);
  assert.ok(forsta?.lank);
  assert.deepEqual([await journalen(BOLAG.b, 'member.invited'), await journalen(BOLAG.b, 'account.link_sent')], [1, 0]);

  const fore = await sparat();
  assert.deepEqual(svarade(await bjud('ny@bolag-b.test')), nej);
  // Den första länken gäller fortfarande.
  assert.deepEqual(await sparat(), fore);

  assert.deepEqual(svarade(await bjud('ny@bolag-b.test', await seddNu(BOLAG.b))), ja);
  const andra = await medlemmen(BOLAG.b, 'ny@bolag-b.test');
  assert.ok(andra?.lank && andra.lank !== forsta.lank, 'länken är inte bytt');
  assert.deepEqual({ ...andra, lank: null }, { ...forsta, lank: null });

  for (const nr of [3, 4, 5]) assert.deepEqual(svarade(await bjud(`nr${nr}@bolag-b.test`)), ja, String(nr));
  const fullt = await sparat();
  const sjatte = await bjud('nr6@bolag-b.test');
  assert.deepEqual(svarade(sjatte), [429, 'for_manga']);
  assert.ok(Number(sjatte.vanta) > 0 && Number(sjatte.vanta) <= 3600);
  assert.deepEqual(await sparat(), fullt);
});

test('taket räknar personen över alla bolag, i båda ytorna', async () => {
  // Fem är räknade i bolag B ovan. I bolag A har hon inte bjudit in någon, så där är det ruttens tak som stoppar.
  await admin.query(`INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')`, [BOLAG.a, KONTON.bAdmin]);
  const fore = await sparat();
  assert.deepEqual(svarade(await tryck('bAdmin', 'team', 'bolag-a', { epost: 'nr6@bolag-a.test', igen: null })), [429, 'for_manga']);
  assert.deepEqual(await sparat(), fore);
  await admin.query('DELETE FROM identity.operator_memberships WHERE operator_id = $1 AND account_id = $2', [BOLAG.a, KONTON.bAdmin]);

  await admin.query('DELETE FROM identity.login_attempts');
  const chefens = (slug: string, nr: number) => tryck('scout', 'chefensTeam', slug, { epost: `chefens${nr}@prov.test`, roll: 'member', igen: null });
  for (const [nr, slug] of ['bolag-a', 'bolag-b', 'scout', 'bolag-a', 'bolag-b'].entries()) assert.equal((await chefens(slug, nr)).status, 200, `${nr} ${slug}`);
  assert.deepEqual(svarade(await chefens('scout', 6)), [429, 'for_manga']);
  await admin.query('DELETE FROM identity.login_attempts');
});

test('bolagets administratör rör aldrig en annan administratör eller sig själv, och delar aldrig ut rollen', async () => {
  // Inbjuden av chefen i det första provet.
  const annan = await medlemmen(BOLAG.a, 'chefens@bolag-a.test');
  assert.deepEqual([annan?.roll, annan?.lage], ['admin', 'invited']);
  const jag = await medlemmen(BOLAG.a, INLOGGNING.aAdmin);
  const fore = await sparat();
  for (const mal of [annan, jag]) {
    assert.deepEqual(svarade(await tryck('aAdmin', 'medlem', 'bolag-a', { konto: mal!.konto, revision: mal!.revision, lage: 'suspended' })), [403, 'nekad']);
  }
  for (const roll of ['admin', 'member']) {
    assert.deepEqual(svarade(await tryck('aAdmin', 'team', 'bolag-a', { epost: 'en-till@bolag-a.test', igen: null, roll })), [422, 'ogiltigt'], roll);
  }
  // En ny länk till administratören hade varit en väg in i hennes konto.
  assert.deepEqual(svarade(await tryck('aAdmin', 'team', 'bolag-a', { epost: 'chefens@bolag-a.test', igen: await seddNu(BOLAG.a) })), [409, 'finns']);
  // En medlem i ett annat bolag är okänd här, också för chefen.
  const frammande = { konto: KONTON.bLasare, revision: 1, lage: 'suspended' };
  assert.deepEqual(svarade(await tryck('aAdmin', 'medlem', 'bolag-a', frammande)), [404, 'saknas']);
  assert.deepEqual(svarade(await tryck('scout', 'chefensMedlem', 'bolag-a', frammande)), [404, 'saknas']);
  assert.deepEqual(await sparat(), fore);
  assert.equal((await medlemmen(BOLAG.a, 'ny@bolag-a.test'))?.roll, 'member');
});

test('två tryck med samma revision ger en ändring, och en gammal revision ändrar inget, i båda ytorna', async () => {
  for (const [vem, rutt, handling, lage] of [
    ['aAdmin', 'medlem', 'member.suspended', 'suspended'], ['scout', 'chefensMedlem', 'member.reactivated', 'active'],
  ] as const) {
    const { konto, revision } = (await medlemmen(BOLAG.a, INLOGGNING.aLasare))!;
    const innan = await journalen(BOLAG.a, handling);
    const utfall = await Promise.all([1, 2].map(() => tryck(vem, rutt, 'bolag-a', { konto, revision, lage })));
    assert.deepEqual(sorterade(utfall), [[200, { ok: true }], [409, 'inaktuell']], rutt);
    const efter = await medlemmen(BOLAG.a, INLOGGNING.aLasare);
    assert.deepEqual([efter?.lage, efter?.revision, await journalen(BOLAG.a, handling)], [lage, revision + 1, innan + 1], rutt);
    const fore = await sparat();
    const motsatt = lage === 'active' ? 'suspended' : 'active';
    assert.deepEqual(svarade(await tryck(vem, rutt, 'bolag-a', { konto, revision, lage: motsatt })), [409, 'inaktuell'], rutt);
    assert.deepEqual(await sparat(), fore, rutt);
  }
});

// Med ett mejl i minnet. Webbens eget är null, så rutten byggs här med samma delar som den riktiga.
const brevlada = (skickat: boolean): { breven: Brev[]; mejl: Mejl } => {
  const breven: Brev[] = [];
  return { breven, mejl: { skicka: async (brev) => { breven.push(brev); return { skickat }; } } };
};
const bolagetsRutt = (mejl: Mejl): Rutt => skyddad(app, { slag: 'skriv', yta: 'operator', tak: 'inbjudan', indata: (ra) => ra as Inbjudan },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolag('team.bjud_in', ({ bolag }) => bjudInEnGang({ tx, aktor, bolag, begaran }, indata, mejl))(tx, aktor, { delar }));
const chefensRutt = (mejl: Mejl): Rutt => skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'team.administrator', tak: 'inbjudan', indata: (ra) => ra as Inbjudan },
  async ({ tx, aktor, delar, indata, begaran }) =>
    medBolagHosChefen('team.administrator', ({ bolag }) => bjudInEnGang({ tx, aktor, bolag, begaran }, indata, mejl))(tx, aktor, { delar }));

function lyssna(t: TestContext): () => string {
  const metoder = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  return () => JSON.stringify(metoder.flatMap(({ mock }) => mock.calls.map(({ arguments: rad }) => rad)));
}

test('länken står bara i brevet, den inbjudna blir läsare med den, och ett mejl som faller tar inte tillbaka inbjudan', async (t) => {
  const loggen = lyssna(t);
  const epost = 'lasare@bolag-a.test';
  const inbjudan = { epost, roll: 'member', igen: null };
  const { breven, mejl } = brevlada(true);
  const bjudIn = await kor(bolagetsRutt(mejl), await kakaFor('aAdmin'), 'bolag-a', inbjudan);
  assert.deepEqual(bjudIn, { status: 200, kropp: { skickat: true }, vanta: null });
  // Utan värdet i felet: en länk är en hemlighet.
  assert.deepEqual(breven.map((brev) => ({ ...brev, lank: '' })), [{ till: epost, slag: 'invite', lank: '', mottagare: 'operator', bolag: 'Bolag A', roll: 'member' }]);
  const { lank } = breven[0]!;
  assert.ok(lank.length > 20 && !loggen().includes(lank), 'länken står i loggen');

  const losenord = 'den inbjudnas provord 1';
  const valj = oppen(app, { slag: 'skriv', indata: () => true }, ({ begaran }) => valjLosenord(app, { nyckel: lank, losenord, begaran }));
  assert.equal((await kor(valj, '', '', {})).status, 200);
  const cookie = kakan(await loggaInMed(app, { namn: epost, losenord }, 'operator'));
  let teamet: readonly Medlem[] = [];
  const las = skyddad(app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
    teamet = await medBolag('team.lasa', ({ bolag }) => lasTeam(tx, aktor, bolag.id))(tx, aktor, { delar });
    return svar(200, { ok: true });
  });
  assert.equal((await las(new Request(`${URSPRUNG}/api/prov`, { headers: { cookie } }), { params: Promise.resolve({ bolag: 'bolag-a' }) })).status, 200);
  const { konto } = (await medlemmen(BOLAG.a, epost))!;
  assert.deepEqual(teamet.filter(({ kontoId }) => kontoId === konto).map(({ roll, lage }) => [roll, lage]), [['member', 'active']]);
  assert.ok(teamet.length > 1 && teamet.every(({ far }) => far.length === 0));
  assert.deepEqual(svarade(await kor(RUTTER.team, cookie, 'bolag-a', { epost: 'en-till@bolag-a.test', igen: null })), [403, 'nekad']);

  // Ett konto som redan är klart behöver inget brev, och svaret är detsamma som med ett.
  assert.deepEqual(await kor(chefensRutt(mejl), await kakaFor('scout'), 'bolag-b', { ...inbjudan, roll: 'admin' }), bjudIn);
  assert.equal(breven.length, 1);
  assert.deepEqual([(await medlemmen(BOLAG.b, epost))?.lage, (await medlemmen(BOLAG.b, epost))?.roll], ['active', 'admin']);

  const trasig = brevlada(false);
  const utan = await kor(bolagetsRutt(trasig.mejl), await kakaFor('aAdmin'), 'bolag-a', { ...inbjudan, epost: 'utan-brev@bolag-a.test' });
  assert.deepEqual([svarade(utan), trasig.breven.length], [[200, { skickat: false }], 1]);
  const kvar = await medlemmen(BOLAG.a, 'utan-brev@bolag-a.test');
  assert.ok(kvar?.lage === 'invited' && kvar.lank !== null);
  assert.equal(loggen(), '[]');
});

test('två samtidiga Skicka igen ger en ny länk och ett brev, också från två personer, och det gäller i båda ytorna', async () => {
  await admin.query('DELETE FROM identity.login_attempts');
  // Taket i grund/bolag räknar journalen, som bara går att lägga till i. Därför ett nytt bolag.
  const slug = 'igen-ab';
  assert.equal((await tryck('scout', 'nytt', '', { namn: 'Igen AB', adress: slug })).status, 200);
  const [bolaget] = await rader<{ id: string }>('SELECT id FROM identity.operators WHERE slug = $1', [slug]);
  const id = bolaget!.id;
  await admin.query(`INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active')`, [id, KONTON.aAdmin]);
  const { breven, mejl } = brevlada(true);
  const [chef, bolagets] = [chefensRutt(mejl), bolagetsRutt(mejl)];
  const inbjudan = { epost: 'tva@igen.test', roll: 'member', igen: null };
  assert.equal((await kor(bolagets, await kakaFor('aAdmin'), slug, inbjudan)).status, 200);

  for (const [forsta, andra] of [
    [[bolagets, 'aAdmin'], [bolagets, 'aAdmin']], [[chef, 'scout'], [bolagets, 'aAdmin']],
  ] as const) {
    const [antal, lankar] = [breven.length, await journalen(id, 'account.link_sent')];
    const omigen = { ...inbjudan, igen: await seddNu(id) };
    const utfall = await Promise.all([forsta, andra].map(async ([rutt, vem]) => kor(rutt, await kakaFor(vem), slug, omigen)));
    assert.deepEqual(sorterade(utfall), [[200, { skickat: true }], [409, 'inaktuell']]);
    assert.deepEqual([breven.length, await journalen(id, 'account.link_sent')], [antal + 1, lankar + 1]);
    // Den som gick iväg är den som gäller, också efter ett omförsök med samma gamla läsning.
    const lanken = (await medlemmen(id, 'tva@igen.test'))?.lank;
    assert.deepEqual(svarade(await kor(bolagets, await kakaFor('aAdmin'), slug, omigen)), [409, 'inaktuell']);
    assert.equal((await medlemmen(id, 'tva@igen.test'))?.lank, lanken);
  }
  assert.equal(new Set(breven.map(({ lank }) => lank)).size, 3);
});

test('Skicka igen gäller inbjudan med den roll den har, och en avstängd får aldrig en ny länk', async () => {
  await admin.query('DELETE FROM identity.login_attempts');
  const slug = 'roll-ab';
  assert.equal((await tryck('scout', 'nytt', '', { namn: 'Roll AB', adress: slug })).status, 200);
  const [bolaget] = await rader<{ id: string }>('SELECT id FROM identity.operators WHERE slug = $1', [slug]);
  const id = bolaget!.id;
  const { breven, mejl } = brevlada(true);
  const epost = 'chef@roll.test';
  const bjud = async (roll: 'admin' | 'member', igen: number | null) => svarade(await kor(chefensRutt(mejl), await kakaFor('scout'), slug, { epost, roll, igen }));
  assert.deepEqual(await bjud('admin', null), [200, { skickat: true }]);
  const forsta = await medlemmen(id, epost);

  // Rollvalet har bytt till läsare av sig självt. En ny inbjudan är ett nej, och byter varken roll eller länk.
  for (const roll of ['member', 'admin'] as const) assert.deepEqual(await bjud(roll, null), [409, 'inbjuden'], roll);
  assert.deepEqual(await medlemmen(id, epost), forsta);
  assert.deepEqual(await bjud('member', await seddNu(id)), [200, { skickat: true }]);
  assert.deepEqual(breven.map(({ roll }) => roll), ['admin', 'admin']);
  const efter = await medlemmen(id, epost);
  assert.deepEqual([efter?.roll, efter?.lage], ['admin', 'invited']);
  assert.notEqual(efter?.lank, forsta?.lank);

  await admin.query('DELETE FROM identity.login_attempts');
  assert.equal((await tryck('scout', 'chefensMedlem', slug, { konto: efter!.konto, revision: efter!.revision, lage: 'suspended' })).status, 200);
  const fore = await sparat();
  for (const igen of [null, await seddNu(id)]) assert.deepEqual(await bjud('admin', igen), [409, 'finns'], String(igen));
  assert.deepEqual(await sparat(), fore);
  assert.equal(breven.length, 2);
});

test('sidan får den maskerade adressen till den som är inbjuden, men bara för den som får läsa journalen', async () => {
  const sett: Awaited<ReturnType<typeof lasTeamet>>[] = [];
  const las = (far: boolean): Rutt => skyddad(app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
    sett.push(await medBolag('team.lasa', ({ bolag }) => lasTeamet(tx, aktor, bolag.id, far))(tx, aktor, { delar }));
    return svar(200, { ok: true });
  });
  const hamta = async (vem: Person, far: boolean): Promise<number> =>
    (await las(far)(new Request(`${URSPRUNG}/api/prov`, { headers: { cookie: await kakaFor(vem) } }), { params: Promise.resolve({ bolag: 'bolag-a' }) })).status;
  assert.equal(await hamta('aAdmin', true), 200);
  const { konto } = (await medlemmen(BOLAG.a, 'chefens@bolag-a.test'))!;
  assert.equal(sett[0]?.team.find(({ kontoId }) => kontoId === konto)?.epost, 'c***@bolag-a.test');
  assert.equal(sett[0]?.sedd, await seddNu(BOLAG.a));
  assert.ok(!JSON.stringify(sett[0]).includes('chefens@'), 'hela adressen står i svaret');

  assert.equal(await hamta('aLasare', false), 200);
  assert.deepEqual([sett[1]?.team.filter(({ epost, tillagd }) => epost !== null || tillagd !== null), sett[1]?.sedd], [[], 0]);
  // Skulle sidan fråga ändå säger journalen nej.
  assert.equal(await hamta('aLasare', true), 403);
});

test('två inbjudna med samma mask går att skilja åt efter hundra händelser till, och rätt person stängs av', async () => {
  await admin.query('DELETE FROM identity.login_attempts');
  const slug = 'lika-ab';
  assert.equal((await tryck('scout', 'nytt', '', { namn: 'Lika AB', adress: slug })).status, 200);
  const [bolaget] = await rader<{ id: string }>('SELECT id FROM identity.operators WHERE slug = $1', [slug]);
  const id = bolaget!.id;
  for (const epost of ['alma@lika.test', 'arne@lika.test']) {
    assert.equal((await tryck('scout', 'chefensTeam', slug, { epost, roll: 'member', igen: null })).status, 200);
  }
  await admin.query(
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, 'admin', 'active'), ($1, $3, 'member', 'active')`,
    [id, KONTON.aAdmin, KONTON.aLasare]);
  await admin.query(
    `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id) SELECT $1::uuid, $2, 'operator.updated', 'operator', $1::uuid::text FROM generate_series(1, 101)`,
    [id, KONTON.scout]);

  // Sidans egen läsning, och svaret som webbläsaren hade fått.
  let raderna: readonly Teamraden[] = [];
  const bolagets = skyddad(app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
    raderna = (await medBolag('team.lasa', lasTeamsidan)(tx, aktor, { delar })).rader;
    return svar(200, { ok: true });
  });
  const chefens = skyddad(app, { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'team.lasa' }, async ({ tx, aktor, delar }) => {
    raderna = teamrader((await medBolagHosChefen('team.lasa', ({ bolag }) => lasTeamet(tx, aktor, bolag.id, true))(tx, aktor, { delar })).team, aktor.kontoId);
    return svar(200, { ok: true });
  });
  const oppna = async (vem: Person, rutt: Rutt = bolagets): Promise<number> => {
    raderna = [];
    return (await rutt(new Request(`${URSPRUNG}/api/prov`, { headers: { cookie: await kakaFor(vem) } }), { params: Promise.resolve({ bolag: slug }) })).status;
  };
  const [alma, arne] = [(await medlemmen(id, 'alma@lika.test'))!, (await medlemmen(id, 'arne@lika.test'))!];
  const namnet = (konto: string): string => raderna.find((rad) => rad.konto === konto)!.namn;
  for (const [vem, rutt] of [['scout', chefens], ['aAdmin', bolagets]] as const) {
    assert.equal(await oppna(vem, rutt), 200);
    for (const { konto } of [alma, arne]) assert.match(namnet(konto), new RegExp(`^a\\*{3}@lika\\.test \\(tillagd .+, nr \\w*${konto.slice(-4)}\\)$`), vem);
    assert.notEqual(namnet(alma.konto), namnet(arne.konto), vem);
    assert.doesNotMatch(JSON.stringify(raderna), /alma|arne/, vem);
  }
  const vald = raderna.find((rad) => rad.konto === arne.konto)!;
  assert.deepEqual(svarade(await tryck('aAdmin', 'medlem', slug, { konto: vald.konto, revision: vald.revision, lage: 'suspended' })), [200, { ok: true }]);
  assert.deepEqual([(await medlemmen(id, 'alma@lika.test'))?.lage, (await medlemmen(id, 'arne@lika.test'))?.lage], ['invited', 'suspended']);

  assert.equal(await oppna('aLasare'), 200);
  assert.deepEqual([namnet(alma.konto), namnet(arne.konto)], ['Utan namn', 'Utan namn']);
  assert.doesNotMatch(JSON.stringify(raderna), /@|tillagd/);
  // Ett annat bolags administratör, en spelare och utvecklarens vy får inget alls.
  for (const [vem, rutt, nej] of [['bAdmin', bolagets, 404], ['a1', bolagets, 401], ['aAdmin', chefens, 401], ['utvecklare', chefens, 403]] as const) {
    assert.deepEqual([await oppna(vem, rutt), raderna], [nej, []], vem);
  }
});

test('hälsan säger om lobbyn går att läsa, också när bolagen är flera och bara spelborden faller', async (t) => {
  const { GET } = await webbens<{ GET: Rutt }>('app/api/halsa/route.ts');
  const halsan = async (): Promise<unknown[]> => {
    const svaret = await GET(new Request(`${URSPRUNG}/api/halsa`), { params: Promise.resolve({}) });
    const { klar, lobby } = (await svaret.json()) as Record<string, unknown>;
    return [svaret.status, klar, lobby];
  };
  assert.ok((await lasBolagslista(webbpool!)).length > 1);
  assert.deepEqual(await halsan(), [200, true, 'klar']);
  // Listan över bolag läser inte stillbilderna, men varje bolags spelbord gör det.
  t.mock.method(console, 'error', () => {});
  await admin.query('REVOKE SELECT ON studio.scene_files FROM webb');
  try {
    assert.ok((await lasBolagslista(webbpool!)).length > 1);
    assert.deepEqual(await halsan(), [503, true, 'fel']);
  } finally {
    await admin.query('GRANT SELECT ON studio.scene_files TO webb');
  }
  assert.deepEqual(await halsan(), [200, true, 'klar']);
});

// Nytt spel ------------------------------------------------------------------------------------------------------

const publicera = async (kropp: object, vem: Person = 'aAdmin', slug = 'bolag-a') => svarade(await tryck(vem, 'spel', slug, kropp));
type Delar = { bakgrund: string; bord: string };
/** Scenens egen bakgrund och eget bord. */
const delarna = async (scen: string): Promise<Delar> => (await rader<Delar>(
  'SELECT background_id AS bakgrund, table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 AND version = $2', [scen, egnaVersionen(scen)]))[0]!;

test('två samtidiga tryck på Publicera ger ett spel och samma svar, och nyckeln går inte att använda till något annat', async () => {
  const nytt = nyttSpel({ namn: ' Dubbla trycket ' });
  const ja: [number, unknown] = [200, { adress: 'dubbla-trycket' }];
  assert.deepEqual(await Promise.all([1, 2].map(() => publicera(nytt))), [ja, ja]);
  assert.deepEqual(await rader(
    `SELECT g.status, g.current_version AS nu, (SELECT count(*)::int FROM publish.game_versions v WHERE v.game_id = g.id) AS versioner
     FROM publish.games g WHERE g.name = 'Dubbla trycket'`, []), [{ status: 'live', nu: 1, versioner: 1 }]);

  const fore = await sparat();
  // Ett nytt försök när svaret försvann på vägen.
  assert.deepEqual(await publicera(nytt), ja);
  const andra = await delarna(STUDIO);
  for (const byt of [
    { namn: 'Ett annat' }, { sprak: 'en' }, { grans: 'high' }, { scen: STUDIO }, { version: egnaVersionen(START) + 1 }, { bakgrund: andra.bakgrund }, { bord: andra.bord },
  ]) assert.deepEqual(await publicera({ ...nytt, ...byt }), [409, 'nyckel_anvand'], JSON.stringify(byt));
  assert.deepEqual(await publicera(nytt, 'bAdmin', 'bolag-b'), [409, 'nyckel_anvand']);
  assert.deepEqual(await sparat(), fore);
});

test('tappas svaret på Nytt spel och sidan laddas om ger samma val ändå bara ett spel', async () => {
  /** Flikens sessionStorage, som är kvar när sidan laddas om. */
  const lager = new Map<string, string>();
  const lagring = () => ({
    getItem: (plats: string) => lager.get(plats) ?? null,
    setItem: (plats: string, text: string) => void lager.set(plats, text),
    removeItem: (plats: string) => void lager.delete(plats),
  });
  /** Sidan läses in, fylls i och skickar. Med tappat har rutten svarat, men sidan får aldrig veta det. */
  const publiceraPaNySida = async (namn: string, tappat: boolean): Promise<readonly string[]> => {
    let sidan: Nyttsidan | null = null;
    const las = skyddad(app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
      sidan = await medBolag('spel.skapa', lasNyttSpelsidan)(tx, aktor, { delar });
      return svar(200, { ok: true });
    });
    const laddad = await las(new Request(`${URSPRUNG}/api/prov`, { headers: { cookie: await kakaFor('aAdmin') } }), { params: Promise.resolve({ bolag: 'bolag-a' }) });
    assert.equal(laddad.status, 200);
    const { valen, forval } = (sidan as Nyttsidan | null) ?? assert.fail('sidan finns inte');
    const sidor: string[] = [];
    const { publicera: skicka } = skapaSpelforsok({
      visa() {},
      ga: (vag) => void sidor.push(vag),
      minne: skapaForsoksminne({ konto: KONTON.aAdmin, bolag: 'bolag-a' }, lagring),
      hamta: async (_, val) => {
        const { status, kropp } = await kor(RUTTER.spel, await kakaFor('aAdmin'), 'bolag-a', String(val?.body));
        assert.equal(status, 200, JSON.stringify(kropp));
        if (tappat) throw new Error('Svaret kom aldrig fram.');
        return Response.json(kropp, { status });
      },
    });
    await skicka({ bolag: 'bolag-a', val: { ...forvalt(valen, forval), namn }, valen });
    return sidor;
  };
  const antal = async (namn: string) => (await rader('SELECT 1 FROM publish.games WHERE name = $1', [namn])).length;

  assert.deepEqual(await publiceraPaNySida('Tappat svar', true), []);
  assert.equal(await antal('Tappat svar'), 1);
  const fore = await sparat();
  assert.deepEqual(await publiceraPaNySida('Tappat svar', false), ['/spelbolag/bolag-a?utlagt=tappat-svar']);
  assert.equal(await antal('Tappat svar'), 1);
  assert.deepEqual(await sparat(), fore);
  // Nu är utfallet känt, så samma val en gång till är ett nytt spel.
  assert.deepEqual(await publiceraPaNySida('Tappat svar', false), ['/spelbolag/bolag-a?utlagt=tappat-svar-2']);
});

test('det bolaget inte får välja ger samma svar oavsett varför, och efter varje nej är allt som förut', async () => {
  // Den ena scenen har bara bolag B, och den andra är återkallad.
  await ge('bolag-b', STUDIO);
  await admin.query('DELETE FROM publish.operator_scenes WHERE operator_id = $1 AND scene_id = $2', [BOLAG.a, STUDIO]);
  await taScenen('bolag-a', SALONG);
  const [frammande, aterkallad] = [await delarna(STUDIO), await delarna(SALONG)];
  const dockan = { scen: SCENER.scen1, version: 2 };
  await admin.query("UPDATE studio.assets SET store = 'public' WHERE store = 'blob' AND path LIKE 'prov/%'");
  const satt = (status: string) => admin.query(
    'UPDATE studio.dealers SET status = $2 WHERE id = (SELECT dealer_id FROM studio.scene_versions WHERE scene_id = $1 AND version = 2)', [SCENER.scen1, status]);

  const fore = await sparat();
  const nekas = async (byt: Spelbyte, vantat: [number, string] = [422, 'scen_ej_tilldelad']) => {
    assert.deepEqual(await tryck('aAdmin', 'spel', 'bolag-a', nyttSpel(byt)), { status: vantat[0], kropp: { kod: vantat[1] }, vanta: null }, JSON.stringify(byt));
    assert.deepEqual(await sparat(), fore, `${JSON.stringify(byt)} ändrade något`);
  };
  for (const scen of [OKAND, STUDIO, SALONG]) await nekas({ scen });
  for (const bakgrund of [OKAND, frammande.bakgrund, aterkallad.bakgrund]) await nekas({ bakgrund });
  for (const bord of [OKAND, frammande.bord, aterkallad.bord]) await nekas({ bord });
  await nekas({ version: 99 });
  // Fixturens docka har luckor, så ett annat svar visar att det är dealerns status som avgör.
  await nekas(dockan, [422, 'scen_ej_godkand']);
  for (const status of ['draft', 'retired']) {
    await satt(status);
    await nekas(dockan);
  }
  await satt('ready');
  // Sist faller versionen, när spelet och adressen redan är skrivna: nyckeln hör till en version hos bolag B.
  const [hosB] = await rader<{ nyckel: string }>('SELECT request_id AS nyckel FROM publish.game_versions WHERE operator_id = $1', [BOLAG.b]);
  assert.deepEqual(await rader('SELECT 1 FROM publish.games WHERE create_request_id = $1', [hosB!.nyckel]), []);
  await nekas({ nyckel: hosB!.nyckel }, [409, 'nyckel_anvand']);

  assert.equal((await publicera(nyttSpel({ namn: 'Efter alla nej' })))[0], 200);
  for (const scen of [STUDIO, SALONG]) await ge('bolag-a', scen);
});

test('spelet står i bolagets lobby och inte i ett annat bolags, med nivåns gränser, bolagets valuta och scenens egna delar', async () => {
  for (const scen of [START, STUDIO]) await ge('bolag-b', scen);
  const valt = await delarna(STUDIO);
  assert.deepEqual(await publicera(nyttSpel({ namn: 'Bara hos A', sprak: 'en', grans: 'high' })), [200, { adress: 'bara-hos-a' }]);
  assert.deepEqual(await publicera(nyttSpel({ namn: 'Bara hos B', grans: 'casual', ...valt }), 'bAdmin', 'bolag-b'), [200, { adress: 'bara-hos-b' }]);

  for (const [slug, namn, annans, valuta, sprak, niva, egna] of [
    ['bolag-a', 'Bara hos A', 'Bara hos B', 'SEK', 'en', 'high', { bakgrund: null, bord: null }],
    ['bolag-b', 'Bara hos B', 'Bara hos A', 'EUR', 'sv', 'casual', valt],
  ] as const) {
    const { spel } = await lasBolagslobby(webbpool!, slug);
    assert.ok(!spel.some((ett) => ett.namn === annans), slug);
    const granser = spelgranser(niva);
    const { id, minMinor, maxMinor, ...kortet } = spel.find((ett) => ett.namn === namn) ?? assert.fail(`${namn} syns inte i lobbyn`);
    assert.deepEqual([kortet.valuta, kortet.sprak, minMinor, maxMinor], [valuta, sprak, granser.minMinor, granser.maxMinor], slug);
    const nu: Awaited<ReturnType<typeof lasAktuellVersion>> = await lasAktuellVersion(webbpool!, id);
    assert.ok(nu?.oppet, slug);
    assert.deepEqual([nu.version.granser, nu.version.tider], [granser, speltider()], slug);
    assert.deepEqual([nu.version.sceneId, nu.version.backgroundId, nu.version.tableDesignId], [START, egna.bakgrund, egna.bord], slug);
  }
  assert.ok(!(await lasBolagslobby(webbpool!, 'scout')).spel.some(({ namn }) => namn.startsWith('Bara hos')));
});

test('en scen som har fått en nyare version och en scen med brister går inte att lägga ut', async () => {
  const forra = egnaVersionen(START);
  await admin.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, jsonb_build_object('version', s.version + 1, 'table_design_id', $2::text))).*
     FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = $3`, [START, (await delarna(STUDIO)).bord, forra]);
  const fore = await sparat();
  for (const byt of [{ version: forra }, { scen: SCENER.scen1, version: 2 }]) {
    assert.deepEqual(await publicera(nyttSpel(byt)), [422, 'scen_ej_godkand'], JSON.stringify(byt));
  }
  assert.deepEqual(await sparat(), fore);
  assert.equal((await publicera(nyttSpel({ version: forra + 1 })))[0], 200);
});

// Ändra, pausa och öppna -----------------------------------------------------------------------------------------

type Spelet = { id: string; namn: string; lage: string; av: string | null; revision: number; nu: number };
const speletHos = async (adress: string, bolagId: string = BOLAG.a): Promise<Spelet> => (await rader<Spelet>(
  `SELECT g.id, g.name AS namn, g.status AS lage, g.paused_by AS av, g.revision, g.current_version AS nu
   FROM publish.games g JOIN publish.game_addresses a ON a.game_id = g.id WHERE a.operator_id = $1 AND a.address = $2`, [bolagId, adress]))[0]
  ?? assert.fail(`${adress} saknas`);
/** Varje version som den står i databasen, den äldsta först. */
const versionerna = async (adress: string): Promise<{ rad: string; grans: string; scen: string }[]> => rader(
  'SELECT v::text AS rad, v.limit_preset AS grans, v.scene_id AS scen FROM publish.game_versions v WHERE v.game_id = $1 ORDER BY v.version', [(await speletHos(adress)).id]);
/** Lägger ut ett spel och ger dess adress och formuläret, som sidan läser det direkt efteråt. */
async function laggUtSpelet(namn: string, byt: object = {}): Promise<{ adress: string; andra(byt?: object): Promise<[number, unknown]> }> {
  const { nyckel: _, ...val } = { nyckel: '', ...nyttSpel({ namn, scen: STUDIO, ...byt }) };
  const [status, { adress }] = (await publicera({ nyckel: randomUUID(), ...val })) as [number, { adress: string }];
  assert.equal(status, 200, namn);
  return {
    adress,
    andra: async (nytt = {}) => svarade(await tryck('aAdmin', 'andra', 'bolag-a', { ...val, revision: (await speletHos(adress)).revision, ...nytt }, adress)),
  };
}
const NEKAS: [number, unknown] = [422, 'scen_ej_tilldelad'];

test('ett nytt namn ger ingen ny version, en ny gräns ger en och rör inte den gamla, och samma val igen ändrar inget', async () => {
  const { adress, andra } = await laggUtSpelet('Andra mig');
  const ja: [number, unknown] = [200, { adress }];
  const [forsta] = await versionerna(adress);
  let fore = await sparat();
  assert.deepEqual(await andra(), ja);
  assert.deepEqual(await sparat(), fore);

  const utlagt = await speletHos(adress);
  assert.deepEqual(await andra({ namn: ' Nytt namn ' }), ja);
  assert.deepEqual(await speletHos(adress), { ...utlagt, namn: 'Nytt namn', revision: utlagt.revision + 1 });
  assert.deepEqual(await versionerna(adress), [forsta]);

  const grans = { namn: 'Nytt namn', grans: 'high', revision: utlagt.revision + 1 };
  const utfall = await Promise.all([1, 2].map(() => andra(grans)));
  assert.deepEqual(utfall.sort(([a], [b]) => a - b), [ja, [409, 'inaktuell']]);
  const versioner = await versionerna(adress);
  assert.deepEqual([versioner[0], versioner.map((en) => en.grans)], [forsta, ['prive', 'high']]);
  assert.deepEqual(await speletHos(adress), { ...utlagt, namn: 'Nytt namn', revision: utlagt.revision + 2, nu: 2 });

  // Namnet skrivs före scenen, och faller med den. En gammal sida ändrar inget, inte ens tillbaka till det som var.
  fore = await sparat();
  assert.deepEqual(await andra({ ...grans, revision: utlagt.revision + 2, namn: 'Aldrig', scen: OKAND }), NEKAS);
  assert.deepEqual(await andra({ revision: utlagt.revision }), [409, 'inaktuell']);
  assert.deepEqual(await sparat(), fore);
});

test('ett nytt namn i formuläret behåller den sparade bakgrunden och bordet som är dealerns egna, och bara Dealerns egen släpper dem', async () => {
  const egna = await delarna(STUDIO);
  const { adress } = await laggUtSpelet('Sparade delar', egna);
  /** Sidan läses, det bolaget rör byts, och formuläret skickar. */
  const spara = async (byt: object): Promise<[number, unknown]> => {
    let sidan: Andringssidan | null = null;
    const las = skyddad(app, { slag: 'las', yta: 'operator' }, async ({ tx, aktor, delar }) => {
      sidan = await medBolag('spel.publicera', (p) => lasSpeletssida({ ...p, delar }))(tx, aktor, { delar });
      return svar(200, { ok: true });
    });
    const svaret = await las(new Request(`${URSPRUNG}/api/prov`, { headers: { cookie: await kakaFor('aAdmin') } }), { params: Promise.resolve({ bolag: 'bolag-a', spel: adress }) });
    assert.equal(svaret.status, 200);
    const { spel, valen, nu } = (sidan as Andringssidan | null) ?? assert.fail('sidan finns inte');
    return svarade(await tryck('aAdmin', 'andra', 'bolag-a', andringskropp({ ...nu, ...byt }, valen, spel.revision), adress));
  };
  const nu = async () => {
    const { id, namn } = await speletHos(adress);
    const { version } = (await lasAktuellVersion(webbpool!, id)) ?? assert.fail(adress);
    return { namn, version: version.version, bakgrund: version.backgroundId, bord: version.tableDesignId, antal: (await versionerna(adress)).length };
  };
  const ja: [number, unknown] = [200, { adress }];

  assert.deepEqual(await spara({ namn: 'Bara namnet' }), ja);
  assert.deepEqual(await nu(), { namn: 'Bara namnet', version: 1, ...egna, antal: 1 });
  // En ny gräns ger en ny version, med samma sparade delar.
  assert.deepEqual(await spara({ grans: 'high' }), ja);
  assert.deepEqual(await nu(), { namn: 'Bara namnet', version: 2, ...egna, antal: 2 });
  assert.deepEqual(await spara({ bakgrund: 'eget' }), ja);
  assert.deepEqual(await nu(), { namn: 'Bara namnet', version: 3, bakgrund: null, bord: egna.bord, antal: 3 });
  // Det som följer dealern får inget id av ett nytt namn.
  assert.deepEqual(await spara({ namn: 'Namnet igen' }), ja);
  assert.deepEqual(await nu(), { namn: 'Namnet igen', version: 3, bakgrund: null, bord: egna.bord, antal: 3 });
});

test('ett annat bolags spel, ett borttaget och ett okänt ger samma svar i båda rutterna, och ett utkast öppnas aldrig', async () => {
  const utkast = skyddad(app, { slag: 'skriv', yta: 'operator', indata: () => true }, async ({ tx, aktor, delar, begaran }) =>
    medBolag('spel.skapa', async ({ bolag }) => {
      const { spel } = await skapaSpel(tx, aktor, { operatorId: bolag.id, spel: 'blackjack', namn: 'Utkastet', adress: null, requestId: begaran });
      return svar(200, { ok: spel.lage === 'draft' });
    })(tx, aktor, { delar }));
  assert.deepEqual(svarade(await kor(utkast, await kakaFor('aAdmin'), 'bolag-a', {})), [200, { ok: true }]);
  const fore = await sparat();
  const { id, revision } = await speletHos('spel-b1', BOLAG.b);
  for (const rutt of ['andra', 'lage'] as const) {
    for (const spel of ['spel-b1', id, 'spel-a3', 'finns-inte', ID.spel.oppet, '']) {
      const kropp = { ...KROPPAR[rutt], revision };
      assert.deepEqual(await tryck('aAdmin', rutt, 'bolag-a', kropp, spel), { status: 404, kropp: { kod: 'saknas' }, vanta: null }, `${rutt} ${spel}`);
      // En trasig kropp säger inte heller om spelet finns.
      assert.deepEqual(svarade(await tryck('aAdmin', rutt, 'bolag-a', { ...kropp, revision: 0 }, spel)), [422, 'ogiltigt'], `${rutt} ${spel}`);
    }
    const kropp = { ...KROPPAR[rutt], ...(rutt === 'andra' ? { scen: STUDIO, version: 1 } : { lage: 'live' }), revision: 1 };
    assert.deepEqual(svarade(await tryck('aAdmin', rutt, 'bolag-a', kropp, 'utkastet')), [409, 'opublicerat'], rutt);
  }
  assert.deepEqual(await sparat(), fore);
});

test('hela varvet: utlagt, pausat, ändrat under pausen och öppnat igen på samma adress, men aldrig förbi Scouts paus', async () => {
  const { adress, andra } = await laggUtSpelet('Hela varvet');
  const { id } = await speletHos(adress);
  const satt = async (lage: string, revision?: number) =>
    svarade(await tryck('aAdmin', 'lage', 'bolag-a', { lage, revision: revision ?? (await speletHos(adress)).revision }, adress));
  /** Det som spelaren möter: kortet i lobbyn, adressen och versionen som bordet startar med. */
  const moter = async () => {
    const nu = await lasAktuellVersion(webbpool!, id);
    return {
      lobbyn: (await lasBolagslobby(webbpool!, 'bolag-a')).spel.some((ett) => ett.id === id),
      adressen: await slaUppAdress(webbpool!, `/bolag-a/blackjack/${adress}`).then((svaret) => ('gameId' in svaret ? svaret.gameId : svaret), (fel) => fel.kod),
      version: nu?.version.version, oppet: nu?.oppet,
    };
  };
  const ute = { lobbyn: true, adressen: id, version: 1, oppet: true };
  const borta = { lobbyn: false, adressen: 'saknas', version: 1, oppet: false };
  const ja: [number, unknown] = [200, { ok: true }];
  assert.deepEqual(await moter(), ute);

  const { revision } = await speletHos(adress);
  assert.deepEqual((await Promise.all([1, 2].map(() => satt('paused', revision)))).sort(([a], [b]) => a - b), [ja, [409, 'inaktuell']]);
  assert.deepEqual(await moter(), borta);
  assert.deepEqual(await andra({ grans: 'high' }), [200, { adress }]);
  assert.deepEqual(await moter(), { ...borta, version: 2 });
  assert.deepEqual(await satt('live'), ja);
  assert.deepEqual(await moter(), { ...ute, version: 2 });

  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'scout', revision = revision + 1 WHERE id = $1", [id]);
  const fore = await sparat();
  assert.deepEqual(await satt('live'), [409, 'scout_paus']);
  assert.deepEqual(await satt('paused'), ja);
  assert.deepEqual(await sparat(), fore);
  assert.deepEqual(await andra({ grans: 'casual' }), [200, { adress }]);
  const { lage, av } = await speletHos(adress);
  assert.deepEqual([lage, av, await moter()], ['paused', 'scout', { ...borta, version: 3 }]);
});

test('ett spel får behålla en återkallad scen, bakgrund och bord, men inget annat spel får välja dem, och efter ett byte är de borta', async () => {
  const salongens = await delarna(SALONG);
  const [medScenen, medDelarna, annat] = [
    await laggUtSpelet('Salongen', { scen: SALONG }), await laggUtSpelet('Salongens delar', salongens), await laggUtSpelet('Ett annat spel'),
  ];
  await taScenen('bolag-a', SALONG);
  for (const { adress, andra } of [medScenen, medDelarna]) assert.deepEqual(await andra({ grans: 'high' }), [200, { adress }], adress);
  assert.deepEqual((await versionerna(medScenen.adress)).map(({ grans, scen }) => [grans, scen]), [['prive', SALONG], ['high', SALONG]]);

  const fore = await sparat();
  for (const byt of [{ scen: SALONG }, { bakgrund: salongens.bakgrund }, { bord: salongens.bord }]) assert.deepEqual(await annat.andra(byt), NEKAS, JSON.stringify(byt));
  assert.deepEqual(await sparat(), fore);

  assert.deepEqual(await medScenen.andra({ scen: STUDIO }), [200, { adress: medScenen.adress }]);
  assert.deepEqual(await medDelarna.andra({ bakgrund: null, bord: null }), [200, { adress: medDelarna.adress }]);
  const efter = await sparat();
  for (const { adress, andra } of [medScenen, medDelarna]) assert.deepEqual(await andra({ grans: 'high' }), NEKAS, adress);
  assert.deepEqual(await sparat(), efter);
  await ge('bolag-a', SALONG);
});

test('ett spel vars dealer är borttagen öppnas inte förrän en ny dealer är sparad, och sedan som vanligt', async () => {
  const { adress, andra } = await laggUtSpelet('Utan dealer');
  const { id } = await speletHos(adress);
  const satt = async (lage: string) => svarade(await tryck('aAdmin', 'lage', 'bolag-a', { lage, revision: (await speletHos(adress)).revision }, adress));
  const laget = async () => {
    const { lage, av } = await speletHos(adress);
    return [lage, av, (await lasBolagslobby(webbpool!, 'bolag-a')).spel.some((ett) => ett.id === id)];
  };
  // Så lämnar raderingen spelet och scenen.
  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'erasure', revision = revision + 1 WHERE id = $1", [id]);
  await admin.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [STUDIO]);
  const nej: [number, unknown] = [409, 'radering_paus'];
  const fore = await sparat();
  for (const lage of ['live', 'paused']) assert.deepEqual(await satt(lage), nej, lage);
  assert.deepEqual(await sparat(), fore);
  // Ett nytt namn räcker inte.
  assert.deepEqual(await andra({ namn: 'Fortfarande utan' }), [200, { adress }]);
  assert.deepEqual([await satt('live'), await laget()], [nej, ['paused', 'erasure', false]]);

  assert.deepEqual(await andra({ scen: SALONG }), [200, { adress }]);
  assert.deepEqual(await laget(), ['paused', 'operator', false], 'att spara öppnar aldrig spelet');
  assert.deepEqual([await satt('live'), await laget()], [[200, { ok: true }], ['live', null, true]]);
});

test('har scenen fått en ny dealer i en senare version går den att spara, och sedan går spelet att öppna', async () => {
  const { adress, andra } = await laggUtSpelet('Samma scen', { scen: SALONG });
  // Version 2 visar en annan stillbild. Allt annat är detsamma.
  await admin.query("UPDATE studio.assets SET store = 'public' WHERE store = 'blob' AND path LIKE 'prov/%'");
  await admin.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, jsonb_build_object('version', 2, 'still_asset_id',
       (SELECT still_asset_id FROM studio.scene_versions WHERE scene_id = $2 AND version = 1)))).*
     FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`, [SALONG, SCENER.scen1]);
  // Utan radering byter ett nytt namn aldrig scenens version.
  const lagetNu = async () => {
    const { lage, av, nu } = await speletHos(adress);
    return [lage, av, nu];
  };
  assert.deepEqual([await andra({ version: 2, namn: 'Bara namnet' }), await lagetNu()], [[200, { adress }], ['live', null, 1]]);

  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'erasure', revision = revision + 1 WHERE id = $1", [(await speletHos(adress)).id]);
  assert.deepEqual([await andra({ version: 2, namn: 'Bara namnet' }), await lagetNu()], [[200, { adress }], ['paused', 'operator', 2]]);
  const oppna = await tryck('aAdmin', 'lage', 'bolag-a', { lage: 'live', revision: (await speletHos(adress)).revision }, adress);
  assert.deepEqual([svarade(oppna), await lagetNu()], [[200, { ok: true }], ['live', null, 2]]);
});

// Spelarna och personalen ----------------------------------------------------------------------------------------

/** Ett id som ingen har. */
const INGEN = '00000000-0000-4000-8000-0000000002ff';
const spelarens = (spelare: string, lage: 'active' | 'blocked' | 'closed') => ({ spelare, lage, skal: 'Provet' });

test('spelaren och personalen: bara chefen får veta om någon finns, och alla andra får samma nej, också med en trasig kropp', async () => {
  const riktiga: Readonly<Record<(typeof KONTONAS)[number], readonly object[]>> = {
    spelare: [SPELARE.a1, SPELARE.b1, KONTON.scout, INGEN].map((id) => spelarens(id, 'blocked')),
    personal: [{ epost: 'en-till@scout.test' }, { epost: 'chefens@bolag-a.test' }],
    personBort: [KONTON.scout, KONTON.aAdmin, INGEN].map((konto) => ({ konto })),
  };
  const fore = await sparat();
  for (const rutt of KONTONAS) {
    const trasiga = [{}, { ...riktiga[rutt][0], roll: 'admin' }, '{'];
    for (const [vem, status, kod] of [
      [null, 401, 'ej_inloggad'], ['a1', 401, 'ej_inloggad'], ['aAdmin', 401, 'ej_inloggad'], ['aLasare', 401, 'ej_inloggad'], ['utvecklare', 403, 'nekad'],
    ] as const) {
      for (const kropp of [...riktiga[rutt], ...trasiga]) {
        assert.deepEqual(await tryck(vem, rutt, '', kropp), { status, kropp: { kod }, vanta: null }, `${vem} ${rutt} ${JSON.stringify(kropp)}`);
      }
    }
    for (const kropp of trasiga) assert.deepEqual(svarade(await tryck('scout', rutt, '', kropp)), kropp === '{' ? [400, 'felformad'] : [422, 'ogiltigt'], rutt);
  }
  // Personalen är inga spelare, och bolagets folk är ingen personal hos Scout.
  for (const id of [INGEN, KONTON.scout, KONTON.aAdmin]) assert.deepEqual(svarade(await tryck('scout', 'spelare', '', spelarens(id, 'blocked'))), [404, 'saknas'], id);
  for (const konto of [INGEN, KONTON.aAdmin, SPELARE.a1]) assert.deepEqual(svarade(await tryck('scout', 'personBort', '', { konto })), [404, 'saknas'], konto);
  assert.deepEqual(await sparat(), fore);
});

test('två samtidiga Spärra ger en ändring, och varken saldot, bokföringen eller en lagd insats rörs', async () => {
  const id = SPELARE.b1;
  await admin.query("INSERT INTO play.wallet_reservations (reservation_id, player_id, table_id, kind, amount_minor) VALUES (gen_random_uuid()::text, $1, $2, 'stake', 500)", [id, BORD.bOppet]);
  const pengarna = () => rader(
    `SELECT p.balance_minor, (SELECT json_agg(l ORDER BY l.id) FROM play.ledger l) AS bokforing, (SELECT json_agg(r) FROM play.wallet_reservations r) AS reserverat
     FROM play.players p WHERE p.id = $1`, [id]);
  const fore = await pengarna();
  for (const [lage, handling] of [['blocked', 'player.blocked'], ['active', 'player.unblocked']] as const) {
    const utfall = await Promise.all([1, 2].map(() => tryck('scout', 'spelare', '', spelarens(id, lage))));
    assert.deepEqual(utfall.map(svarade), [[200, { ok: true }], [200, { ok: true }]], lage);
    assert.deepEqual(await rader('SELECT status FROM play.players WHERE id = $1', [id]), [{ status: lage }]);
    // Orsaken och vem som ändrade står i den enda raden.
    assert.deepEqual(await rader('SELECT actor_id, subject_id, detail FROM identity.journal WHERE operator_id = $1 AND action = $2', [BOLAG.b, handling]), [
      { actor_id: KONTON.scout, subject_id: id, detail: { reason: 'Provet' } },
    ]);
    assert.deepEqual(await pengarna(), fore, lage);
  }
  await admin.query('DELETE FROM play.wallet_reservations WHERE player_id = $1', [id]);
});

test('Stäng för gott nekas medan spelaren har en insats eller en hand ute, och ett stängt konto öppnas aldrig', async () => {
  const id = SPELARE.b2;
  const andra = async (lage: 'active' | 'closed') => svarade(await tryck('scout', 'spelare', '', spelarens(id, lage)));
  for (const [tabell, lagg] of [
    ['play.wallet_reservations', "(reservation_id, player_id, table_id, kind, amount_minor) VALUES (gen_random_uuid()::text, $1, $2, 'stake', 500)"],
    ['play.wallet_hands', '(player_id, table_id) VALUES ($1, $2)'],
  ] as const) {
    await admin.query(`INSERT INTO ${tabell} ${lagg}`, [id, BORD.bOppet]);
    const fore = await sparat();
    assert.deepEqual(await andra('closed'), [409, 'pagaende_spel'], tabell);
    assert.deepEqual(await sparat(), fore, tabell);
    await admin.query(`DELETE FROM ${tabell} WHERE player_id = $1`, [id]);
  }
  assert.deepEqual(await andra('closed'), [200, { ok: true }]);
  const stangt = await sparat();
  assert.deepEqual(await andra('active'), [409, 'stangt']);
  assert.deepEqual(await sparat(), stangt);
});

test('personalen: två tryck på Bjud in ger ett konto, länken står bara i brevet, och det egna och det sista kontot blir kvar', async (t) => {
  await admin.query('DELETE FROM identity.login_attempts');
  const loggen = lyssna(t);
  const kontona = (epost: string) => rader<{ id: string; role: string; status: string }>(
    'SELECT a.id, a.role, a.status FROM identity.accounts a JOIN identity.account_logins l ON l.account_id = a.id WHERE l.name_key = $1', [epost]);
  // Webbens eget mejl är null, och svaret säger det.
  const utfall = await Promise.all(['tva@scout.test', ' TVA@scout.test'].map((epost) => tryck('scout', 'personal', '', { epost })));
  assert.deepEqual(sorterade(utfall), [[200, { skickat: false }], [409, 'upptaget']]);
  assert.deepEqual((await kontona('tva@scout.test')).map(({ role, status }) => [role, status]), [['admin', 'active']]);

  const { breven, mejl } = brevlada(true);
  const medBrev = skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.bjud_in', tak: 'inbjudan', indata: (ra) => ra as { epost: string } },
    async ({ tx, aktor, indata: { epost } }) => bjudInPersonal({ tx, aktor }, epost, mejl));
  const bjuden = await kor(medBrev, await kakaFor('scout'), '', { epost: 'brev@scout.test' });
  assert.deepEqual(bjuden, { status: 200, kropp: { skickat: true }, vanta: null });
  // Utan värdet i felet: en länk är en hemlighet.
  assert.deepEqual(breven.map((brev) => ({ ...brev, lank: '' })), [{ till: 'brev@scout.test', slag: 'invite', lank: '', mottagare: 'scout' }]);
  const [{ sparad } = { sparad: true }] = await rader<{ sparad: boolean }>(
    `SELECT EXISTS (SELECT FROM identity.account_tokens t WHERE strpos(t::text, $1) > 0) OR EXISTS (SELECT FROM identity.journal j WHERE strpos(j::text, $1) > 0) AS sparad`,
    [breven[0]!.lank]);
  assert.deepEqual([breven[0]!.lank.length > 20, sparad, loggen()], [true, false, '[]'], 'länken står någon annanstans än i brevet');

  // De två inbjudna har inget lösenord, så Scouts eget konto är den enda administratören som kan logga in.
  const fore = await sparat();
  assert.deepEqual(svarade(await tryck('scout', 'personBort', '', { konto: KONTON.scout })), [403, 'nekad']);
  assert.deepEqual(svarade(await tryck('chef', 'personBort', '', { konto: KONTON.scout })), [409, 'sista_admin']);
  assert.deepEqual(await sparat(), fore);

  const konto = (await kontona('brev@scout.test'))[0]?.id;
  assert.ok(konto);
  const bort = await Promise.all([1, 2].map(() => tryck('scout', 'personBort', '', { konto })));
  assert.deepEqual(sorterade(bort), [[200, { ok: true }], [409, 'stangt']]);
  assert.deepEqual(await kontona('brev@scout.test'), []);
});

// Chefens kontroll -----------------------------------------------------------------------------------------------

type Spelrad = { status: string; paused_by: string | null; revision: number };
const spelet = async (id: string): Promise<Spelrad> => (await rader<Spelrad>('SELECT status, paused_by, revision::int FROM publish.games WHERE id = $1', [id]))[0]!;
const bolagsraden = async (slug: string): Promise<{ id: string; name: string; status: string; revision: number }> =>
  (await rader<{ id: string; name: string; status: string; revision: number }>('SELECT id, name, status, revision::int FROM identity.operators WHERE slug = $1', [slug]))[0]!;
/** Kroppen och svaret på två tryck i samma ögonblick. */
const tvaTryck = async (rutt: Ruttnamn, slug: string, kropp: object): Promise<[number, unknown][]> =>
  sorterade(await Promise.all([1, 2].map(() => tryck('scout', rutt, slug, kropp))));
const OK: [number, unknown] = [200, { ok: true }];

test('två samtidiga tryck på Pausa, Öppna, Stäng och Ta bort ger en ändring och en rad i journalen var', async () => {
  const [slug, id] = ['bolag-b', SPEL.bOppet];
  const pengarna = () => rader('SELECT (SELECT json_agg(l ORDER BY l.id) FROM play.ledger l) AS bokforing, (SELECT json_agg(p ORDER BY p.id) FROM play.players p) AS spelarna', []);
  const fore = await pengarna();
  for (const [rutt, lage, handling] of [
    ['spelLage', 'paused', 'game.paused'], ['spelLage', 'live', 'game.opened'],
    ['bolagLage', 'suspended', 'operator.suspended'], ['bolagLage', 'active', 'operator.activated'],
  ] as const) {
    const las = async () => (rutt === 'spelLage' ? spelet(id) : bolagsraden(slug));
    const { revision } = await las();
    const innan = await journalen(BOLAG.b, handling);
    assert.deepEqual(await tvaTryck(rutt, slug, { ...(rutt === 'spelLage' && { spel: id }), revision, lage }), [OK, [409, 'inaktuell']], handling);
    const efter = await las();
    assert.deepEqual([efter.status, efter.revision, await journalen(BOLAG.b, handling)], [lage, revision + 1, innan + 1], handling);
  }

  const bort = { spel: id, namn: 'Spel B1', kvitto: await kvittot(slug, id) };
  assert.deepEqual(await tvaTryck('spelBort', slug, bort), [OK, [409, 'borttaget']]);
  assert.deepEqual([(await spelet(id)).status, await journalen(BOLAG.b, 'game.removed')], ['removed', 1]);
  // Det som är borttaget öppnas aldrig igen.
  assert.deepEqual(svarade(await tryck('scout', 'spelLage', slug, { spel: id, revision: (await spelet(id)).revision, lage: 'live' })), [409, 'borttaget']);
  assert.deepEqual(await pengarna(), fore);
});

test('Ta bort: ett fel kvitto, ett fel namn och ett spel som har ändrats sedan kontrollen ger nej, och svaret säger vad som följer med', async () => {
  const [slug, id, namn] = ['bolag-a', SPEL.oppet, 'Spel A1'];
  const bort = async (byt: object, kvitto: string) => svarade(await tryck('scout', 'spelBort', slug, { spel: id, namn, kvitto, ...byt }));
  const kontroll = await tryck('scout', 'spelProva', slug, { spel: id });
  const { kvitto } = kontroll.kropp as { kvitto: string };
  assert.deepEqual(kontroll, { status: 200, kropp: { namn, oppet: true, spelen: [], hinder: null, kvar: null, kvitto }, vanta: null });

  const fore = await sparat();
  assert.deepEqual(await bort({}, 'x'), [409, 'inaktuell']);
  assert.deepEqual(await bort({}, await kvittot(slug)), [409, 'inaktuell'], 'bolagets kvitto gäller inte spelet');
  for (const fel of ['', 'spel a1', 'Spel A1 ', 'Spel A2']) assert.deepEqual(await bort({ namn: fel }, kvitto), [409, 'fel_namn'], fel);
  // Ett annat bolags spel är okänt, och ett fält för mycket är ett nej.
  assert.deepEqual(svarade(await tryck('scout', 'spelProva', 'bolag-b', { spel: id })), [404, 'saknas']);
  assert.deepEqual(await bort({ bolag: 'bolag-b' }, kvitto), [422, 'ogiltigt']);
  assert.deepEqual(await sparat(), fore);

  // Någon annan pausar mellan kontrollen och bekräftelsen.
  assert.deepEqual(svarade(await tryck('chef', 'spelLage', slug, { spel: id, revision: (await spelet(id)).revision, lage: 'paused' })), OK);
  const pausat = await sparat();
  assert.deepEqual(await bort({}, kvitto), [409, 'inaktuell']);
  assert.deepEqual(await sparat(), pausat);
  assert.deepEqual((await tryck('scout', 'spelProva', slug, { spel: id })).kropp.oppet, false);
  assert.deepEqual(await bort({}, await kvittot(slug, id)), OK);
});

test('två samtidiga tryck på Spara ger ett namnbyte, adressen är kvar, och samma namn, ett trasigt och en gammal sida ändrar inget', async () => {
  const slug = 'bolag-b';
  const { id, revision } = await bolagsraden(slug);
  const byt = async (namn: string, nr: number) => svarade(await tryck('scout', 'bolagNamn', slug, { namn, revision: nr }));
  assert.deepEqual(await tvaTryck('bolagNamn', slug, { namn: ' Bolag Bé ', revision }), [OK, [409, 'inaktuell']]);
  assert.deepEqual([await bolagsraden(slug), await journalen(id, 'operator.updated')], [{ id, name: 'Bolag Bé', status: 'active', revision: revision + 1 }, 1]);
  const fore = await sparat();
  assert.deepEqual(await byt('Bolag Bé', revision + 1), OK);
  assert.deepEqual(await byt('Bolag B', revision), [409, 'inaktuell']);
  for (const fel of ['', ' ', 'a'.repeat(121), 'Rad\nbrott']) assert.deepEqual(await byt(fel, revision + 1), [422, 'ogiltigt'], fel);
  assert.deepEqual(await sparat(), fore);
  assert.deepEqual(await byt('Bolag B', revision + 1), OK);
});

test('Scouts eget bolag går varken att stänga eller ta bort', async () => {
  const { revision } = await bolagsraden('scout');
  const fore = await sparat();
  assert.deepEqual(svarade(await tryck('scout', 'bolagLage', 'scout', { revision, lage: 'suspended' })), [403, 'nekad']);
  assert.deepEqual(svarade(await tryck('scout', 'bolagProva', 'scout', {})), [403, 'nekad']);
  assert.equal((await tryck('scout', 'bolagBort', 'scout', { namn: 'Scout', kvitto: 'x' })).status, 409);
  assert.deepEqual(await sparat(), fore);
});

test('ett bolag tas bort först när det är stängt och varje spelarkonto är stängt, och pengarna och namnen är kvar', async () => {
  const slug = 'slut-ab';
  assert.equal((await tryck('scout', 'nytt', '', { namn: 'Slut AB', adress: slug })).status, 200);
  const { id } = await bolagsraden(slug);
  const spelarna = [1, 2].map((nr) => `00000000-0000-4000-8000-0000000002e${nr}`);
  // Den andra har skrivit sin e-post som visningsnamn.
  const namnen = ['Slut prov', 'slut@prov.test'];
  for (const [nr, spelare] of spelarna.entries()) {
    await admin.query(`SELECT play.create_player($1, $2, $3, NULL, $5, 'sv', a.password_salt, a.password_hash, NULL) FROM identity.accounts a WHERE a.id = $4`,
      [spelare, id, `slut-${spelare.slice(-1)}`, KONTON.scout, namnen[nr]]);
  }
  const [{ spel } = { spel: '' }] = await rader<{ spel: string }>(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'blackjack', 'Slutbordet', 'SEK', gen_random_uuid()) RETURNING id AS spel`, [id]);

  const lage = async (till: 'active' | 'suspended') => svarade(await tryck('scout', 'bolagLage', slug, { revision: (await bolagsraden(slug)).revision, lage: till }));
  const satt = async (spelare: string, till: string) => svarade(await tryck('scout', 'spelare', '', spelarens(spelare, till as 'closed')));
  /** Kontrollen säger hindret och vilka spelare som är kvar, och Ta bort med dess eget kvitto säger nej och ändrar inget. */
  const hindras = async (hinder: string, oppet: boolean, kvarlevande: readonly number[] = []): Promise<void> => {
    const spelare = kvarlevande.map((nr) => ({ id: spelarna[nr], namn: ['Slut prov', 's***@prov.test'][nr] }));
    const kvar = hinder === 'har_spelare' ? { antal: spelare.length, fler: false, spelare } : null;
    const fore = await sparat();
    const { status, kropp } = await tryck('scout', 'bolagProva', slug, {});
    assert.deepEqual([status, { ...kropp, kvitto: '' }], [200, { namn: 'Slut AB', oppet, spelen: ['Slutbordet'], hinder, kvar, kvitto: '' }]);
    assert.deepEqual(svarade(await tryck('scout', 'bolagBort', slug, { namn: 'Slut AB', kvitto: kropp.kvitto })), [409, hinder]);
    assert.deepEqual(await sparat(), fore, hinder);
  };
  await hindras('bolaget_oppet', true);
  assert.deepEqual(await lage('suspended'), OK);
  // Den nyaste först.
  await hindras('har_spelare', false, [1, 0]);
  assert.deepEqual(await satt(spelarna[0]!, 'closed'), OK);
  await hindras('har_spelare', false, [1]);
  // Ett spärrat konto går att öppna igen, så dess saldo är inte avslutat.
  assert.deepEqual(await satt(spelarna[1]!, 'blocked'), OK);
  await hindras('har_spelare', false, [1]);
  assert.deepEqual(await satt(spelarna[1]!, 'closed'), OK);
  assert.deepEqual(await lage('active'), OK);
  await hindras('bolaget_oppet', true);
  assert.deepEqual(await lage('suspended'), OK);

  const kvitto = await kvittot(slug);
  const kropp = { namn: 'Slut AB', kvitto };
  const pengarna = () => rader(
    `SELECT p.id, p.balance_minor::int AS saldo, p.status, (SELECT sum(l.amount_minor)::int FROM play.ledger l WHERE l.player_id = p.id) AS summa
     FROM play.players p WHERE p.operator_id = $1 ORDER BY p.id`, [id]);
  const pengarFore = await pengarna();
  assert.deepEqual(pengarFore, spelarna.map((spelare) => ({ id: spelare, saldo: 100_000, status: 'closed', summa: 100_000 })));
  const fore = await sparat();
  for (const [vem, nej] of [[null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['utvecklare', [403, 'nekad']]] as const) {
    assert.deepEqual(svarade(await tryck(vem, 'bolagBort', slug, kropp)), nej, String(vem));
  }
  assert.deepEqual(svarade(await tryck('scout', 'bolagBort', slug, { namn: 'slut ab', kvitto })), [409, 'fel_namn']);
  assert.deepEqual(svarade(await tryck('scout', 'bolagBort', slug, { namn: 'Slut AB', kvitto: 'x' })), [409, 'inaktuell']);
  assert.deepEqual(await sparat(), fore);

  assert.deepEqual(await tvaTryck('bolagBort', slug, kropp), [OK, [404, 'saknas']]);
  assert.deepEqual([await journalen(id, 'operator.removed'), await journalen(id, 'game.removed')], [1, 1]);
  const efter = await bolagsraden(slug);
  assert.deepEqual([efter.name, efter.status, (await spelet(spel)).status], ['Slut AB', 'removed', 'removed']);
  assert.deepEqual(await pengarna(), pengarFore);
  for (const rutt of KONTROLLEN) assert.deepEqual(svarade(await tryck('scout', rutt, slug, KROPPAR[rutt])), [404, 'saknas'], rutt);
});

test('en spelarlista som är kapad hindrar också: den säger inget om dem som inte kom med', async () => {
  type Hindret = { bolagshinder(bolag: { lage: string }, spelarna: { rader: { status: string }[]; fler: boolean }): string | null };
  const { bolagshinder } = await webbens<Hindret>('app/chef/bolag/hinder.ts');
  const stangda = [{ status: 'closed' }, { status: 'closed' }];
  assert.equal(bolagshinder({ lage: 'suspended' }, { rader: stangda, fler: false }), null);
  assert.equal(bolagshinder({ lage: 'suspended' }, { rader: [], fler: false }), null);
  assert.equal(bolagshinder({ lage: 'suspended' }, { rader: stangda, fler: true }), 'har_spelare');
});
