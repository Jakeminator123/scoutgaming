// Jobbet baka-rorelser när en dealers egna rörelser är valda, som rollen dealerworker i PGlite med riktiga mappar och riktiga
// bakningar. Gången för listans rörelser prövas i baka-rorelser.test.ts, och hur en egen rörelse sparas i innehall/rorelser. De egna
// räknas här fram ur en enda påhittad film, så att alla har samma handling och ankare. Namnen är påhittade.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering, type BlobKlient, FilFel, filsokvag, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { hamta, koa } from '@scout/grund-jobb';
import type { Jobbtyp } from '@scout/grund-jobb/typer';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { bakmal, lasBakjobb } from '@scout/innehall-dockor/bakjobb';
import { lasBakade, sattDealerperson, skapaDealer, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { docka } from '@scout/innehall-dockor/prov/docka';
import { skapaDockbakare } from '@scout/innehall-dockor/ta-emot';
import { knytPerson, kravPerson, lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { type Bakhuvud, lasBakning } from '@scout/innehall-rigg/bakfil';
import { HANDPROFILER } from '@scout/innehall-rigg/format';
import { flyttaKort } from '@scout/innehall-rorelser/harled';
import { type Egenrorelse, laggEgenfil, sparaEgen, sparaPaketlistan, sparaRorelse, STORSTA_EGENFIL } from '@scout/innehall-rorelser/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { helGiv, kallkort } from '@scout/innehall-rorelser/prov/provspar';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { fastId } from '@scout/innehall-scener/rader';
import { nyPglite } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { markDatabasen } from '../felkod.ts';
import { korForsok, type Omvarld, TIDER } from '../forsok.ts';
import { skapaLogg } from '../logg.ts';
import { oppnaMappar } from '../mapp.ts';
import { borjaRaderingen, INGET_OFFENTLIGT, jobbraden, laggInUnderlag, nyPerson } from '../prov/hjalp.ts';
import { grinden } from '../prov/hjalp-leverantor.ts';
import { skapaBakaRorelser } from './baka-rorelser.ts';
import { JOBBKODER } from './index.ts';
import { rorelseId } from './provets-rorelser.ts';
import type { Sparkalla } from './sparkalla.ts';
import { laggInDealern, RIGG } from './startinnehall/dealern.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
const A = { id: nyttId(701), namn: 'Provperson A' };
/** Den första dockan visar personen. De två andra visar ingen, så att bara dealern skiljer dem åt. */
const [MED, UTAN, ANNAN] = [nyttId(711), nyttId(712), nyttId(713)];
const skapadAv = ID.konton.scout;
const sha = (innehall: Uint8Array): string => createHash('sha256').update(innehall).digest('hex');

/** Tre korta rader ur den riktiga listan, som i baka-rorelser.test.ts: vilan, till skon och hem igen. */
const RADER = (['vila', 'till-skon', 'fran-skon'] as const).map((handling) =>
  FORSTA_RADERNA.find((rad) => rad.handling === handling && ['A1', 'A2.3'].includes(rad.fran.namn) && ['A1', 'A2.3'].includes(rad.till.namn))!);
/** Listans rörelser har det id som deras film ger. */
const LISTANS = RADER.map((rad) => rorelseId(rad)) as [string, string, string];
const RUTORNA = helGiv(kallkort('P2H1C1')).spar;
const spar: Sparkalla = async () => ({
  klipp: (avtryck) => ({ hip: [...RUTORNA.hip], frames: RUTORNA.frames.slice(0, LISTA.rader.find((rad) => rad.avtryck === avtryck)!.rutor).map((ruta) => ({ ...ruta, card: null })) }),
  helGiv: () => assert.fail('ingen av raderna ger ett kort'),
});

/** Filmen som de egna räknas ur: kort 1 till plats 2, en av paketets rörelser som inte står i listan. */
const FILMEN = { ...helGiv(kallkort('P2H1C1')), id: nyttId(744), handling: 'ge-kort' };
const TUNG = docka();
const MATTEN = (await skapaDockbakare(TUNG, { namn: 'man', version: HANDPROFILER.version })).rad;

async function varld(t: TestContext) {
  const rot = await mkdtemp(join(tmpdir(), 'scout-egna-'));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  const { pool: admin, som } = await nyPglite(t);
  await laggInUnderlag(admin);
  const studio = som('studio');
  const iStudion = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);

  // Ett prov kan göra något precis innan en fil läses ur lagret eller läggs upp av studion.
  const krokar = { foreLas: async (_path: string): Promise<void> => {}, foreSpara: async (): Promise<void> => {} };
  const filer = join(rot, 'filer');
  const lokal = skapaLokalKlient(filer);
  const klient: BlobKlient = {
    ...lokal,
    get: async (...val) => (await krokar.foreLas(val[0]), lokal.get(...val)),
    put: async (...val) => (await krokar.foreSpara(), lokal.put(...val)),
  };
  const privat = (cacheMapp: string) => skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp });
  const mappar = await oppnaMappar(join(rot, 'arbete'));
  t.after(() => mappar.slapp());
  const logg: string[] = [];
  const omvarld: Omvarld = {
    db: markDatabasen(som('dealerworker')), mappar, logg: skapaLogg((rad) => void logg.push(rad)), nu: () => new Date(), tider: TIDER,
    offentligt: INGET_OFFENTLIGT, privat,
  };

  const laggUpp = async (nr: number, slag: 'dockor' | 'personer' | 'rorelser', innehall: Uint8Array, contentType: string, personId: string | null, bytes = innehall.byteLength): Promise<string> => {
    const [id, sha256] = [nyttId(nr), sha(innehall)];
    const path = filsokvag(slag, id, sha256, contentType);
    await lokal.put(path, Buffer.from(innehall), { access: 'private', contentType, nyckel: 'lokal', abortSignal: AbortSignal.timeout(30_000) });
    await transaktion(admin, (tx) => registreraFil(tx, { id, slag, store: 'blob', path, sha256, bytes, contentType, personId }));
    return id;
  };

  await nyPerson(studio, A.id, A.namn);
  const bevisFilId = await laggUpp(702, 'personer', Buffer.from('ett påhittat papper'), 'application/pdf', A.id);
  await iStudion(async (tx) => {
    await laggInDealern(tx);
    await lamnaSamtycke(tx, { personId: A.id, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId, kontoId: skapadAv, nu: new Date() });
    for (const id of [MED, UTAN, ANNAN]) await skapaDealer(tx, { id, namn: `Provdocka ${id.slice(-1)}`, slag: 'docka', person: null, agare: 'scout' });
    await knytPerson(tx, { dealerIds: [MED], personId: A.id, nu: new Date() }, sattDealerperson);
  });
  for (const [dealerId, nr, personId] of [[MED, 721, A.id], [UTAN, 723, null]] as const) {
    const tung = await laggUpp(nr, 'dockor', TUNG, 'model/gltf-binary', personId);
    const latt = await laggUpp(nr + 1, 'dockor', Buffer.from(`en lätt fil ${nr}`), 'model/gltf-binary', personId);
    await iStudion((tx) => sparaDockversion(tx, { dealerId, version: 1, riggId: RIGG.id, kalla: tung, dator: latt, telefon: latt, kallhojdMm: 1_720, rad: MATTEN }));
  }
  await iStudion(async (tx) => {
    const filId = nyttId(740);
    await sparaPaketlistan(tx, { filId });
    const gemensamt = { namn: 'Provrörelse', version: 1, filId, handbyte: null, bordsform: MATT.form, kalla: 'film', rattighet: 'unclear' } as const;
    for (const [nr, { handling, mal, fran, till, rutor }] of RADER.entries()) {
      await sparaRorelse(tx, { ...gemensamt, id: LISTANS[nr]!, slug: `provrorelse-${nr}`, handling, mal, fran, till, bilderPerSekund: LISTA.bilderPerSekund, rutor });
    }
    const { id, handling, fran, till, bilderPerSekund, handbyte, spar: { frames } } = FILMEN;
    await sparaRorelse(tx, { ...gemensamt, id, slug: 'provrorelse-film', handling, mal: { plats: 2, hand: 1, kort: 1 }, fran, till, bilderPerSekund, rutor: frames.length, handbyte });
    await frysSchema(tx, {
      id: fastId('schema', 'standard-1'), version: 1, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
      rader: RADER.map((rad, nr) => ({ rad, rorelse: { id: LISTANS[nr]!, version: 1 } })),
    });
  });

  const filerna = async (slag: 'egen' | 'bakad'): Promise<{ person: string | null; path: string; begard: boolean }[]> => (await admin.query<{
    person: string | null; path: string; begard: boolean;
  }>(`SELECT person_id AS person, path, delete_requested_at IS NOT NULL AS begard FROM studio.assets
      WHERE path LIKE 'rorelser/%' AND content_type = $1 ORDER BY id`, [slag === 'egen' ? 'application/json' : 'application/gzip'])).rows;
  const innehall = (path: string): string => join(filer, 'private', path);
  return {
    admin, studio, krokar, iStudion, laggUpp, filerna, innehall,
    /** Räknar fram ett kort ur filmen och sparar det som dealerns egen rörelse, som studion gör. */
    async egen(dealerId: string, kort: 2 | 3): Promise<Egenrorelse> {
      const rorelse = flyttaKort(FILMEN, { id: 'provet', version: 1, namn: 'Provet', plats: 2, hand: 1, kort, lage: kortplats(`P2H1C${kort}`) }, MATT);
      const nyckel = nyttId(800 + 10 * [MED, UTAN, ANNAN].indexOf(dealerId) + kort);
      const egen = await laggEgenfil({ pool: studio, lager: privat(join(rot, 'cache')) }, { nyckel, dealerId, personId: dealerId === MED ? A.id : null, rorelse, nu: new Date() });
      assert.equal(await iStudion((tx) => sparaEgen(tx, egen, new Date())), 'ny');
      return egen;
    },
    /** Låter rörelsens rad peka på en annan fil, förbi spärrarna: en sparad version går annars inte att ändra. */
    bytFil: (id: string, filId: string): Promise<void> => transaktion(admin, async (tx) => {
      await tx.query('SET LOCAL session_replication_role = replica');
      await tx.query('UPDATE studio.motion_versions SET asset_id = $2 WHERE motion_id = $1', [id, filId]);
    }),
    koa: (dealer: string, valda: readonly string[] = []): Promise<string> => iStudion(async (tx) => {
      const [nu, payload] = [new Date(), { dealer, version: 1, rorelser: valda.toSorted() }];
      assert.ok(lasBakjobb(payload));
      const person = dealer === MED ? await kravPerson(tx, { personId: A.id, andamal: 'bygga', nu }) : null;
      return (await koa(tx, { typ: 'baka-rorelser', payload, bestallning: null, mal: bakmal(payload), person, efter: null, skapadAv, nu })).jobb.id;
    }),
    /** Kör ett försök som i slingan. Svaret är läget, felet och det sista framsteget. Utan spår får jobbet inte ens öppna paketet. */
    async varv(jobbId: string, { typ = 'baka-rorelser', utanSpar = false }: { typ?: Jobbtyp; utanSpar?: boolean } = {}): Promise<unknown[]> {
      await admin.query("UPDATE studio.jobs SET available_at = now() - interval '1 second' WHERE id = $1", [jobbId]);
      const hamtat = await hamta(omvarld.db, { typer: [typ], arbetare: mappar.arbetare, nu: new Date() });
      assert.equal(hamtat?.id, jobbId);
      const kod = typ === 'baka-rorelser' ? skapaBakaRorelser(async () => (utanSpar ? assert.fail('paketet öppnas inte för en egen rörelse') : spar)) : JOBBKODER[typ]!;
      assert.equal(await korForsok(omvarld, hamtat, kod, new AbortController().signal), true);
      const { rows } = await admin.query<{ path: string }>('SELECT path FROM studio.assets');
      for (const hemligt of [A.namn, 'Provperson', 'Provdocka', rot, ...rows.map(({ path }) => path)]) assert.ok(!logg.join('\n').includes(hemligt), 'loggen bär ett namn eller en sökväg');
      const { lage, fel, framsteg } = await jobbraden(admin, jobbId);
      return [lage, fel, framsteg];
    },
    /** Rörelserna som går att läsa på dockan, i id-ordning, och huvudet i varje bakad fil. */
    async bakade(dealerId: string): Promise<Map<string, Bakhuvud>> {
      const { rader } = await lasBakade(studio, { dealerId, version: 1 });
      const svar = new Map<string, Bakhuvud>();
      for (const { id, filId } of rader) {
        const { rows: [fil] } = await admin.query<{ path: string }>('SELECT path FROM studio.assets WHERE id = $1', [filId]);
        svar.set(id, (await lasBakning(await readFile(innehall(fil!.path)))).huvud);
      }
      return svar;
    },
  };
}

