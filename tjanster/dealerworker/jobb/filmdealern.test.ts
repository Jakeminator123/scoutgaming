// Dockan som filmdealer: filmmappen in i databasen, godkännandet, den låsta scenen och läsningen av klippen. Filmerna är
// påhittade bytes, för databasen spelar dem aldrig. Den som filmar på riktigt prövas i prov/klick/startat/film.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { type TestContext, test } from 'node:test';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering, registreraFil } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { MATT } from '@scout/innehall-bord/matt';
import { skapaDealer } from '@scout/innehall-dockor/lagring';
import { MAPPFIL } from '@scout/innehall-dockor/mapp';
import type { Filmklipp, Kortspar } from '@scout/innehall-filmklipp/format';
import { godkannFilmdealerversion, lasFilmdealrarnasKlipp, sparaFilmdealerversion } from '@scout/innehall-filmklipp/lagring';
import { bakningUr, packaBakning } from '@scout/innehall-rigg/bakfil';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { frysFilm, lasPublikScen, lasScenunderlag, skapaScen } from '@scout/innehall-scener/lagring';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { SKO, SLASK } from './startinnehall/bord.ts';
import { lasDockfiler } from './startinnehall/dockan.ts';
import { SCHEMAT } from './startinnehall/dockscener.ts';
import { FILMDEALERN, FILMSCENEN } from './startinnehall/filmdealern.ts';
import { bakgrundsId, fastId } from './startinnehall/id.ts';
import { tillLagerfil } from './startinnehall/lagret.ts';
import { laggInStartinnehall } from './startinnehall.ts';

// Mapparna ---------------------------------------------------------------------------------------------------------------

const avtryck = (fil: Uint8Array | string): string => createHash('sha256').update(fil).digest('hex');

const KOD = 'prov-1';
const GLB = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(12)]);
GLB.writeUInt32LE(2, 4);
GLB.writeUInt32LE(GLB.length, 8);
/** En tom docka som står still i varje rad. */
const DOCKMAPPEN: Readonly<Record<string, Uint8Array | string>> = {
  'provdockan.glb': GLB,
  [MAPPFIL]: JSON.stringify({
    form: 1, basdocka: KVITTO.basdocka, kallhojdMm: 1750,
    rad: { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1700, footrest_mm: 0, profile_revision: 1, code_version: KOD },
  }),
  ...Object.fromEntries(await Promise.all(FORSTA_RADERNA.map(async ({ handling, mal, fran, till, rutor }, nr) => {
    const tider = Array.from({ length: rutor }, (_, ruta) => ruta);
    const huvud = {
      nyckel: 'prov', handling, plats: null, hand: null, kort: null, riktning: null, ...mal as object, fran, till, bilderPerSekund: LISTA.bilderPerSekund,
      landning: null, handbyte: null, docka: KVITTO.basdocka, lage: 'docka' as const, kodversion: KOD, tider,
    };
    return [`provfil-${nr}.bakad`, await packaBakning(bakningUr(huvud, tider.map(() => ({ leder: { Hips: { vridning: [0, 0, 0, 1] } }, kort: null, former: {} }))))] as const;
  }))),
};

async function skrivMapp(mapp: string, filer: Readonly<Record<string, Uint8Array | string>>): Promise<string> {
  await mkdir(mapp, { recursive: true });
  for (const [namn, innehall] of Object.entries(filer)) await writeFile(join(mapp, namn), innehall);
  return mapp;
}

