// Studions rutter för att ta en dealer ur listan, ta tillbaka den och radera den, och det som sidan Dina dealrar läser, till
// uppladdningen.test.ts: samma databas och inloggningar. Inga egna prov. Dealrarna är påhittade.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mock } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import type { Slag } from '@scout/grund-filer';
import type { AktorFor, Rutt } from '@scout/grund-konton';
import { skapaDealer, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { ID } from '@scout/prov-fixtur';

type Vem = 'scout' | 'utvecklare' | 'chef' | 'a1' | 'aAdmin' | 'bAdmin' | null;
type Utfall = [number, unknown];
type Spel = { id: string; namn: string; bolag: string };
/** Dealerunderlag i ytor/studio, så långt stegen läser det. Studion är inget paket som andra läser. */
type Underlag = {
  dealrar: { id: string; namn: string; lage: string; scener: { namn: string }[]; spel: Spel[] }[];
  raderas: { id: string; slag: string; totalt: number; kvar: number }[];
  farRadera: boolean;
};
/** Det som uppladdningen.test.ts har öppet. */
export type Dealerstudion = {
  rutter: Record<'LAGE' | 'RADERA', Rutt>;
  admin: Databaspool;
  studions: Databaspool;
  /** Kontot bakom scout. */
  kontoId: string;
  anropa(rutt: Rutt, metod: string, vag: string, delar: Record<string, string>, vem: Vem, kropp?: unknown): Promise<Response>;
  svarade(svaret: Response): Promise<Utfall>;
  heltSvar(svaret: Response): Promise<{ status: number; huvuden: unknown; kropp: string }>;
  sparat(): Promise<unknown>;
  nyPerson(ja: 'inget'): Promise<{ id: string; namn: string }>;
  registrera(slag: Slag, personId: string | null): Promise<string>;
  journalen(id: string, slag: 'dealer'): Promise<unknown[]>;
  /** Sidans läsning, genom samma prövning av kontot som sidan har. */
  sidan(vem: Vem): Promise<{ data: Underlag } | { nej: string }>;
  lasDealrarna(tx: Tx, aktor: AktorFor<'scout'>): Promise<Underlag>;
};

const SAKNAS: Utfall = [404, 'saknas'];
const OGILTIGT: Utfall = [422, 'ogiltigt'];
const UR: Utfall = [200, { urListan: true }];
const TILLBAKA: Utfall = [200, { urListan: false }];
const raderad = (filer: number): Utfall => [200, { raderad: true, filer }];

const satt = (s: Dealerstudion, vem: Vem, id: string, kropp: unknown): Promise<Response> =>
  s.anropa(s.rutter.LAGE, 'POST', `dealrar/${id}/lage`, { id }, vem, kropp);
const radera = (s: Dealerstudion, vem: Vem, id: string, kropp: unknown = {}): Promise<Response> =>
  s.anropa(s.rutter.RADERA, 'POST', `dealrar/${id}/radera`, { id }, vem, kropp);
async function underlaget(s: Dealerstudion): Promise<Underlag> {
  const utfall = await s.sidan('scout');
  assert.ok('data' in utfall, JSON.stringify(utfall));
  return utfall.data;
}
const posten = async (s: Dealerstudion, id: string) => (await underlaget(s)).dealrar.find((en) => en.id === id);
/** Ett avtryck av scenerna och spelen, som inget av trycken får röra. */
const spelen = async ({ admin }: Dealerstudion): Promise<unknown> => (await admin.query(['publish.games', 'publish.game_versions', 'studio.scenes', 'studio.scene_versions'].map((tabell) =>
  `SELECT '${tabell}' AS tabell, md5(string_agg(t::text, '|' ORDER BY t::text)) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;

/** Fixturens docka. Den står i en låst scen, som två av bolag A:s spel visar. */
async function fixturens({ admin }: Dealerstudion): Promise<{ id: string; namn: string }> {
  const { rows: [dealern] } = await admin.query<{ id: string; namn: string }>("SELECT id, label AS namn FROM studio.dealers WHERE slug = 'dealer-1'");
  return dealern!;
}
/** En docka med en version och tre filer, utan scen. */
async function nyDocka(s: Dealerstudion, namn: string): Promise<string> {
  const id = randomUUID();
  const { rows: [rigg] } = await s.admin.query<{ id: string }>('SELECT id FROM studio.rigs LIMIT 1');
  const [kalla, dator, telefon] = [await s.registrera('dockor', null), await s.registrera('dockor', null), await s.registrera('dockor', null)];
  await transaktion(s.studions, async (tx) => {
    await skapaDealer(tx, { id, namn, slag: 'docka', person: null, agare: 'scout' });
    await sparaDockversion(tx, {
      dealerId: id, version: 1, riggId: rigg!.id, kalla, dator, telefon, kallhojdMm: 1750,
      rad: { hand_profile: 'man', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: 'prov-1' },
    });
  });
  return id;
}

/** Varje konto utan rätten får samma nej för en dealer som finns och en som inte finns, och inget ändras. */
export async function provaDealerkontona(s: Dealerstudion): Promise<void> {
  const [{ id: iSpel }, fri] = [await fixturens(s), await nyDocka(s, 'Provdealer Fri')];
  const fall: [Vem, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bAdmin', [401, 'ej_inloggad']], ['chef', [403, 'nekad']],
  ];
  const fore = [await s.sparat(), await spelen(s)];
  for (const [vem, nej] of fall) {
    for (const [fraga, kroppar] of [[satt, [{ urListan: true }, { urListan: false }, {}]], [radera, [{}, { id: fri }]]] as const) {
      const okand = await fraga(s, vem, randomUUID(), kroppar[0]);
      assert.deepEqual(await s.svarade(okand.clone()), nej, `${vem}`);
      const nejet = await s.heltSvar(okand);
      for (const id of [fri, iSpel, 'inget-id']) {
        for (const kropp of kroppar) assert.deepEqual(await s.heltSvar(await fraga(s, vem, id, kropp)), nejet, `${vem} ${JSON.stringify(kropp)}`);
      }
    }
    // Sidan läser inget för dem. Den skickar de andra till inloggningen.
    assert.deepEqual(await s.sidan(vem), { nej: vem === 'chef' ? 'nekad' : 'logga_in' }, `${vem}`);
  }
  // Den som har rätten får samma saknas för ett okänt id, fel form och stora bokstäver.
  for (const [fraga, kropp] of [[satt, { urListan: true }], [radera, {}]] as const) {
    const okand = await fraga(s, 'utvecklare', randomUUID(), kropp);
    assert.deepEqual(await s.svarade(okand.clone()), SAKNAS);
    const saknas = await s.heltSvar(okand);
    for (const id of ['inget-id', fri.toUpperCase().replace(/^./, 'A')]) assert.deepEqual(await s.heltSvar(await fraga(s, 'utvecklare', id, kropp)), saknas, id);
  }
  for (const fel of [{}, { urListan: 'true' }, { urListan: true, id: fri }]) assert.deepEqual(await s.svarade(await satt(s, 'utvecklare', fri, fel)), OGILTIGT);
  assert.deepEqual(await s.svarade(await radera(s, 'utvecklare', fri, { id: fri })), OGILTIGT);
  assert.deepEqual([await s.sparat(), await spelen(s)], fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  assert.deepEqual(await s.svarade(await satt(s, 'utvecklare', fri, { urListan: true })), UR);
  assert.deepEqual(await s.svarade(await radera(s, 'utvecklare', fri)), raderad(3));
}

/** Två tryck och två flikar ger ett läge och en rad i journalen, och spelen som har dealern är orörda. */
export async function provaDealerlaget(s: Dealerstudion): Promise<void> {
  const { id } = await fixturens(s);
  const par = (urListan: boolean): Promise<Utfall[]> =>
    Promise.all((['scout', 'utvecklare'] as const).map(async (vem) => s.svarade(await satt(s, vem, id, { urListan }))));
  const handlingarna = async (): Promise<unknown[]> => ((await s.journalen(id, 'dealer')) as { action: string; bolag: unknown; detalj: unknown }[])
    .map(({ action, bolag, detalj }) => [action, bolag, detalj]);
  const [fore, innan] = [await spelen(s), (await posten(s, id))!];
  assert.deepEqual([innan.lage, innan.spel.map(({ bolag }) => bolag)], ['klar', ['Bolag A', 'Bolag A']]);

  assert.deepEqual(await par(true), [UR, UR]);
  const enRad = [['dealer.retired', null, {}]];
  assert.deepEqual(await handlingarna(), enRad);
  const ur = await s.sparat();
  // Svaret kom aldrig fram, och webbläsaren frågar igen.
  assert.deepEqual(await s.svarade(await satt(s, 'scout', id, { urListan: true })), UR);
  assert.deepEqual(await s.sparat(), ur);
  // Spelen har den kvar, och sidan säger det.
  assert.deepEqual(await posten(s, id), { ...innan, lage: 'ur-listan' });

  assert.deepEqual(await par(false), [TILLBAKA, TILLBAKA]);
  assert.deepEqual([await posten(s, id), await handlingarna()], [innan, enRad], 'journalen har inget ord för Ta tillbaka');

  // Två flikar som vill olika: båda får ja, och det sista gäller. En rad för varje gång den togs ur.
  const olika = await Promise.all([satt(s, 'scout', id, { urListan: true }), satt(s, 'utvecklare', id, { urListan: false })]);
  assert.deepEqual([await s.svarade(olika[0]!), await s.svarade(olika[1]!)], [UR, TILLBAKA]);
  assert.ok(['klar', 'ur-listan'].includes((await posten(s, id))!.lage));
  assert.deepEqual(await handlingarna(), [...enRad, ...enRad]);
  assert.deepEqual(await s.svarade(await satt(s, 'scout', id, { urListan: false })), TILLBAKA);
  assert.deepEqual([await posten(s, id), await spelen(s)], [innan, fore]);
}

/** En dealer i ett spel raderas aldrig. En ledig raderas en gång, hur många tryck det än blir, och namnet läcker aldrig. */
export async function provaDealerraderingen(s: Dealerstudion): Promise<void> {
  const DOLD = 'Provdealer Dolsk';
  const [iSpel, fri] = [await fixturens(s), await nyDocka(s, DOLD)];
  const svaren: Response[] = [];
  const tryck = async (id: string, vem: Vem = 'scout'): Promise<Utfall> => {
    const svaret = await radera(s, vem, id);
    svaren.push(svaret.clone());
    return s.svarade(svaret);
  };
  const begarda = async (): Promise<unknown[]> => (await s.admin.query(
    `SELECT a.id, a.delete_requested_at AS begard FROM studio.dealer_files f JOIN studio.assets a ON a.id = f.asset_id WHERE f.dealer_id = $1 ORDER BY a.id`, [fri])).rows;
  const loggat: unknown[][] = [];
  const loggen = (['error', 'warn', 'info', 'log'] as const).map((metod) => mock.method(console, metod, (...rad: unknown[]) => void loggat.push(rad)));
  try {
    const fore = [await s.sparat(), await spelen(s)];
    // I ett spel hos bolag A: nejet bär bara koden. Namnen läses av sidan, för den som får radera.
    const nejet = await radera(s, 'scout', iSpel.id);
    const { begaran, ...kropp } = (await nejet.clone().json()) as Record<string, unknown>;
    assert.deepEqual([nejet.status, kropp, typeof begaran], [409, { kod: 'anvands' }, 'string']);
    svaren.push(nejet);
    const { scener, spel } = (await posten(s, iSpel.id))!;
    assert.deepEqual(spel, [{ id: ID.spel.oppet, namn: 'Spel A1', bolag: 'Bolag A' }, { id: ID.spel.pausat, namn: 'Spel A2', bolag: 'Bolag A' }]);
    assert.deepEqual(scener.map(({ namn }) => namn), ['scen-1']);
    // Utan rätten att radera läses spelen aldrig. Varje roll som når sidan har den i dag, så aktören är gjord här.
    const utan = await transaktion(s.studions, (tx) => s.lasDealrarna(tx, { roll: 'chief', vy: 'chef' } as AktorFor<'scout'>), { lage: 'las' });
    assert.equal(utan.farRadera, false);
    assert.ok(utan.dealrar.length > 1 && utan.dealrar.every((en) => en.spel.length === 0));

    // En person och ett jobb som går nekar med sin egen kod.
    const [person, personens, medJobb] = [await s.nyPerson('inget'), await nyDocka(s, 'Provdealer Med person'), await nyDocka(s, 'Provdealer Med jobb')];
    await s.admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [personens, person.id]);
    await s.admin.query(
      `INSERT INTO studio.jobs (kind, payload, target_key, status, max_attempts, lease_seconds, created_by) VALUES ('baka-rorelser', '{}', $1, 'queued', 3, 60, $2)`,
      [`dealer/${medJobb}/1`, s.kontoId]);
    assert.deepEqual([await tryck(personens), await tryck(medJobb)], [[409, 'har_person'], [409, 'jobb_pagar']]);
    assert.deepEqual([await s.journalen(iSpel.id, 'dealer'), await s.journalen(personens, 'dealer'), await s.journalen(medJobb, 'dealer')].map((rader) =>
      (rader as { action: string }[]).filter(({ action }) => action === 'dealer.removed')), [[], [], []]);
    assert.deepEqual(await spelen(s), fore[1]);

    // Databasen faller mitt i, med namnet i sitt eget fel. Allt rullas tillbaka, och loggen säger bara koden.
    await s.admin.query(`CREATE FUNCTION studio.provfel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Raden %', OLD.label; END $$`);
    await s.admin.query('CREATE TRIGGER provfel BEFORE UPDATE ON studio.dealers FOR EACH ROW EXECUTE FUNCTION studio.provfel()');
    const hel = await s.sparat();
    try {
      assert.ok((await tryck(fri))[0] >= 500);
    } finally {
      await s.admin.query('DROP FUNCTION studio.provfel() CASCADE');
    }
    assert.equal(loggat.length, 1, 'felet är loggat');
    assert.deepEqual(await s.sparat(), hel);

    // Två flikar trycker samtidigt: samma ja, och bara den ena begärde bort filerna.
    assert.deepEqual((await Promise.all([tryck(fri), tryck(fri, 'utvecklare')])).toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [raderad(0), raderad(3)]);
    const [filerna, efter] = [await begarda(), await s.sparat()];
    assert.equal(filerna.length, 3);
    assert.ok(filerna.every((fil) => (fil as { begard: unknown }).begard instanceof Date));
    assert.deepEqual(await tryck(fri), raderad(0));
    assert.deepEqual([await begarda(), await s.sparat()], [filerna, efter]);
    const rader = (await s.journalen(fri, 'dealer')) as { action: string; bolag: unknown; detalj: unknown }[];
    assert.deepEqual(rader.map(({ action, bolag, detalj }) => [action, bolag, detalj]), [['dealer.removed', null, { antal: 3 }]]);
    // Den går inte att ta tillbaka, och sidan har bara förloppet.
    assert.deepEqual(await s.svarade(await satt(s, 'scout', fri, { urListan: false })), SAKNAS);
    const { dealrar, raderas, farRadera } = await underlaget(s);
    assert.ok(farRadera && !dealrar.some(({ id }) => id === fri));
    assert.deepEqual(raderas[0], { id: fri, slag: 'docka', totalt: 3, kvar: 3 });
  } finally {
    for (const en of loggen) en.mock.restore();
  }
  const NAMNEN = new RegExp([DOLD, iSpel.namn, 'Provdealer', 'scen-1', 'Spel A', 'Bolag A'].join('|'), 'i');
  for (const svaret of svaren) assert.doesNotMatch(JSON.stringify(await s.heltSvar(svaret)), NAMNEN);
  assert.doesNotMatch(JSON.stringify(loggat.map((rad) => rad.map(String))), NAMNEN);
  assert.deepEqual((await s.admin.query("SELECT FROM identity.journal j WHERE j::text LIKE '%Dolsk%'")).rows, []);
}