const klar = (klara: number, alla: number, gickInte = 0): unknown[] => ['succeeded', null, { steg: 'klar', tal: { klara, alla, gickInte } }];

test('en vald egen rörelse bakas med listans valda, följer med när resten görs, och görs aldrig om', async (t) => {
  const v = await varld(t);
  const egen = await v.egen(UTAN, 2);
  assert.deepEqual(await v.varv(await v.koa(UTAN, [LISTANS[1], egen.id])), klar(2, 2));
  const { nyckel, handling, plats, hand, kort, landning, handbyte } = (await v.bakade(UTAN)).get(egen.id)!;
  const { landning: landar, handbyte: byter } = egen.rorelse;
  assert.deepEqual([handling, plats, hand, kort, landning, handbyte], ['ge-kort', 2, 1, 2, landar, byter]);
  assert.match(nyckel, /^[0-9a-f]{12}-ge-kort-A2\.3-A2\.3-flyttad$/);

  // Utan val är det listan, och den egna står kvar.
  assert.deepEqual(await v.varv(await v.koa(UTAN)), klar(3, 3));
  assert.deepEqual([...(await v.bakade(UTAN)).keys()], [...LISTANS, egen.id].sort());
  const filer = await v.filerna('bakad');
  v.krokar.foreLas = async (path) => assert.ok(!path.endsWith('.json'), 'en rörelse som är klar läses inte');
  assert.deepEqual(await v.varv(await v.koa(UTAN, [egen.id]), { utanSpar: true }), klar(1, 1));
  assert.deepEqual([filer.length, await v.filerna('bakad')], [4, filer]);
});