const HORN = [[0, 0.9, 0], [0.06, 0.9, 0], [0.06, 0.9, 0.09], [0, 0.9, 0.09]] as const;
const SPAR: Kortspar = { form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: [null, HORN, HORN] }] };
const PLATSERNA = [1, 2, 3, 4] as const;
/** Kort 1 till platsen. Bara det som en film av dockan har. */
const klippet = (nr: number, rorelse: { id: string; rutor: number }, { fran, till }: Pick<Filmklipp, 'fran' | 'till'>): Filmklipp => ({
  id: `ge-kort-${nr + 1}`, dealer: 'provdockan', handling: 'ge-kort', plats: PLATSERNA[nr]!, hand: 1, kort: 1, riktning: null, fran, till,
  tagning: { forsta: nr * 2, sista: nr * 2 + 2 }, rorelse: { id: rorelse.id, version: 1, forsta: 0, sista: rorelse.rutor - 1 },
  handbyte: 1, slappruta: 1, metod: 'docka-filmad', kvalitet: null, gjordUr: null, rutor: 3, bilderPerSekund: 30,
  bild: { bredd: 1280, hojd: 720 }, utsnitt: { x: 0, y: 0.1, bredd: 1728, hojd: 972 }, genomskinlighet: 'mask', generation: 'prov-1',
  kamera: 'kamera-1', bordsform: MATT.form, rattighet: 'unclear', granskning: 'pending',
});

/** En filmmapp i kommandots form. `film` gör filmernas bytes till andra, och `rorelse` klippens rörelser. */
async function filmmapp(mapp: string, docka: string, { film = 'film', rorelse = (id: string) => id } = {}): Promise<string> {
  const { bakade } = await lasDockfiler(docka);
  const klipp = PLATSERNA.map((plats, nr): Filmklipp => {
    const { rad, id } = bakade.find(({ rad: { handling, mal } }) => handling === 'ge-kort' && mal.plats === plats && mal.hand === 1 && mal.kort === 1)!;
    return klippet(nr, { id: rorelse(id), rutor: rad.rutor }, rad);
  });
  const filmen = (namn: string): string => `${film} ${namn}`;
  const { metod, kvalitet, kamera, bordsform, bilderPerSekund, bild } = klipp[0]!;
  return skrivMapp(mapp, {
    'tagning.mp4': filmen('tagning'),
    'tagning.json': JSON.stringify({
      form: 1, avtryck: avtryck(filmen('tagning')), klipp: klipp.map(({ id }) => ({ namn: id, avtryck: avtryck(filmen(id)) })),
      uppgift: { metod, kvalitet, kamera, bordsform, rutor: 9, bilderPerSekund, bild, kort: 'syns-inte', gront: null },
      snitt: {
        form: 1,
        led: klipp.map(({ handling, plats, hand, kort, riktning, fran, till, tagning }) => ({ handling, plats, hand, kort, riktning, fran, till, ...tagning, rorelse: null, knutar: [] })),
      },
    }),
    ...Object.fromEntries(klipp.flatMap((ett) => [[`${ett.id}.mp4`, filmen(ett.id)], [`${ett.id}.json`, JSON.stringify({ klipp: ett, spar: SPAR })]])),
  });
}

// Starten ----------------------------------------------------------------------------------------------------------------

/** Varje rad i studion, och vem och när i dem. */
async function raderna(pool: Databaspool): Promise<Record<string, unknown[]>> {
  const svar: Record<string, unknown[]> = {};
  const { rows: tabeller } = await pool.query<{ namn: string }>(`SELECT tablename AS namn FROM pg_tables WHERE schemaname = 'studio'`);
  for (const { namn } of tabeller) {
    svar[namn] = (await pool.query<{ rad: unknown }>(`SELECT to_jsonb(r) AS rad FROM studio.${namn} r ORDER BY to_jsonb(r)::text`)).rows.map(({ rad }) => rad);
  }
  return svar;
}

/** Filerna i det publika lagret, efter sin sökväg där. */
async function lagret(filer: string): Promise<ReadonlyMap<string, Buffer>> {
  const rot = join(filer, 'public');
  const poster = (await readdir(rot, { recursive: true, withFileTypes: true }).catch(() => [])).filter((post) => post.isFile());
  return new Map(await Promise.all(poster.map(async ({ parentPath, name }) => {
    const fil = join(parentPath, name);
    return [relative(rot, fil).replaceAll('\\', '/'), await readFile(fil)] as const;
  })));
}

