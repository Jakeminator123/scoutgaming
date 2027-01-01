// Startinnehållet hela vägen till tre låsta scener: rum med bilder som görs här, och en mapp med en påhittad docka och en bakad
// fil per rad i dockans första rader. Den riktiga dockan och paketet finns bara på ledarens dator, och proven läser dem aldrig.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { type TestContext, test } from 'node:test';
import { databasensNamn, type Databaspool, transaktion } from '@scout/grund-databas';
import { begarRadering, FilFel } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { type Rum, RUMMEN, UTAN_BILD } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MAPPFIL } from '@scout/innehall-dockor/mapp';
import { type Bakhuvud, bakningUr, packaBakning, type Stallning } from '@scout/innehall-rigg/bakfil';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA, KRAVDA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { uppgifter } from '@scout/innehall-rorelsescheman/kontroll';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { frysDocka, lasPublikScen, lasScenunderlag, lasScenval } from '@scout/innehall-scener/lagring';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { skrivBordsfil } from '../prov/bordsfil.ts';
import { DEALERN } from './startinnehall/dealern.ts';
import { bordMedFil, SKO, SLASK } from './startinnehall/bord.ts';
import { DOCKAN, DOCKSCENER, SCHEMAT } from './startinnehall/dockscener.ts';
import { InteILagret, skapaLaslager } from './startinnehall/lagret.ts';
import { laggInIDatabasen, laggInStartinnehall } from './startinnehall.ts';

// Rummen och dockan ------------------------------------------------------------------------------------------------------

const avtryck = (fil: Uint8Array): string => createHash('sha256').update(fil).digest('hex');

/** De tre rummen som scenerna visar, med var sin ritad bild. Bara den första är bredare än telefonens. */
const RUM = await Promise.all((['takvaning', 'brasrum', 'akvarium'] as const).map(async (id, nr) => {
  const bredd = nr === 0 ? 2100 : 64;
  const bild = await sharp({ create: { width: bredd, height: bredd / 2, channels: 3, background: { r: 60 * nr, g: 90, b: 120 } } }).png().toBuffer();
  const rum: Rum = { ...RUMMEN.find((ett) => ett.id === id)!, fil: `${id}.png`, sha256: avtryck(bild) };
  return { rum, bild };
}));

const KOD = 'prov-1';
const UPPGIFTER = {
  form: 1, basdocka: KVITTO.basdocka, kallhojdMm: 1750,
  rad: { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: KOD },
};

/** En hel men tom GLB. Kommandot läser bara att filen är hel, för hur dockan ser ut avgör den som tittar på henne. */
const GLB = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(12)]);
GLB.writeUInt32LE(2, 4);
GLB.writeUInt32LE(GLB.length, 8);

const STILLA: Stallning = { leder: { Hips: { vridning: [0, 0, 0, 1] } }, kort: null, former: {} };
const HANDBYTE = 7;

/** Den bakade filen till en rad, med en extra ruta mellan de två första som bakningen gör vid behov. */
function bakad({ handling, mal, fran, till, rutor }: Schemarad, andrat: Partial<Bakhuvud> = {}): Promise<Uint8Array> {
  const tider = [0, 0.5, ...Array.from({ length: rutor - 1 }, (_, ruta) => ruta + 1)];
  const huvud = {
    nyckel: 'prov', handling, plats: null, hand: null, kort: null, riktning: null, ...mal, fran, till, bilderPerSekund: LISTA.bilderPerSekund,
    landning: null, handbyte: handling === 'ge-kort' ? HANDBYTE : null, docka: KVITTO.basdocka, lage: 'docka', kodversion: KOD, tider, ...andrat,
  } as Bakhuvud;
  return packaBakning(bakningUr(huvud, huvud.tider.map(() => STILLA)));
}
const BAKADE = await Promise.all(FORSTA_RADERNA.map((rad) => bakad(rad)));
/** Namnen säger inget om innehållet. De får aldrig synas i ett svar. */
const DOCKMAPPEN: Readonly<Record<string, Uint8Array | string>> = {
  'provdockan.glb': GLB, [MAPPFIL]: JSON.stringify(UPPGIFTER), ...Object.fromEntries(BAKADE.map((fil, nr) => [`provfil-${nr}.bakad`, fil])),
};

async function skrivMapp(mapp: string, filer: Readonly<Record<string, Uint8Array | string | null>>): Promise<string> {
  await mkdir(mapp, { recursive: true });
  for (const [namn, innehall] of Object.entries(filer)) if (innehall !== null) await writeFile(join(mapp, namn), innehall);
  return mapp;
}

/** Varje rad i studion, också i tabeller som startinnehållet aldrig ska röra. */
async function raderna(pool: Databaspool): Promise<Record<string, unknown[]>> {
  const svar: Record<string, unknown[]> = {};
  const { rows: tabeller } = await pool.query<{ namn: string }>(`SELECT tablename AS namn FROM pg_tables WHERE schemaname = 'studio'`);
  for (const { namn } of tabeller) {
    svar[namn] = (await pool.query<{ rad: unknown }>(`SELECT to_jsonb(r) AS rad FROM studio.${namn} r ORDER BY to_jsonb(r)::text`)).rows.map(({ rad }) => rad);
  }
  return svar;
}