test('två kort ur samma film får var sin nyckel och var sin fil, och paketets spår öppnas inte för dem', async (t) => {
  const v = await varld(t);
  const [tva, tre] = [await v.egen(UTAN, 2), await v.egen(UTAN, 3)];
  assert.deepEqual(await v.varv(await v.koa(UTAN, [tva.id, tre.id]), { utanSpar: true }), klar(2, 2));
  const bakade = await v.bakade(UTAN);
  assert.deepEqual([bakade.get(tva.id)!.kort, bakade.get(tre.id)!.kort], [2, 3]);
  assert.notEqual(bakade.get(tva.id)!.nyckel, bakade.get(tre.id)!.nyckel);
});

test('ett hål utan rörelse startar aldrig en bakning: ett okänt id, en annan dealers rörelse och en vars fil är begärd bort ger samma svar', async (t) => {
  const v = await varld(t);
  const [annans, borta] = [await v.egen(ANNAN, 2), await v.egen(UTAN, 3)];
  await v.iStudion((tx) => begarRadering(tx, { ids: [borta.filId] }));
  v.krokar.foreLas = async (path) => assert.ok(!path.endsWith('.json'), 'ingen egen fil läses');
  for (const [vad, id] of [['okänt', nyttId(799)], ['en annan dealers', annans.id], ['begärd bort', borta.id]] as const) {
    // Listans valda görs inte heller: uppgiften är fel, och inget är skrivet.
    assert.deepEqual(await v.varv(await v.koa(UTAN, [LISTANS[0], id])), ['failed', 'okant', null], vad);
  }
  assert.deepEqual([(await v.bakade(UTAN)).size, await v.filerna('bakad')], [0, []]);
});