type Databas = Pick<Awaited<ReturnType<typeof nyPglite>>, 'pool' | 'som'>;
async function start(t: TestContext, databas?: Databas) {
  const { pool, som } = databas ?? await nyPglite(t);
  await laggInFixtur(pool);
  const mapp = await mkdtemp(join(tmpdir(), 'scout-filmdealern-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const docka = await skrivMapp(join(mapp, 'docka'), DOCKMAPPEN);
  const film = await filmmapp(join(mapp, 'film'), docka);
  const [filer, studio] = [join(mapp, 'filer'), som('studio')];
  const val = { pool: studio, skapadAv: ID.konton.scout, docka, godkann: true, film, godkannFilmen: true, rum: [] };
  /** Bara filmdealerns rader. De kommer sist. */
  const kor = async (andrat: { docka?: string | null; godkann?: boolean; film?: string | null; godkannFilmen?: boolean } = {}): Promise<readonly string[]> =>
    (await laggInStartinnehall({ ...val, klient: skapaLokalKlient(filer), ...andrat })).filter((rad) => /film/i.test(rad));
  return { pool, som, studio, mapp, docka, film, filer, kor };
}

const rader = (dealern: string, godkannandet: string, scenen: string): string[] =>
  [`Standarddealern på film: ${dealern}`, `Filmernas godkännande: ${godkannandet}`, `Scenen Filmscenen: ${scenen}`];
const inaktuell = { kod: 'inaktuell' };
const ogiltigt = { kod: 'ogiltigt' };

test('filmdealern och den låsta filmscenen läggs in en gång, och en körning till ändrar inget', async (t) => {
  const databas = await nyProvdatabas(t);
  // En anslutning, som kommandot har. Behöver ett steg två hänger provet.
  const { pool, som, studio, docka, filer, kor } = await start(t, { pool: databas.admin, som: (roll) => databas.som(roll, { max: 1 }) });
  assert.deepEqual(await kor(), rader('inlagd', 'inlagt', 'inlagd'));

  const klippen = await lasFilmdealrarnasKlipp(studio);
  assert.deepEqual(klippen.map(({ dealer, handling, plats, hand, kort }) => [dealer, handling, plats, hand, kort]), PLATSERNA.map((plats) => [FILMDEALERN.id, 'ge-kort', plats, 1, 1]));
  const { bakade } = await lasDockfiler(docka);
  const { fran, till } = bakade.find(({ rad }) => rad.handling === 'ge-kort')!.rad;
  const { film: _film, spar: _spar, ...forsta } = klippen[0]!;
  assert.deepEqual(forsta, {
    dealer: FILMDEALERN.id, handling: 'ge-kort', plats: 1, hand: 1, kort: 1, riktning: null, fran, till, rutor: 3, bilderPerSekund: 30,
    bild: { bredd: 1280, hojd: 720 }, utsnitt: { x: 0, y: 0.1, bredd: 1728, hojd: 972 }, genomskinlighet: 'mask', handbyte: 1, slappruta: 1,
  });
  // Filerna ligger i det publika lagret, och kortspårets har bara spåret.
  const publika = await lagret(filer);
  for (const [nr, { film, spar }] of klippen.entries()) {
    assert.equal(publika.get(film)?.toString(), `film ge-kort-${nr + 1}`);
    assert.deepEqual(JSON.parse(publika.get(spar!)!.toString()), SPAR);
  }

  // Dealern är ingen person och blir kvar som ett utkast, och metoden står på varje klipp.
  const { rows: [dealern] } = await pool.query('SELECT kind, status, person_id FROM studio.dealers WHERE id = $1', [FILMDEALERN.id]);
  assert.deepEqual({ ...dealern }, { kind: 'film', status: 'draft', person_id: null });
  const { rows: metoder } = await pool.query('SELECT DISTINCT method, quality, generation FROM studio.film_clips WHERE dealer_id = $1', [FILMDEALERN.id]);
  assert.deepEqual(metoder.map((rad) => ({ ...rad })), [{ method: 'docka-filmad', quality: null, generation: 'prov-1' }]);

  // Scenen är låst och går att visa, men inte att lägga ut.
  const webb = som('webb');
  const scen = await lasPublikScen(webb, FILMSCENEN.sceneId, FILMSCENEN.version, () => null);
  assert.deepEqual([scen?.dealer, scen?.bakgrund, scen?.rorelser], [{ slag: 'film', filmdealer: FILMDEALERN.id, version: 1 }, { slag: 'studio' }, []]);
  const underlag = await transaktion(webb, (tx) => lasScenunderlag(tx, FILMSCENEN.sceneId, FILMSCENEN.version, null));
  const { godkand, brister } = provaScen(underlag, { handlingar: [], tider: { insatsMs: 20_000, beslutMs: 15_000, ...BORDETS_TIDER } });
  assert.deepEqual([godkand, brister], [false, ['En scen med en filmad dealer går inte att lägga ut än.']]);
  const { rows: pekade } = await pool.query<{ path: string }>(
    "SELECT path FROM studio.scene_files WHERE scene_id = $1 AND part IN ('film', 'card_track')", [FILMSCENEN.sceneId]);
  assert.deepEqual(new Set(pekade.map(({ path }) => path)), new Set(klippen.flatMap(({ film, spar }) => [film, spar])));

  const fore = await raderna(pool);
  assert.deepEqual(await kor(), rader('fanns redan', 'fanns redan', 'fanns redan'));
  assert.deepEqual(await raderna(pool), fore);
  // Ett nytt klipp i den låsta versionen nekas av databasen.
  await assert.rejects(pool.query(
    'INSERT INTO studio.film_dealer_clips (dealer_id, dealer_version, position, clip_id) SELECT dealer_id, 1, 9, id FROM studio.film_clips WHERE dealer_id = $1 LIMIT 1',
    [FILMDEALERN.id]), { constraint: 'scene_locks_film' });
});

test('en annan film på samma version nekas, och inget ändras', async (t) => {
  const { pool, studio, mapp, docka, kor } = await start(t);
  await kor();
  const [fore, klippen] = [await raderna(pool), await lasFilmdealrarnasKlipp(studio)];
  const annan = await filmmapp(join(mapp, 'annan'), docka, { film: 'en annan film' });
  await assert.rejects(kor({ film: annan }), { name: 'Stopp', message: 'Standarddealern på film: finns redan med annat innehåll. Det ändrades inte.' });
  assert.deepEqual(await raderna(pool), fore);
  assert.deepEqual(await lasFilmdealrarnasKlipp(studio), klippen);
});

test('utan dockans rörelser eller godkännandet väntar filmdealern och scenen, och en trasig mapp stoppar allt', async (t) => {
  const { pool, studio, mapp, docka, film, kor } = await start(t);
  const fore = await raderna(pool);
  await rm(join(await filmmapp(join(mapp, 'halv'), docka), 'ge-kort-3.mp4'));
  await assert.rejects(kor({ film: join(mapp, 'halv') }), { name: 'Stopp', message: 'En fil saknas i mappen med filmen. Filma dockan igen.' });
  assert.deepEqual(await raderna(pool), fore);

  const scenen = 'Scenen Filmscenen: väntar, filmdealern är inte klar';
  const utan = ['Standarddealern på film: väntar, dockans rörelser är inte inlagda', scenen];
  assert.deepEqual(await kor({ docka: null, godkann: false }), utan);
  const { rows } = await pool.query("SELECT FROM studio.assets WHERE kind = 'filmklipp'");
  assert.equal(rows.length, fore['assets']!.filter((rad) => (rad as { kind: string }).kind === 'filmklipp').length);

  // En film av en annan docka följer rörelser som inte finns här.
  const annan = await filmmapp(join(mapp, 'annan'), docka, { rorelse: (id) => fastId('rorelse', id) });
  assert.deepEqual(await kor({ film: annan }), ['Standarddealern på film: väntar, filmen följer andra rörelser än dockans', scenen]);
  const { rows: ingen } = await pool.query('SELECT FROM studio.dealers WHERE id = $1', [FILMDEALERN.id]);
  assert.equal(ingen.length, 0);

  assert.deepEqual(await kor({ film, godkannFilmen: false }), rader('inlagd', 'väntar, kommandot kördes utan --godkann-filmen', 'väntar, filmdealern är inte klar'));
  assert.deepEqual(await lasFilmdealrarnasKlipp(studio), []);
  assert.deepEqual(await kor(), rader('fanns redan', 'inlagt', 'inlagd'));
});

// Versionerna och låsningen ------------------------------------------------------------------------------------------------

type Nyversion = Parameters<typeof sparaFilmdealerversion>[1];
/** En filmdealer med eget id, vars klipp är den första versionens med egna id:n och filer. */
async function egenDealer(tx: Tx, docka: string, nr: number): Promise<Nyversion> {
  const { id: dealerId } = await skapaDealer(tx, { id: fastId('dealer', `prov-${nr}`), namn: `Provdealer ${nr}`, slag: 'film', person: null, agare: 'scout' });
  const { bakade } = await lasDockfiler(docka);
  const { rad, id: rorelse } = bakade.find(({ rad: { handling } }) => handling === 'ge-kort')!;
  const fil = async (slag: 'film' | 'kortspar', namn: string) => {
    const { fil: ny } = tillLagerfil('filmklipp', slag, `${nr} ${namn}`, Buffer.from(`${nr} ${namn}`), slag === 'film' ? 'video/mp4' : 'application/json');
    return (await registreraFil(tx, ny)).id;
  };
  const klipp = [];
  for (const plats of [0, 1]) {
    klipp.push({
      klipp: { ...klippet(plats, { id: rorelse, rutor: rad.rutor }, rad), id: fastId('klipp', `${nr} ${plats}`), dealer: dealerId },
      film: await fil('film', `film ${plats}`), spar: await fil('kortspar', `spår ${plats}`),
    });
  }
  return { dealerId, version: 1, schema: SCHEMAT, klipp };
}

test('ett annat innehåll på samma version eller klipp är inaktuellt, och fel klipp eller fil är ogiltigt', async (t) => {
  const { pool, studio, docka, kor } = await start(t);
  await kor({ film: null, godkannFilmen: false });
  const ny = await transaktion(studio, async (tx) => {
    const val = await egenDealer(tx, docka, 1);
    assert.equal(await sparaFilmdealerversion(tx, val), 'ny');
    return val;
  });
  const spara = (val: Nyversion) => transaktion(studio, (tx) => sparaFilmdealerversion(tx, val));
  const [forsta, andra] = ny.klipp as [Nyversion['klipp'][number], Nyversion['klipp'][number]];
  const med = (andrat: Partial<Filmklipp>): Nyversion => ({ ...ny, klipp: [{ ...forsta, klipp: { ...forsta.klipp, ...andrat } }, andra] });
  const fore = await raderna(pool);

  assert.equal(await spara(ny), 'fanns');
  for (const val of [{ ...ny, klipp: [andra, forsta] }, { ...ny, klipp: [forsta] }, med({ slappruta: 2 }), med({ utsnitt: { ...forsta.klipp.utsnitt, x: 1 } })]) {
    await assert.rejects(spara(val), inaktuell);
  }
  // Ett klipp som redan finns får stå i nästa version, men aldrig med annat innehåll.
  await assert.rejects(spara({ ...med({ generation: 'prov-2' }), version: 2 }), inaktuell);
  const fel: readonly Nyversion[] = [
    { ...ny, klipp: [] }, { ...ny, klipp: [forsta, forsta] }, med({ dealer: FILMDEALERN.id }), med({ kamera: 'kamera-2' }), med({ granskning: 'approved' }), med({ rutor: 0 }),
    { ...ny, version: 2, klipp: [{ ...forsta, film: forsta.spar, spar: forsta.film }] },
  ];
  for (const val of fel) await assert.rejects(spara(val), ogiltigt);
  for (const val of [{ ...ny, version: 2, schema: { ...SCHEMAT, version: 9 } }, { ...ny, dealerId: fastId('dealer', 'okänd'), klipp: ny.klipp.map((ett) => ({ ...ett, klipp: { ...ett.klipp, dealer: fastId('dealer', 'okänd') } })) }]) {
    await assert.rejects(spara(val), { kod: 'saknas' });
  }
  assert.deepEqual(await raderna(pool), fore);
  assert.equal(await spara({ ...ny, version: 2, klipp: [andra] }), 'ny');
});

test('läsningen ger bara förvalen i den högsta godkända versionen, och aldrig det som är spärrat, borttaget eller en raderad persons', async (t) => {
  const { pool, studio, docka, kor } = await start(t);
  await kor({ film: null, godkannFilmen: false });
  const ny = await transaktion(studio, async (tx) => {
    const val = await egenDealer(tx, docka, 1);
    await sparaFilmdealerversion(tx, val);
    await sparaFilmdealerversion(tx, { ...val, version: 2, klipp: val.klipp.slice(1) });
    return val;
  });
  const { dealerId, klipp: [forsta, andra] } = ny;
  const platser = async () => (await lasFilmdealrarnasKlipp(studio)).filter(({ dealer }) => dealer === dealerId).map(({ plats }) => plats);
  const godkann = (version: number, av: string = ID.konton.scout) => transaktion(studio, (tx) => godkannFilmdealerversion(tx, { dealerId, version, av }));
  assert.deepEqual(await platser(), []);
  await godkann(1);
  assert.deepEqual(await platser(), [1, 2]);
  const granskad = async () => (await pool.query('SELECT reviewed_by, reviewed_at FROM studio.film_dealer_versions WHERE dealer_id = $1 AND version = 1', [dealerId])).rows[0];
  const fore = await granskad();
  await godkann(1, ID.konton.aAdmin);
  assert.deepEqual(await granskad(), fore, 'en gång till ändrar varken vem eller när');
  await assert.rejects(godkann(3), { kod: 'saknas' });

  /** Ändrar en rad, läser platserna och ändrar tillbaka. */
  const nar = async (tabell: string, kolumn: string, varde: unknown, id: string, tillbaka: unknown): Promise<readonly unknown[]> => {
    await pool.query(`UPDATE ${tabell} SET ${kolumn} = $1 WHERE id = $2`, [varde, id]);
    const svar = await platser();
    await pool.query(`UPDATE ${tabell} SET ${kolumn} = $1 WHERE id = $2`, [tillbaka, id]);
    return svar;
  };
  assert.deepEqual(await nar('studio.film_clips', 'rights', 'blocked', forsta!.klipp.id, 'unclear'), [2], 'spärrat');
  assert.deepEqual(await nar('studio.dealers', 'status', 'retired', dealerId, 'draft'), [], 'tagen ur bruk');
  await godkann(2);
  assert.deepEqual(await platser(), [2], 'den högsta');
  await transaktion(studio, (tx) => sparaFilmdealerversion(tx, { ...ny, version: 3 }));
  assert.deepEqual(await platser(), [2], 'den högsta väntar');
  await godkann(3);
  assert.deepEqual(await platser(), [1, 2]);
  await pool.query("UPDATE studio.film_clips SET review = 'rejected', reviewed_by = $2, reviewed_at = now() WHERE id = $1", [forsta!.klipp.id, ID.konton.scout]);
  assert.deepEqual(await platser(), [2], 'underkänt');
  await pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [andra!.spar]);
  assert.deepEqual(await platser(), [], 'ett kortspår som är borta');

  // En dealer med en person, som sedan raderas.
  const personen = fastId('dealer', 'person');
  await pool.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'provperson', 'Provperson', $2)", [personen, ID.konton.scout]);
  const hennes = await transaktion(studio, async (tx) => {
    const val = await egenDealer(tx, docka, 2);
    await sparaFilmdealerversion(tx, val);
    return val;
  });
  await pool.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [personen, hennes.dealerId]);
  const godkannHennes = (version: number) => transaktion(studio, (tx) => godkannFilmdealerversion(tx, { dealerId: hennes.dealerId, version, av: ID.konton.scout }));
  await godkannHennes(1);
  const antal = async () => (await lasFilmdealrarnasKlipp(studio)).filter(({ dealer }) => dealer === hennes.dealerId).length;
  assert.equal(await antal(), 2);
  await pool.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [personen]);
  assert.equal(await antal(), 0);
  await assert.rejects(godkannHennes(1), ogiltigt);
});