/** Sökväg och avtryck för varje fil i mappen. En mapp som inte finns har inga. */
async function filerna(mapp: string): Promise<string[][]> {
  const poster = await readdir(mapp, { recursive: true, withFileTypes: true }).catch(() => []);
  const sokvagar = poster.filter((post) => post.isFile()).map((post) => join(post.parentPath, post.name)).sort();
  return Promise.all(sokvagar.map(async (fil) => [relative(mapp, fil).replaceAll('\\', '/'), avtryck(await readFile(fil))]));
}

type Databas = Pick<Awaited<ReturnType<typeof nyPglite>>, 'pool' | 'som'>;

/** En databas där bara kontot finns, rummens bilder och dockan i var sin mapp, och en tom mapp som lager. */
async function start(t: TestContext, databas?: Databas) {
  const { pool, som } = databas ?? await nyPglite(t);
  await laggInFixtur(pool);
  const mapp = await mkdtemp(join(tmpdir(), 'scout-startdocka-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const bilder = await skrivMapp(join(mapp, 'bilder'), Object.fromEntries(RUM.map(({ rum, bild }) => [rum.fil, bild])));
  const docka = await skrivMapp(join(mapp, 'docka'), DOCKMAPPEN);
  const filer = join(mapp, 'filer');
  const studio = som('studio');
  const val = { pool: studio, skapadAv: ID.konton.scout, bilder, docka, godkann: true, rum: RUM.map(({ rum }) => rum) };
  return {
    pool, som, studio, mapp, docka, filer, val,
    kor: (andrat: Partial<Omit<typeof val, 'docka'> & { docka: string | null; bord: string }> = {}) => laggInStartinnehall({ ...val, klient: skapaLokalKlient(filer), ...andrat }),
    allt: async () => ({ rader: await raderna(pool), filer: await filerna(filer) }),
  };
}

const rummen = (svar: string): string[] => [
  ...RUM.map(({ rum }) => `${rum.namn}: ${svar}`), ...UTAN_BILD.map(({ namn, skal }) => `${namn}: saknas, ${skal}`),
];
const scenerna = (svar: string): string[] => DOCKSCENER.map(({ namn }) => `Scenen ${namn}: ${svar}`);
const dockan = (dockans: string, godkannandet: string, inlagda = 'inlagda', inlagt = 'inlagt'): string[] =>
  [`Rörelserna: ${inlagda}`, `Rörelseschemat: ${inlagt}`, `Dockan: ${dockans}`, `Dockans rörelser: ${inlagda}`, `Dockans godkännande: ${godkannandet}`];
const FANNS = dockan('fanns redan', 'fanns redan', 'fanns redan', 'fanns redan');
/** Raderna från och med rummen. Före dem kommer det som inte har några filer. */
const medFiler = (rader: readonly string[]): readonly string[] => rader.slice(rader.indexOf(rader.find((rad) => rad.startsWith(`${RUM[0]!.rum.namn}: `))!));

// Kärnan -----------------------------------------------------------------------------------------------------------------

type Last = {
  handling: string; plats: number | null; hand: number | null; kort: number | null; fran: string; till: string; bakad: boolean; handbyte: number | null;
};
/** Schemats rader så som scenen pekar på dem, med rörelsens egna ankare och version, och om scenens bakning har rörelsen. */
const lastaRader = async (pool: Databaspool, sceneId: string): Promise<Last[]> => (await pool.query<Last>(
  `SELECT i.action AS handling, i.seat AS plats, i.hand, i.card AS kort, v.handover_frame AS handbyte,
     v.start_anchor || ' ' || v.start_anchor_version AS fran, v.end_anchor || ' ' || v.end_anchor_version AS till,
     EXISTS (SELECT FROM studio.motion_bakes b JOIN studio.assets a ON a.id = b.asset_id WHERE b.dealer_id = s.dealer_id
       AND b.dealer_version = s.dealer_version AND b.bake_version = s.bake_version AND b.motion_id = i.motion_id
       AND b.motion_version = i.motion_version AND a.store = 'public' AND a.kind = 'rorelser') AS bakad
   FROM studio.scene_versions s
   JOIN studio.motion_schedule_items i ON i.schedule_id = s.schedule_id AND i.schedule_version = s.schedule_version
   JOIN studio.motion_versions v ON v.motion_id = i.motion_id AND v.version = i.motion_version
   WHERE s.scene_id = $1 AND s.version = 1 AND i.choice = 'forval' ORDER BY i.position`, [sceneId],
)).rows;

test('en ny databas får tre låsta scener med samma docka men olika rum och filt, och en körning till ändrar inget', async (t) => {
  const databas = await nyProvdatabas(t);
  // En anslutning, som kommandot har. Behöver ett steg två hänger provet.
  const { pool, som, kor, allt, filer } = await start(t, { pool: databas.admin, som: (roll) => databas.som(roll, { max: 1 }) });
  assert.deepEqual(medFiler(await kor()), [...rummen('inlagd'), ...dockan('inlagd', 'inlagt'), ...scenerna('inlagd')]);

  const webb = som('webb');
  const visade = [];
  for (const { sceneId, namn } of DOCKSCENER) {
    const underlag = await transaktion(webb, (tx) => lasScenunderlag(tx, sceneId, 1, null));
    const { godkand, brister, rattighet } = provaScen(underlag, { handlingar: [...KRAVDA], tider: { insatsMs: 20_000, beslutMs: 15_000, ...BORDETS_TIDER } });
    assert.deepEqual([godkand, brister, rattighet], [true, [], 'unclear'], namn);
    const scen = await lasPublikScen(webb, sceneId, 1, ({ store, path }) => (store === 'public' ? `/${path}` : null));
    assert.ok(scen?.dealer.slag === 'docka' && scen.bakgrund.slag === 'rum');
    visade.push({ dealer: scen.dealer, filt: scen.bord.filt, bild: scen.bakgrund.bild });
  }
  const [forsta] = visade;
  assert.deepEqual([forsta!.dealer.docka, forsta!.dealer.version, forsta!.dealer.fil.split('.').at(-1)], [DEALERN.id, 1, 'glb']);
  for (const { dealer } of visade) assert.deepEqual(dealer, forsta!.dealer, 'samma docka');
  assert.deepEqual(visade.map(({ filt }) => filt), ['casinogron', 'vinrod', 'nattbla'].map((id) => BORDEN.find((bord) => bord.id === id)!.filt));
  assert.equal(new Set(visade.map(({ bild }) => bild)).size, 3);

  // Varje fil som en låst scen pekar på ligger i lagret, hel.
  const lagret = new Map((await filerna(filer)).map(([sokvag, summa]) => [sokvag, summa]));
  const { rows: pekade } = await pool.query<{ path: string; sha256: string }>(
    'SELECT DISTINCT path, sha256 FROM studio.scene_files WHERE scene_id = ANY ($1::uuid[])', [DOCKSCENER.map(({ sceneId }) => sceneId)]);
  // Varje rörelse, dockan, och rummens tre bilder med den enas telefonbild.
  assert.equal(pekade.length, FORSTA_RADERNA.length + 1 + 4);
  for (const { path, sha256 } of pekade) assert.equal(lagret.get(`public/${path}`), sha256, path);

  const fore = await allt();
  assert.deepEqual(medFiler(await kor()), [...rummen('fanns redan'), ...FANNS, ...scenerna('fanns redan')]);
  assert.deepEqual(await allt(), fore);
  // Utan mapparna är svaret detsamma om det som redan är inne.
  assert.deepEqual(medFiler(await kor({ docka: null, godkann: false })), [...rummen('fanns redan'), 'Dockan: fanns redan', ...scenerna('fanns redan')]);
  assert.deepEqual(await allt(), fore);

  // Varje kort i de låsta raderna, till varje plats och till dealern: från vilan till skon, ut och tillbaka, och hem.
  const korten = uppgifter(STANDARD_1).filter(({ handling }) => handling === 'ge-kort').map(({ mal }) => [mal.plats ?? null, mal.hand ?? null, mal.kort ?? null]);
  assert.deepEqual([...new Set(korten.map(([plats]) => plats))].sort(), [1, 2, 3, 4, 5, 6, 7, null]);
  for (const { sceneId, namn } of DOCKSCENER) {
    const rader = await lastaRader(pool, sceneId);
    assert.deepEqual(rader.filter((rad) => !rad.bakad), [], `${namn}: allt är bakat`);
    const vilan = rader.find((rad) => rad.handling === 'vila');
    assert.ok(vilan && vilan.fran === vilan.till, namn);
    for (const [plats, hand, kort] of korten) {
      const vad = `${namn}, plats ${plats}, kort ${kort}`;
      const giv = rader.find((rad) => rad.handling === 'ge-kort' && rad.plats === plats && rad.hand === hand && rad.kort === kort);
      assert.ok(giv, vad);
      assert.equal(giv.handbyte, HANDBYTE, 'handbytet kommer ur den bakade filen');
      const till = rader.find((rad) => rad.handling === 'till-skon' && rad.fran === vilan.till && rad.till === giv.fran);
      const hem = rader.find((rad) => rad.handling === 'fran-skon' && rad.fran === giv.till && rad.till === vilan.fran);
      assert.ok(till, `${vad}: vägen till skon`);
      assert.ok(hem, `${vad}: vägen hem`);
      // Nästa kort börjar där det här slutar.
      assert.equal(giv.fran, giv.till, vad);
    }
  }
});

// Dockan och hennes mapp ---------------------------------------------------------------------------------------------------

test('utan --godkann-dockan väntar scenerna, och med den godkänns dockan i kontots namn', async (t) => {
  const { pool, kor, allt } = await start(t);
  const vantar = 'väntar, kommandot kördes utan --godkann-dockan';
  assert.deepEqual(medFiler(await kor({ godkann: false })), [...rummen('inlagd'), ...dockan('inlagd', vantar), ...scenerna('väntar, dockan är inte klar')]);
  const fore = await allt();
  assert.deepEqual(medFiler(await kor({ docka: null, godkann: false })).slice(-4), [
    'Dockan: väntar, den är inte inlagd och godkänd', ...scenerna('väntar, dockan är inte klar'),
  ]);
  assert.deepEqual(await allt(), fore);
  assert.deepEqual(medFiler(await kor()), [...rummen('fanns redan'), ...FANNS.slice(0, -1), 'Dockans godkännande: inlagt', ...scenerna('inlagd')]);
  const { rows } = await pool.query('SELECT review, reviewed_by FROM studio.dealer_versions WHERE dealer_id = $1', [DEALERN.id]);
  assert.deepEqual(rows, [{ review: 'approved', reviewed_by: ID.konton.scout }]);
});

test('utan --docka läggs varken rörelser, schema eller docka in', async (t) => {
  const { pool, kor } = await start(t);
  const deras = async () => {
    const { motions, motion_versions, motion_schedules, motion_schedule_items, dealer_versions, motion_bakes } = await raderna(pool);
    return { motions, motion_versions, motion_schedules, motion_schedule_items, dealer_versions, motion_bakes };
  };
  const fore = await deras();
  assert.deepEqual(medFiler(await kor({ docka: null, godkann: false })), [
    ...rummen('inlagd'), 'Dockan: väntar, den är inte inlagd och godkänd', ...scenerna('väntar, dockan är inte klar'),
  ]);
  assert.deepEqual(await deras(), fore);
});

test('ett fel i dockans mapp stoppar allt innan något är skrivet, och meningen bär varken filnamn eller sökväg', async (t) => {
  const { mapp, kor, allt } = await start(t);
  const fore = await allt();
  const [rad, annan] = FORSTA_RADERNA as unknown as [Schemarad, Schemarad];
  const med = (andrat: Record<string, Uint8Array | string | null>) => ({ ...DOCKMAPPEN, ...andrat });
  const forsta = async (andrat: Partial<Bakhuvud>) => med({ 'provfil-0.bakad': await bakad(rad, andrat) });
  const uppgifterna = (andrat: object) => med({ [MAPPFIL]: JSON.stringify({ ...UPPGIFTER, ...andrat }) });
  const [saknar, hor] = [/^Mappen med dockan har ingen fil som stämmer med rörelsen /, /^En bakad fil hör inte till dockan i mappen/];
  const fall: Readonly<Record<string, readonly [RegExp, Record<string, Uint8Array | string | null>]>> = {
    'en rad utan fil': [saknar, med({ 'provfil-0.bakad': null })],
    'en fil för mycket': [/^Mappen har en bakad fil som inte är någon av dockans rörelser/, med({ 'provfil-extra.bakad': await bakad({ ...rad, handling: 'peka' }) })],
    'samma rörelse två gånger': [/är samma rörelse/, med({ 'provfil-extra.bakad': BAKADE[0]! })],
    'en ruta för lite': [saknar, med({ 'provfil-0.bakad': await bakad({ ...rad, rutor: rad.rutor - 1 }) })],
    'en ruta som fattas mitt i': [saknar, await forsta({ tider: [0, 0.5, ...Array.from({ length: rad.rutor - 2 }, (_, ruta) => ruta + 2)] })],
    'rätt antal rutor, men en hoppas över': [saknar, await forsta({ tider: [0, 0.5, ...Array.from({ length: rad.rutor - 1 }, (_, ruta) => ruta + 2)] })],
    'ett första ankare av en annan version': [saknar, await forsta({ fran: { ...rad.fran, version: 'en annan' } })],
    'ett sista ankare av en annan version': [saknar, await forsta({ till: { ...rad.till, version: 'en annan' } })],
    'ett annat mål': [saknar, await forsta({ kort: 99 })],
    'en annan basdocka i en fil': [hor, await forsta({ docka: 'f'.repeat(64) })],
    'en persons docka': [hor, await forsta({ lage: 'person' })],
    'en annan kodversion': [hor, await forsta({ kodversion: 'prov-2' })],
    'en annan takt': [hor, await forsta({ bilderPerSekund: LISTA.bilderPerSekund + 1 })],
    'en annan basdocka i uppgifterna': [/^Mappen är gjord med en annan docka/, uppgifterna({ basdocka: 'f'.repeat(64) })],
    'fel form på uppgifterna': [/^Mappen saknar uppgifterna om dockan/, uppgifterna({ form: 2 })],
    'inga uppgifter': [/^Mappen saknar uppgifterna om dockan/, med({ [MAPPFIL]: null })],
    'en avklippt bakad fil': [/^En bakad fil i mappen med dockan är trasig/, med({ 'provfil-1.bakad': (await bakad(annan)).subarray(0, -20) })],
    'en avklippt 3D-fil': [/^3D-filen i mappen med dockan är trasig/, med({ 'provdockan.glb': GLB.subarray(0, -1) })],
    'ingen 3D-fil': [/ska ha precis en 3D-fil/, med({ 'provdockan.glb': null })],
    'två 3D-filer': [/ska ha precis en 3D-fil/, med({ 'provdockan-2.GLB': GLB })],
  };
  const nekas = async (vad: string, mening: RegExp, docka: string) => assert.rejects(kor({ docka }), (fel: Error) => {
    assert.equal(fel.name, 'Stopp', `${vad}: ${fel.message}`);
    assert.match(fel.message, mening, vad);
    assert.doesNotMatch(fel.message, /prov(?:fil|dockan)|[\\]|\.(?:glb|bakad|json)/i, vad);
    assert.ok(!fel.message.includes(basename(mapp)), vad);
    return true;
  });
  for (const [nr, [vad, [mening, filer]]] of Object.entries(fall).entries()) {
    await nekas(vad, mening, await skrivMapp(join(mapp, `fel-${nr}`), filer));
  }
  await nekas('ingen mapp', /^Mappen efter --docka finns inte/, join(mapp, 'finns-inte'));
  assert.deepEqual(await allt(), fore);
});

test('en bakad fil som är gjord om stoppar kommandot, och en borttagen fil får dockan att vänta', async (t) => {
  const { studio, mapp, kor, allt } = await start(t);
  await kor({ godkann: false });
  const fore = await allt();
  // Samma rörelse och samma rutor, men en annan fil. En låst scen får aldrig en annan bakning än den hade.
  const omgjord = await skrivMapp(join(mapp, 'omgjord'), { ...DOCKMAPPEN, 'provfil-0.bakad': await bakad(FORSTA_RADERNA[0]!, { nyckel: 'prov-2' }) });
  await assert.rejects(kor({ docka: omgjord }), { name: 'Stopp', message: 'Dockans rörelser: finns redan med annat innehåll. Det ändrades inte.' });
  assert.deepEqual((await allt()).rader, fore.rader);

  const bakningen = fore.rader['motion_bakes']!.find((rad) => (rad as { dealer_id: string }).dealer_id === DEALERN.id) as { asset_id: string };
  await transaktion(studio, (tx) => begarRadering(tx, { ids: [bakningen.asset_id] }));
  assert.deepEqual(medFiler(await kor()), [
    ...rummen('fanns redan'), ...FANNS.slice(0, 2), 'Dockan: väntar, en av filerna är borttagen', ...scenerna('väntar, dockan är inte klar'),
  ]);
});

// Bordets 3D-fil --------------------------------------------------------------------------------------------------------------

const borden = (svar: string): string[] => BORDEN.map(({ namn }) => `Bordet ${namn} med 3D-fil: ${svar}`);
/** Scenernas rader när bordets fil är med: först versionen utan fil, sedan den med. */
const bada = (utan: string, med: string): string[] =>
  DOCKSCENER.flatMap(({ namn }) => [`Scenen ${namn}: ${utan}`, `Scenen ${namn} med bordets 3D-fil: ${med}`]);
const publik = ({ store, path }: { store: string; path: string }): string | null => (store === 'public' ? `/${path}` : null);
/** Den låsta versionens hela rad. */
const versionen = async (pool: Databaspool, version: number) =>
  (await pool.query('SELECT to_jsonb(s) AS rad FROM studio.scene_versions s WHERE version = $1 AND scene_id = ANY ($2::uuid[]) ORDER BY scene_id',
    [version, DOCKSCENER.map(({ sceneId }) => sceneId)])).rows;

test('med --bord får scenerna som redan är låsta en version till med bordets fil, och den första står orörd', async (t) => {
  const { pool, som, kor, allt, mapp, filer } = await start(t);
  await kor();
  const [forsta, borden1] = [await versionen(pool, 1), (await raderna(pool))['table_designs']!];
  const glb = await skrivBordsfil();
  const bord = await skrivMapp(join(mapp, 'bord'), { 'bord.glb': glb });

  assert.deepEqual(medFiler(await kor({ bord })), [...rummen('fanns redan'), ...borden('inlagt'), ...FANNS, ...bada('fanns redan', 'inlagd')]);
  assert.deepEqual(await versionen(pool, 1), forsta, 'den låsta versionen är orörd');
  const efter = (await raderna(pool))['table_designs']!.map((rad) => JSON.stringify(rad));
  assert.deepEqual(borden1.filter((rad) => !efter.includes(JSON.stringify(rad))), [], 'borden utan fil är orörda');

  // Ett nytt spel får den senaste versionen, och den visar filen i samma färger som förut.
  const webb = som('webb');
  const valen = await lasScenval(webb, DOCKSCENER.map(({ sceneId }) => sceneId), () => null);
  assert.deepEqual(valen.map(({ version }) => version), [2, 2, 2]);
  for (const { sceneId, namn } of DOCKSCENER) {
    const [gammal, ny] = [await lasPublikScen(webb, sceneId, 1, publik), await lasPublikScen(webb, sceneId, 2, publik)];
    assert.equal(gammal!.filer.bord, null, namn);
    assert.deepEqual(await readFile(join(filer, 'public', ny!.filer.bord!)), Buffer.from(glb), namn);
    assert.deepEqual([ny!.bord.filt, ny!.bord.tryck, ny!.bakgrund, ny!.dealer], [gammal!.bord.filt, gammal!.bord.tryck, gammal!.bakgrund, gammal!.dealer], namn);
    const underlag = await transaktion(webb, (tx) => lasScenunderlag(tx, sceneId, 2, null));
    assert.deepEqual(provaScen(underlag, { handlingar: [...KRAVDA], tider: { insatsMs: 20_000, beslutMs: 15_000, ...BORDETS_TIDER } }).brister, [], namn);
  }

  const fore = await allt();
  // Filen själv går lika bra som mappen.
  assert.deepEqual(medFiler(await kor({ bord: join(bord, 'bord.glb') })), [...rummen('fanns redan'), ...borden('fanns redan'), ...FANNS, ...bada('fanns redan', 'fanns redan')]);
  assert.deepEqual(medFiler(await kor()), [...rummen('fanns redan'), ...FANNS, ...scenerna('fanns redan')]);
  assert.deepEqual(await allt(), fore);

  // En annan fil ger fyra nya bord. Scenerna som redan har en version med den förra ändras inte.
  const annan = await skrivMapp(join(mapp, 'annat-bord'), { 'bord.glb': await skrivBordsfil({ namn: 'annat' }) });
  assert.deepEqual(medFiler(await kor({ bord: annan })), [
    ...rummen('fanns redan'), ...borden('inlagt'), ...FANNS, ...bada('fanns redan', 'inte inlagd, scenen har redan en annan version 2'),
  ]);
  assert.deepEqual((await raderna(pool))['scene_versions'], fore.rader['scene_versions']);
});

test('har studion redan lagt ut en egen version av en scen står den kvar, och de andra får bordets fil', async (t) => {
  const { pool, studio, kor, mapp } = await start(t);
  await kor();
  const [takvaningen, brasrummet] = [DOCKSCENER[0]!, DOCKSCENER[1]!];
  await transaktion(studio, (tx) => frysDocka(tx, {
    sceneId: takvaningen.sceneId, version: 2, bord: brasrummet.bord, bakgrund: takvaningen.bakgrund, sko: SKO.id, slask: SLASK.id, stol: null,
    stillbild: null, skapadAv: ID.konton.scout, dealer: DOCKAN, schema: SCHEMAT,
  }));
  const bord = await skrivMapp(join(mapp, 'bord'), { 'bord.glb': await skrivBordsfil() });
  // Dockan är redan inlagd och godkänd, så hennes mapp behövs inte en gång till.
  const svar = await kor({ bord, docka: null, godkann: false });
  assert.deepEqual(svar.filter((rad) => rad.includes('med bordets 3D-fil')).map((rad) => rad.split(': ')[1]),
    ['inte inlagd, scenen har redan en annan version 2', 'inlagd', 'inlagd']);
  const { rows } = await pool.query('SELECT version, table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 ORDER BY version', [takvaningen.sceneId]);
  assert.deepEqual(rows.map((rad) => ({ ...rad })), [{ version: 1, bord: takvaningen.bord }, { version: 2, bord: brasrummet.bord }]);
});

test('en bordsfil som inte duger stoppar allt innan något är skrivet, och meningen bär inget ur filen', async (t) => {
  const { kor, allt, mapp } = await start(t);
  const fore = await allt();
  const hel = await skrivBordsfil();
  const fall: Readonly<Record<string, readonly [RegExp, Record<string, Uint8Array>]>> = {
    'ingen bord.glb': [/finns inte eller går inte att läsa/, { 'hemligt.glb': hel }],
    'en avklippt fil': [/är trasig/, { 'bord.glb': hel.subarray(0, -40) }],
    'något annat än en 3D-fil': [/är trasig/, { 'bord.glb': Buffer.from('hemligt') }],
    'filten på fel höjd': [/stämmer inte med bordets mått/, { 'bord.glb': await skrivBordsfil({ hojd: 0.01 }) }],
    'ett okänt material': [/stämmer inte med bordets mått/, { 'bord.glb': await skrivBordsfil({ material: 'hemligt' }) }],
    'över 1,5 MB': [/är för stor/, { 'bord.glb': Buffer.concat([hel, Buffer.alloc(1_500_000)]) }],
  };
  for (const [nr, [vad, [mening, innehall]]] of Object.entries(fall).entries()) {
    const bord = await skrivMapp(join(mapp, `bord-${nr}`), innehall);
    await assert.rejects(kor({ bord }), (fel: Error) => {
      assert.equal(fel.name, 'Stopp', `${vad}: ${fel.message}`);
      assert.match(fel.message, mening, vad);
      assert.ok(!fel.message.includes('hemligt') && !fel.message.includes(basename(mapp)), vad);
      return true;
    });
  }
  assert.deepEqual(await allt(), fore);
});

test('med --lager läggs bordets fil in först när den ligger i lagret, och en borttagen fil kommer inte tillbaka', async (t) => {
  const hemma = await start(t);
  const bord = await skrivMapp(join(hemma.mapp, 'bord'), { 'bord.glb': await skrivBordsfil() });
  await hemma.kor({ bord });
  const uppladdat = new Map(await Promise.all((await filerna(join(hemma.filer, 'public'))).map(
    async ([sokvag]) => [sokvag!, await readFile(join(hemma.filer, 'public', sokvag!))] as const)));
  const bordsfil = [...uppladdat.keys()].find((sokvag) => sokvag.startsWith('bord/'))!;

  const { pool, val, filer } = await start(t);
  const lagret = new Map<string, Uint8Array>(uppladdat);
  const mal = { vard: 'databas.example', databas: await databasensNamn(pool) };
  const kor = async () => medFiler(await laggInIDatabasen({ ...val, mal, bord, lager: skapaLaslager(VARD, natet(lagret).hamta) }));
  for (const innehall of [null, Buffer.from('en annan fil')]) {
    if (innehall === null) lagret.delete(bordsfil);
    else lagret.set(bordsfil, innehall);
    const svar = await kor();
    assert.ok(svar.includes('Bordets 3D-fil: väntar, den finns inte i lagret än'));
    assert.ok(!svar.some((rad) => rad.includes('med bordets 3D-fil')), 'ingen scen låses med den');
    assert.equal((await pool.query('SELECT FROM studio.assets WHERE path = $1', [bordsfil])).rows.length, 0);
  }
  lagret.set(bordsfil, uppladdat.get(bordsfil)!);
  assert.deepEqual(await kor(), [...rummen('fanns redan'), ...borden('inlagt'), ...FANNS, ...bada('fanns redan', 'inlagd')]);
  assert.deepEqual(lagret, uppladdat, 'lagret är orört');
  assert.deepEqual(await filerna(filer), [], 'ingen fil är skriven på datorn');
  // Samma fil ger samma id:n hemma och i den andra databasen, så det som laddades upp är det som raderna pekar på.
  const fil = bordsfil.split('/')[1]!;
  const { rows } = await pool.query<{ id: string }>('SELECT id FROM studio.table_designs WHERE asset_id = $1 ORDER BY id', [fil]);
  assert.deepEqual(rows.map(({ id }) => id), BORDEN.map(({ id }) => bordMedFil(id, fil)).sort());

});

test('en bordsfil som är borttagen kommer inte tillbaka, och resten läggs in', async (t) => {
  const { pool, studio, kor, mapp } = await start(t);
  const bord = await skrivMapp(join(mapp, 'bord'), { 'bord.glb': await skrivBordsfil() });
  // Utan docka låses ingen scen med filen, och då går den att ta bort.
  const svaret = { bord, docka: null, godkann: false };
  assert.deepEqual(medFiler(await kor(svaret)).slice(0, -4), [...rummen('inlagd'), ...borden('inlagt')]);
  const { rows } = await pool.query<{ id: string }>("SELECT DISTINCT asset_id AS id FROM studio.table_designs WHERE label = 'Grafit' AND asset_id IS NOT NULL");
  await transaktion(studio, (tx) => begarRadering(tx, { ids: rows.map(({ id }) => id) }));
  const fore = await raderna(pool);
  assert.deepEqual(medFiler(await kor(svaret)).slice(0, -4), [...rummen('fanns redan'), 'Bordets 3D-fil: väntar, den är borttagen']);
  assert.deepEqual(await raderna(pool), fore);
  // Dockan och scenerna läggs in ändå, utan filen.
  assert.deepEqual(medFiler(await kor({ bord })).slice(-3), scenerna('inlagd'));
});

// Molnets lager ------------------------------------------------------------------------------------------------------------

const VARD = 'prov.public.blob.vercel-storage.com';

/** Ett lager i minnet i stället för nätet. Sökvägen är den efter värden. */
function natet(lagret: Map<string, Uint8Array>, status = 404) {
  const fragade: string[] = [];
  const hamta: typeof fetch = async (adress, val) => {
    assert.ok(val?.signal, 'hämtningen har en tidsgräns');
    fragade.push(String(adress));
    const fil = lagret.get(new URL(String(adress)).pathname.slice(1));
    return fil ? new Response(Uint8Array.from(fil)) : new Response('finns inte', { status });
  };
  return { fragade, hamta };
}

test('med --lager får databasen bara rader om filer som finns i lagret, och inget laddas upp', async (t) => {
  // Först på den egna datorn. Filträdet därifrån är det som ledaren laddar upp.
  const hemma = await start(t);
  await hemma.kor({ godkann: false });
  const uppladdat = new Map(await Promise.all((await filerna(join(hemma.filer, 'public'))).map(
    async ([sokvag]) => [sokvag!, await readFile(join(hemma.filer, 'public', sokvag!))] as const)));

  const { pool, val, filer } = await start(t);
  const lagret = new Map(uppladdat);
  const { fragade, hamta } = natet(lagret);
  const mal = { vard: 'databas.example', databas: await databasensNamn(pool) };
  const kor = async () => medFiler(await laggInIDatabasen({ ...val, mal, lager: skapaLaslager(VARD, hamta) }));
  const [dockfil] = [...uppladdat.keys()].filter((sokvag) => sokvag.startsWith('dockor/'));
  const rorelsefil = [...uppladdat.keys()].filter((sokvag) => sokvag.startsWith('rorelser/')).at(-1)!;
  const { rows: [rummet] } = await hemma.pool.query<{ path: string }>(
    'SELECT a.path FROM studio.backgrounds b JOIN studio.assets a ON a.id = b.asset_id WHERE b.id = $1', [DOCKSCENER[1]!.bakgrund]);
  const vantar = [`${RUM[0]!.rum.namn}: inlagd`, `${RUM[1]!.rum.namn}: saknas, bilden finns inte i lagret än`, `${RUM[2]!.rum.namn}: inlagd`];
  const scenernas = DOCKSCENER.map(({ namn }, nr) => `Scenen ${namn}: väntar, ${nr === 1 ? 'rummet är inte inlagt' : 'dockan är inte klar'}`);
  const iDatabasen = async (sokvagar: readonly string[]) =>
    (await pool.query('SELECT path FROM studio.assets WHERE path = ANY ($1::text[])', [sokvagar])).rows;

  // En fil som saknas, och sedan en annan fil på samma plats.
  for (const innehall of [null, Buffer.from('en annan fil')]) {
    for (const sokvag of [rummet!.path, dockfil!]) {
      if (innehall === null) lagret.delete(sokvag);
      else lagret.set(sokvag, innehall);
    }
    const svar = await kor();
    assert.deepEqual(svar.slice(1, 2), vantar.slice(1, 2));
    assert.deepEqual(svar.slice(-4), ['Dockan: väntar, en av filerna finns inte i lagret än', ...scenernas]);
    assert.deepEqual(await iDatabasen([rummet!.path, ...[...uppladdat.keys()].filter((en) => !en.startsWith('bakgrunder/'))]), []);
  }
  for (const sokvag of [rummet!.path, dockfil!]) lagret.set(sokvag, uppladdat.get(sokvag)!);
  // Dockan finns nu, men inte alla hennes rörelser.
  lagret.delete(rorelsefil);
  assert.deepEqual((await kor()).slice(-4), ['Dockan: väntar, en av filerna finns inte i lagret än', ...scenerna('väntar, dockan är inte klar')]);
  assert.deepEqual(await iDatabasen([dockfil!, rorelsefil]), []);

  lagret.set(rorelsefil, uppladdat.get(rorelsefil)!);
  assert.deepEqual((await kor()).slice(-8), [...dockan('inlagd', 'inlagt'), ...scenerna('inlagd')]);
  const fore = await raderna(pool);
  assert.deepEqual(await kor(), [...rummen('fanns redan'), ...FANNS, ...scenerna('fanns redan')]);
  assert.deepEqual(await raderna(pool), fore);
  assert.deepEqual(lagret, uppladdat, 'lagret är orört');
  assert.deepEqual(await filerna(filer), [], 'ingen fil är skriven på datorn');
  assert.ok(fragade.length > 0 && fragade.every((adress) => adress.startsWith(`https://${VARD}/`)));
});

test('klienten för molnets lager läser bara, och ett svar som inte är filen stoppar utan att visa adressen', async () => {
  const val = { nyckel: 'ingen', abortSignal: AbortSignal.timeout(60_000) };
  const sokvag = `bakgrunder/${DEALERN.id}/${'0'.repeat(64)}.webp`;
  const lager = skapaLaslager(VARD, natet(new Map()).hamta);
  assert.equal(await lager.get(sokvag, { ...val, access: 'public' }), null);
  assert.equal(await lager.head(sokvag, val), null);
  await assert.rejects(lager.put(sokvag, new Uint8Array(1), { ...val, access: 'public', contentType: 'image/webp' }), InteILagret);
  await assert.rejects(lager.del(sokvag, val), InteILagret);
  const stopp = (fel: Error): boolean => fel.name === 'Stopp' && !fel.message.includes(VARD) && !(fel instanceof FilFel);
  const fel: readonly (typeof fetch)[] = [natet(new Map(), 500).hamta, async () => { throw new TypeError(`fetch failed ${VARD}`); }];
  for (const hamta of fel) await assert.rejects(skapaLaslager(VARD, hamta).get(sokvag, { ...val, access: 'public' }), stopp);
  for (const vard of ['lager.example', '', `${VARD}.example`, `${VARD}/mapp`, 'prov.private.blob.vercel-storage.com']) {
    assert.throws(() => skapaLaslager(vard), { name: 'Stopp', message: 'Värden efter --lager är inte ett publikt lager.' }, vard);
  }
});