test('en egen fil som är trasig, för stor eller borta räknas som en som inte gick, och de andra blir klara', async (t) => {
  type Varld = Awaited<ReturnType<typeof varld>>;
  const filen = async (v: Varld): Promise<string> => v.innehall((await v.filerna('egen'))[0]!.path);
  for (const [vad, forstor] of [
    ['en annan form', async (v: Varld, id: string) => v.bytFil(id, await v.laggUpp(761, 'rorelser', Buffer.from('{"form":1,"rorelse":{}}'), 'application/json', null))],
    ['för stor', async (v: Varld, id: string) => {
      await v.bytFil(id, await v.laggUpp(762, 'rorelser', Buffer.from('{}'), 'application/json', null, STORSTA_EGENFIL + 1));
      v.krokar.foreLas = async (path) => assert.ok(!path.endsWith('.json'), 'en för stor fil hämtas aldrig');
    }],
    ['ett annat innehåll än radens', async (v: Varld) => writeFile(await filen(v), '{}')],
    ['ingen fil i lagret', async (v: Varld) => rm(await filen(v))],
  ] as const) {
    await t.test(vad, async (t) => {
      const v = await varld(t);
      const { id } = await v.egen(UTAN, 2);
      await forstor(v, id);
      assert.deepEqual(await v.varv(await v.koa(UTAN, [LISTANS[0], id])), klar(1, 2, 1));
      assert.deepEqual([...(await v.bakade(UTAN)).keys()], [LISTANS[0]]);
      assert.deepEqual((await v.varv(await v.koa(UTAN, [id]), { utanSpar: true })).slice(0, 2), ['failed', 'underlag']);
    });
  }
});