test('en filmscen låses bara med en godkänd version vars alla filmer når spelaren', async (t) => {
  const { pool, studio, docka, kor } = await start(t);
  await kor({ film: null, godkannFilmen: false });
  const ny = await transaktion(studio, async (tx) => {
    const val = await egenDealer(tx, docka, 1);
    await sparaFilmdealerversion(tx, val);
    return val;
  });
  const [sceneId, skapadAv] = [fastId('scen', 'prov'), ID.konton.scout];
  const scen: Parameters<typeof frysFilm>[1] = {
    sceneId, version: 1, bord: fastId('bord', 'casinogron'), bakgrund: bakgrundsId('studio'), sko: SKO.id, slask: SLASK.id,
    stol: null, stillbild: null, skapadAv, filmdealer: { id: ny.dealerId, version: 1 }, schema: SCHEMAT,
  };
  /** `forst` görs i samma transaktion, och rullas tillbaka när scenen nekas. */
  const las = (andrat: Partial<typeof scen> = {}, forst: (tx: Tx) => Promise<unknown> = async () => {}) => transaktion(studio, async (tx) => {
    await forst(tx);
    await skapaScen(tx, { id: sceneId, namn: 'Provscen', skapadAv });
    return frysFilm(tx, { ...scen, ...andrat });
  });
  const fore = await raderna(pool);
  await assert.rejects(las(), ogiltigt, 'inte godkänd');
  await transaktion(studio, (tx) => godkannFilmdealerversion(tx, { dealerId: ny.dealerId, version: 1, av: skapadAv }));
  await assert.rejects(las({ filmdealer: { id: ny.dealerId, version: 2 } }), { kod: 'saknas' });
  await assert.rejects(las({ schema: { ...SCHEMAT, version: 2 } }), ogiltigt, 'ett annat schema');

  await assert.rejects(las({}, (tx) => begarRadering(tx, { ids: [ny.klipp[1]!.spar] })), ogiltigt, 'ett kortspår är på väg bort');
  await pool.query("UPDATE studio.film_clips SET rights = 'blocked' WHERE id = $1", [ny.klipp[0]!.klipp.id]);
  await assert.rejects(las(), ogiltigt, 'ett spärrat klipp');
  await pool.query("UPDATE studio.film_clips SET rights = 'unclear' WHERE id = $1", [ny.klipp[0]!.klipp.id]);
  assert.deepEqual((await raderna(pool))['scene_versions'], fore['scene_versions']);

  assert.equal(await las(), 'ny');
  assert.equal(await las(), 'fanns');
  await assert.rejects(las({ bord: fastId('bord', 'vinrod') }), inaktuell);

  // En godkänd version med en privat film, inlagd förbi dörren.
  const { fil } = tillLagerfil('filmklipp', 'film', 'privat', Buffer.from('privat'), 'video/mp4');
  const [privat, filId] = [fastId('klipp', 'privat'), await transaktion(studio, async (tx) => (await registreraFil(tx, { ...fil, store: 'blob' })).id)];
  await pool.query('INSERT INTO studio.film_clips SELECT (jsonb_populate_record(c, $2::jsonb)).* FROM studio.film_clips c WHERE c.id = $1',
    [ny.klipp[0]!.klipp.id, JSON.stringify({ id: privat, film_asset_id: filId })]);
  await pool.query(`INSERT INTO studio.film_dealer_versions SELECT (jsonb_populate_record(v, '{"version": 2}')).* FROM studio.film_dealer_versions v WHERE v.dealer_id = $1`, [ny.dealerId]);
  await pool.query('INSERT INTO studio.film_dealer_clips (dealer_id, dealer_version, position, clip_id) VALUES ($1, 2, 0, $2)', [ny.dealerId, privat]);
  await assert.rejects(las({ version: 2, filmdealer: { id: ny.dealerId, version: 2 } }), ogiltigt, 'en privat film');
  assert.deepEqual(await lasFilmdealrarnasKlipp(studio), []);
});