test('ett ja som tas tillbaka när den egna filen läses stoppar jobbet före den bakade filen', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const { id } = await v.egen(MED, 2);
  const egna = (await v.filerna('egen'))[0]!.path;
  const jobbId = await v.koa(MED, [LISTANS[0], id]);
  v.krokar.foreLas = async (path) => {
    if (path === egna) await v.admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [A.id]);
  };
  assert.deepEqual((await v.varv(jobbId)).slice(0, 2), ['failed', 'samtycke']);
  assert.deepEqual([[...(await v.bakade(MED)).keys()], (await v.filerna('bakad')).length], [[LISTANS[0]], 1]);
});

/** Hela raderingen av personen, med det riktiga jobbet. Svaret är jobbets läge. */
async function radera(v: Awaited<ReturnType<typeof varld>>): Promise<unknown> {
  const jobbId = await borjaRaderingen(v.studio, A.id, A.namn);
  let lage: unknown = 'queued';
  for (let varv = 0; varv < 5 && lage === 'queued'; varv++) [lage] = await v.varv(jobbId, { typ: 'radera-person' });
  return lage;
}

test('personens radering tar både den egna rörelsens fil och den bakade', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  const { id } = await v.egen(MED, 2);
  assert.deepEqual(await v.varv(await v.koa(MED, [id]), { utanSpar: true }), klar(1, 1));
  const filer = [...(await v.filerna('egen')), ...(await v.filerna('bakad'))];
  assert.deepEqual(filer.map(({ person, path }) => [person, existsSync(v.innehall(path))]), [[A.id, true], [A.id, true]]);

  assert.deepEqual([await radera(v), filer.map(({ path }) => existsSync(v.innehall(path)))], ['succeeded', [false, false]]);
});

test('blir personens radering klar medan den egna filen läggs upp ligger ingen fil kvar', async (t) => {
  grinden(t)(true);
  const v = await varld(t);
  let lage: unknown;
  v.krokar.foreSpara = async () => {
    v.krokar.foreSpara = async () => {};
    lage = await radera(v);
  };
  await assert.rejects(v.egen(MED, 2), (fel) => fel instanceof FilFel && fel.kod === 'saknas');
  const filer = await v.filerna('egen');
  assert.deepEqual([lage, filer.map(({ path }) => existsSync(v.innehall(path)))], ['succeeded', [false]]);
});
