// Startinnehållet med tre små rum vars bilder görs här. De riktiga bilderna ligger aldrig i Git, så dem prövar kommandot självt.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { databasensNamn, type Databaspool, provaAdress, transaktion } from '@scout/grund-databas';
import { lasBildform } from '@scout/grund-filer/bildform';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { FASTA, GRONT } from '@scout/innehall-bakgrunder/fasta';
import { sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { type Rum, RUMMEN, UTAN_BILD } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { frysStillbild, lasPublikScen, lasScenposter, lasScenunderlag, skapaScen } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import sharp from 'sharp';
import { laggInBord, SKO, SLASK } from './startinnehall/bord.ts';
import { DEALERN, RIGG } from './startinnehall/dealern.ts';
import { DOCKSCENER } from './startinnehall/dockscener.ts';
import { bakgrundsId, fastId, type Startslag } from './startinnehall/id.ts';
import { laggInIDatabasen, laggInStartinnehall } from './startinnehall.ts';

type Provrum = { readonly rum: Rum; readonly innehall: Uint8Array };

async function provrum(id: string, namn: string, slut: 'jpeg' | 'png' | 'webp', bredd: number, farg: string): Promise<Provrum> {
  const innehall = await sharp({ create: { width: bredd, height: bredd / 2, channels: 3, background: farg } }).toFormat(slut).toBuffer();
  return {
    innehall,
    rum: {
      id, namn, fil: `rum/${id}.${slut}`, sha256: createHash('sha256').update(innehall).digest('hex'),
      ursprung: { kalla: 'Gjord i provet', licens: 'egen bild' },
      visning: { slag: 'rum', horisont: -5, ljusstyrka: 1, oskarpa: 4, ljus: null, vridning: 90, speglad: true },
    },
  };
}

// Bara det första är bredare än telefonens bild.
const STORT = await provrum('prov-stort', 'Stora provrummet', 'jpeg', 2100, '#336699');
const LITET = await provrum('prov-litet', 'Lilla provrummet', 'png', 64, '#993333');
const TREDJE = await provrum('prov-tredje', 'Tredje provrummet', 'webp', 2048, '#339933');
const ALLA = [STORT, LITET, TREDJE];
const UTAN = UTAN_BILD.map(({ namn, skal }) => `${namn}: saknas, ${skal}`);
/** Provet har varken de tre rummen eller dockan, så scenerna med dockan låses aldrig här. Det gör de i startdocka.test.ts. */
const VANTAR = [
  'Dockan: väntar, den är inte inlagd och godkänd', ...DOCKSCENER.map(({ namn }) => `Scenen ${namn}: väntar, rummet är inte inlagt`),
];

async function tillfallig(t: TestContext): Promise<string> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-start-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  return mapp;
}

/** En databas där kontot finns, en mapp med bilderna och en för filerna. Varje körning går som rollen studio. */
async function start(t: TestContext, bilderna: readonly Provrum[] = ALLA) {
  const [{ pool, som }, mapp] = [await nyPglite(t), await tillfallig(t)];
  await laggInFixtur(pool);
  const [bilder, filer] = [join(mapp, 'bilder'), join(mapp, 'filer')];
  await mkdir(join(bilder, 'rum'), { recursive: true });
  const laggBild = ({ rum, innehall }: Provrum) => writeFile(join(bilder, rum.fil), innehall);
  for (const en of bilderna) await laggBild(en);
  const studio = som('studio');
  const kor = (andrat: { bilder?: string | null; rum?: readonly Rum[]; skapadAv?: string } = {}) =>
    laggInStartinnehall({ pool: studio, klient: skapaLokalKlient(filer), bilder, skapadAv: ID.konton.scout, rum: ALLA.map(({ rum }) => rum), ...andrat });
  /** Raderna om rummen, utan de fasta sakerna först, och rummen utan bild, dockan och scenerna sist. */
  const rummen = async (andrat?: Parameters<typeof kor>[0]) => (await kor(andrat)).slice(BORDEN.length + 2 + FASTA.length + 2 + 1, -(UTAN.length + VANTAR.length));
  return { pool, studio, mapp, bilder, filer, laggBild, kor, rummen };
}

/** Varje rad i studion, också i tabeller som startinnehållet aldrig ska röra, och varje fil med sitt avtryck. */
async function allt(pool: Databaspool, filer: string): Promise<{ rader: Record<string, { rad: unknown }[]>; avtryck: string[][] }> {
  const rader: Record<string, { rad: unknown }[]> = {};
  const { rows: tabeller } = await pool.query<{ namn: string }>(`SELECT tablename AS namn FROM pg_tables WHERE schemaname = 'studio'`);
  for (const { namn } of tabeller) {
    rader[namn] = (await pool.query<{ rad: unknown }>(`SELECT to_jsonb(r) AS rad FROM studio.${namn} r ORDER BY to_jsonb(r)::text`)).rows;
  }
  const poster = await readdir(filer, { recursive: true, withFileTypes: true }).catch(() => []);
  const sokvagar = poster.filter((post) => post.isFile()).map((post) => join(post.parentPath, post.name)).sort();
  const avtryck = await Promise.all(sokvagar.map(async (fil) => [fil, createHash('sha256').update(await readFile(fil)).digest('hex')]));
  return { rader, avtryck };
}

const bakgrunden = async (pool: Databaspool, { rum }: Provrum) => {
  const { rows } = await pool.query<{ label: string; rotation: number; mirrored: boolean; licence: string; bild: string; telefon: string | null; lager: string }>(
    `SELECT b.label, b.rotation, b.mirrored, b.licence, f.path AS bild, f.store AS lager, m.path AS telefon FROM studio.backgrounds b
     JOIN studio.assets f ON f.id = b.asset_id LEFT JOIN studio.assets m ON m.id = b.mobile_asset_id WHERE b.id = $1`,
    [bakgrundsId(rum.id)],
  );
  return rows[0];
};

test('id:na är fasta uuid som skiljer på slag och namn', () => {
  assert.equal(fastId('bord', 'grafit'), '795050ef-9b47-8baf-8845-5fcdb1302ef4');
  const slag: Startslag[] = ['bord', 'tillbehor', 'bakgrund', 'bild', 'telefonbild', 'rigg', 'riggfil', 'dealer', 'scen', 'schema',
    'rorelse', 'rorelselista', 'docka', 'bakning'];
  const alla = [...RUMMEN.map(({ id }) => id), 'gron', 'studio', 'sko', 'slask'].flatMap((namn) => slag.map((ett) => fastId(ett, namn)));
  assert.equal(new Set(alla).size, alla.length);
  for (const id of alla) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('allt läggs in en gång, och en körning till ändrar ingenting', async (t) => {
  const { pool, filer, kor } = await start(t);
  const forst = await kor();
  assert.deepEqual(forst, [
    ...BORDEN.map(({ namn }) => `Bordet ${namn}: inlagt`), 'Skon: inlagd', 'Slasken: inlagd',
    ...FASTA.map(({ namn }) => `Bakgrunden ${namn}: inlagd`), 'Riggen: inlagd', 'Standarddealern: inlagd', `Scenen ${STARTSCEN.namn}: inlagd`,
    ...ALLA.map(({ rum }) => `${rum.namn}: inlagd`), ...UTAN, ...VANTAR,
  ]);

  const stort = (await bakgrunden(pool, STORT))!;
  assert.deepEqual([stort.label, stort.rotation, stort.mirrored, stort.licence, stort.lager], ['Stora provrummet', 90, true, 'egen bild', 'public']);
  assert.deepEqual(await readFile(join(filer, 'public', stort.bild)), Buffer.from(STORT.innehall), 'originalet är orört');
  assert.deepEqual(lasBildform(await readFile(join(filer, 'public', stort.telefon!))), { contentType: 'image/webp', bredd: 2048, hojd: 1024 });
  for (const litet of [LITET, TREDJE]) assert.equal((await bakgrunden(pool, litet))!.telefon, null, 'inte större än telefonens');

  const fore = await allt(pool, filer);
  assert.deepEqual(await kor(), forst.map((rad) => ([...UTAN, ...VANTAR].includes(rad) ? rad : rad.replace(/: .*/, ': fanns redan'))));
  // Bilderna behövs inte när allt redan är inne.
  assert.deepEqual(await kor({ bilder: null }), await kor());
  assert.deepEqual(await allt(pool, filer), fore);
  const { rows: farger } = await pool.query<{ colour: string }>("SELECT colour FROM studio.backgrounds WHERE kind = 'farg'");
  assert.deepEqual(farger, [{ colour: GRONT }], 'en ny databas har bara den enda gröna');
});

/** Den gröna och startscenens version 1 som de står i en databas från före bytet av färg. */
const GAMLA = { id: fastId('bakgrund', 'gron'), farg: '#00b140', version: 1 } as const;
const delar = { bord: fastId('bord', 'grafit'), sko: SKO.id, slask: SLASK.id, stol: null, stillbild: null, skapadAv: ID.konton.scout };
/** Startscenen med en version, som rollen studio. Borden läggs in först, om de saknas. */
const medStartscen = (pool: Databaspool, version: number, bakgrund: string, farg: string): Promise<void> => transaktion(pool, async (tx) => {
  await laggInBord(tx);
  await sparaBakgrund(tx, { id: bakgrund, namn: 'Grön', visning: { slag: 'farg', farg }, ursprung: null, filer: null });
  await skapaScen(tx, { id: STARTSCEN.sceneId, namn: STARTSCEN.namn, skapadAv: ID.konton.scout });
  await frysStillbild(tx, { ...delar, sceneId: STARTSCEN.sceneId, version, bakgrund });
});

test('en databas med den gamla gröna får den nya och startscenens nästa version, och det gamla står kvar som det var', async (t) => {
  const { pool, studio, filer, kor } = await start(t);
  await medStartscen(studio, GAMLA.version, GAMLA.id, GAMLA.farg);
  const gamla = async () => (await pool.query(
    `SELECT to_jsonb(b) AS bakgrund, to_jsonb(s) AS scen FROM studio.backgrounds b JOIN studio.scene_versions s ON s.background_id = b.id WHERE b.id = $1`,
    [GAMLA.id])).rows;
  const fore = await gamla();
  assert.equal(fore.length, 1);

  const forst = await kor();
  for (const rad of ['Bakgrunden Grön: inlagd', `Scenen ${STARTSCEN.namn}: inlagd`]) assert.ok(forst.includes(rad), rad);
  assert.deepEqual(await gamla(), fore);
  const efter = await allt(pool, filer);
  const igen = await kor();
  for (const rad of ['Bakgrunden Grön: fanns redan', `Scenen ${STARTSCEN.namn}: fanns redan`]) assert.ok(igen.includes(rad), rad);
  assert.deepEqual(await allt(pool, filer), efter);

  const fonden = async (version: number) => (await lasPublikScen(pool, STARTSCEN.sceneId, version, () => null))?.bakgrund;
  assert.deepEqual([await fonden(GAMLA.version), await fonden(STARTSCEN.version)], [{ slag: 'farg', farg: GAMLA.farg }, { slag: 'farg', farg: GRONT }]);
});

test('en äldre låst scen heter Grön i studion, så den blir den enda gröna när den öppnas igen', async (t) => {
  const { studio } = await start(t);
  await medStartscen(studio, GAMLA.version, GAMLA.id, GAMLA.farg);
  const [post] = await lasScenposter(studio, [STARTSCEN.sceneId]);
  // Studion har inget utkast att gå på här. Den hittar koden på namnet, i listan som har FASTA först.
  assert.equal(post?.utkast, null);
  assert.deepEqual(FASTA.filter(({ namn }) => namn === post?.last?.bakgrund), [{ id: 'gron', namn: 'Grön', visning: { slag: 'farg', farg: GRONT }, ursprung: null }]);
});

test('har studion redan en egen version på startscenens nummer står den kvar, och resten läggs in', async (t) => {
  const { pool, studio, kor } = await start(t);
  await medStartscen(studio, STARTSCEN.version, GAMLA.id, GAMLA.farg);
  const rader = await kor();
  assert.ok(rader.includes(`Scenen ${STARTSCEN.namn}: inte inlagd, scenen har redan en annan version ${STARTSCEN.version}`));
  assert.ok(rader.includes('Bakgrunden Grön: inlagd') && rader.includes(`${STORT.rum.namn}: inlagd`));
  const { rows } = await pool.query('SELECT version, background_id FROM studio.scene_versions WHERE scene_id = $1', [STARTSCEN.sceneId]);
  assert.deepEqual(rows, [{ version: STARTSCEN.version, background_id: GAMLA.id }]);
});

test('en databas som redan har allt utom riggen och dealern får exakt tre rader till, scenerna som väntar ger ingen, och de som finns står orörda', async (t) => {
  const { pool, filer, kor } = await start(t);
  await kor();
  // Som databasen såg ut innan riggen och dealern hörde till startinnehållet. Riggens rad är fast, så provet stänger av spärren.
  await pool.query('ALTER TABLE studio.rigs DISABLE TRIGGER USER');
  for (const [tabell, id] of [['dealers', DEALERN.id], ['rigs', RIGG.id], ['assets', RIGG.filId]]) {
    assert.equal((await pool.query(`DELETE FROM studio.${tabell} WHERE id = $1`, [id])).rowCount, 1, tabell);
  }
  await pool.query('ALTER TABLE studio.rigs ENABLE TRIGGER USER');

  const fore = await allt(pool, filer);
  const nya = (await kor()).filter((rad) => rad.endsWith(': inlagd') || rad.endsWith(': inlagt'));
  assert.deepEqual(nya, ['Riggen: inlagd', 'Standarddealern: inlagd']);
  const efter = await allt(pool, filer);
  assert.deepEqual(efter.avtryck, fore.avtryck, 'ingen fil är skriven');
  for (const [tabell, rader] of Object.entries(efter.rader)) {
    const gamla = new Set(fore.rader[tabell]!.map(({ rad }) => JSON.stringify(rad)));
    const till = rader.filter(({ rad }) => !gamla.has(JSON.stringify(rad)));
    assert.equal(till.length, ['assets', 'rigs', 'dealers'].includes(tabell) ? 1 : 0, tabell);
    assert.equal(rader.length, gamla.size + till.length, tabell);
  }
});

test('utan mapp eller med en mapp som inte finns läggs resten in', async (t) => {
  const { pool, mapp, rummen } = await start(t);
  assert.deepEqual(await rummen({ bilder: null }), ALLA.map(({ rum }) => `${rum.namn}: saknas, ingen mapp med bilder är vald`));
  assert.deepEqual(await rummen({ bilder: join(mapp, 'fel') }), ALLA.map(({ rum }) => `${rum.namn}: saknas, mappen med bilder finns inte`));
  const { rows } = await pool.query('SELECT FROM studio.scene_versions WHERE scene_id = $1', [STARTSCEN.sceneId]);
  assert.equal(rows.length, 1);
  assert.equal(await bakgrunden(pool, STORT), undefined);
});

test('ett rum med saknad, utbytt eller trasig bild hoppas över och läggs in när bilden är rätt', async (t) => {
  const trasigt: Provrum = { ...TREDJE, innehall: Buffer.from('inte en bild') };
  const { pool, bilder, laggBild, rummen } = await start(t, [LITET, STORT]);
  await writeFile(join(bilder, STORT.rum.fil), LITET.innehall);
  await laggBild(trasigt);
  // Listan kan ha rätt avtryck på något som inte är en bild.
  const iListan = { ...TREDJE.rum, sha256: createHash('sha256').update(trasigt.innehall).digest('hex') };
  const saknat = { ...LITET.rum, id: 'prov-saknat', namn: 'Saknat provrum', fil: 'rum/finns-inte.png' };
  assert.deepEqual(await rummen({ rum: [STORT.rum, iListan, saknat, LITET.rum] }), [
    'Stora provrummet: saknas, bilden i mappen är en annan än den i listan',
    'Tredje provrummet: saknas, bilden har fel form',
    'Saknat provrum: saknas, bilden finns inte i mappen',
    'Lilla provrummet: inlagd',
  ]);
  assert.equal(await bakgrunden(pool, STORT), undefined);
  for (const en of [STORT, TREDJE]) await laggBild(en);
  assert.deepEqual(await rummen(), ['Stora provrummet: inlagd', 'Lilla provrummet: fanns redan', 'Tredje provrummet: inlagd']);
});

test('en fil som är borta eller trasig skrivs på nytt, och en fil utan rad används', async (t) => {
  const { pool, mapp, filer, rummen } = await start(t);
  await rummen();
  const fore = await allt(pool, filer);
  const { bild, telefon } = (await bakgrunden(pool, STORT))!;
  const [original, liten] = [join(filer, 'public', bild), join(filer, 'public', telefon!)];
  await rm(original);
  await writeFile(liten, 'halv');
  assert.deepEqual(await rummen({ bilder: null }), [
    'Stora provrummet: saknas, ingen mapp med bilder är vald', 'Lilla provrummet: fanns redan', 'Tredje provrummet: fanns redan',
  ]);
  assert.equal((await rummen())[0], 'Stora provrummet: fanns redan, bilden skrevs på nytt');
  assert.deepEqual(await allt(pool, filer), fore);

  // Som när kommandot avbröts efter filen men före raden: filerna finns i mappen, och databasen är tom.
  const ny = await start(t);
  await cp(filer, ny.filer, { recursive: true });
  await writeFile(join(ny.filer, 'public', telefon!), 'halv');
  assert.deepEqual(await ny.rummen(), ALLA.map(({ rum }) => `${rum.namn}: inlagd`));
  const [gamla, nya] = [await allt(pool, filer), await allt(ny.pool, ny.filer)];
  assert.deepEqual(nya.avtryck.map(([, summa]) => summa), gamla.avtryck.map(([, summa]) => summa));
  assert.notEqual(mapp, ny.mapp);
});

test('en borttagen bild kommer inte tillbaka, och ett ändrat rum stoppar', async (t) => {
  const { pool, rummen } = await start(t);
  await rummen();
  const taBort = (path: string) => pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE path = $1', [path]);
  await taBort((await bakgrunden(pool, LITET))!.bild);
  assert.deepEqual(await rummen(), ['Stora provrummet: fanns redan', 'Lilla provrummet: saknas, bilden är borttagen', 'Tredje provrummet: fanns redan']);
  // Det stora rummet kommer först i listan. Är bara telefonens bild borttagen får rummen efter ändå sina rader.
  await taBort((await bakgrunden(pool, STORT))!.telefon!);
  assert.deepEqual(await rummen(), [
    'Stora provrummet: saknas, telefonens bild är borttagen', 'Lilla provrummet: saknas, bilden är borttagen', 'Tredje provrummet: fanns redan',
  ]);
  const andrat = { ...TREDJE.rum, visning: { ...TREDJE.rum.visning, vridning: 45 } };
  await assert.rejects(rummen({ rum: [andrat] }), { name: 'Stopp', message: 'Tredje provrummet: finns redan med annat innehåll. Det ändrades inte.' });
});

test('en ny bild i listan på ett rum som redan är inlagt stoppar, och med ett nytt id läggs den in', async (t) => {
  const { pool, filer, laggBild, rummen } = await start(t);
  await rummen();
  for (const [gammalt, slut, bredd] of [[STORT, 'jpeg', 2100], [LITET, 'png', 64]] as const) {
    const { id, namn } = gammalt.rum;
    const fore = await allt(pool, filer);
    const { rum: { sha256 }, innehall } = await provrum(id, namn, slut, bredd, '#663399');
    // Allt annat om rummet är som förut. Bara bilden är ny, både i listan och i mappen.
    const nytt: Provrum = { rum: { ...gammalt.rum, sha256 }, innehall };
    await laggBild(nytt);
    const stopp = { name: 'Stopp', message: `${namn}: finns redan med annat innehåll. Det ändrades inte.` };
    await assert.rejects(rummen({ rum: [nytt.rum] }), stopp);
    // Det syns också utan mappen, och när den gamla filen är borta: då skrivs ingen av bilderna.
    await assert.rejects(rummen({ rum: [nytt.rum], bilder: null }), stopp);
    const gammalFil = join(filer, 'public', (await bakgrunden(pool, gammalt))!.bild);
    await rm(gammalFil);
    await assert.rejects(rummen({ rum: [nytt.rum] }), stopp);
    await writeFile(gammalFil, gammalt.innehall);
    assert.deepEqual(await allt(pool, filer), fore, 'den gamla bilden är orörd');

    const egetId = { ...nytt.rum, id: `${id}-2` };
    assert.deepEqual(await rummen({ rum: [egetId] }), [`${namn}: inlagd`]);
    const { bild } = (await bakgrunden(pool, { ...nytt, rum: egetId }))!;
    assert.deepEqual(await readFile(join(filer, 'public', bild)), Buffer.from(innehall));
    assert.deepEqual(await readFile(gammalFil), Buffer.from(gammalt.innehall), 'det gamla rummet har sin bild kvar');
    await laggBild(gammalt);
    assert.deepEqual(await rummen({ rum: [gammalt.rum] }), [`${namn}: fanns redan`]);
  }
});

test('med ett okänt konto läggs inget in', async (t) => {
  const { pool, filer, kor } = await start(t);
  const fore = await allt(pool, filer);
  await assert.rejects(kor({ skapadAv: '00000000-0000-4000-8000-0000000000ff' }));
  assert.deepEqual(await allt(pool, filer), fore);
});

// Kommandot ------------------------------------------------------------------------------------------------------

const LOSENORD = 'hemligt-provord';
/** Ett publikt lager som inte finns. Proven frågar det aldrig. */
const LAGRET = 'prov.public.blob.vercel-storage.com';
const adress = (vard: string, roll = 'studio'): string => `postgresql://${roll}:${LOSENORD}@${vard}:1/prov?sslmode=verify-full`;

/** Kör kommandot som en egen process och kräver att inget hemligt syns i svaret. */
function kommando(argument: readonly string[], miljo: Record<string, string>): { kod: number | null; ut: string } {
  const { NODE_ENV: _miljo, SCOUT_RUMSBILDER: _bilder, SCOUT_STUDIO_ADRESS: _adress, ...resten } = process.env;
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, 'startinnehall.ts'), ...argument], {
    encoding: 'utf8', timeout: 120_000, env: { ...resten, ...miljo }, windowsHide: true,
  });
  const ut = `${stdout}${stderr}`;
  const hemligt = miljo['SCOUT_STUDIO_ADRESS'] ? [URL.parse(miljo['SCOUT_STUDIO_ADRESS'])?.password || LOSENORD, 'postgresql://'] : [];
  for (const ord of hemligt) assert.ok(!ut.includes(ord), 'svaret bär en hemlighet');
  return { kod: status, ut };
}

test('kommandot nekar allt utom den egna datorn och en mapp utanför repot', async (t) => {
  const mapp = await tillfallig(t);
  const filer = join(mapp, 'filer');
  const iRepot = join(import.meta.dirname, 'filer');
  const ratt = ['--filer', filer, '--konto', ID.konton.scout];
  const miljo = { SCOUT_STUDIO_ADRESS: adress('127.0.0.1') };
  const fall: [RegExp, readonly string[], Record<string, string>][] = [
    [/^Skriv: node /, [], miljo],
    [/^Skriv: node /, ['--filer', filer], miljo],
    [/^Skriv: node /, [...ratt, '--annat'], miljo],
    [/^--lager går bara ihop med --vard och --databas/, [...ratt, '--lager', LAGRET], miljo],
    [/^--godkann-dockan gäller dockan i mappen efter --docka/, [...ratt, '--godkann-dockan'], miljo],
    [/^Kontots id har fel form/, ['--filer', filer, '--konto', 'scout-admin'], miljo],
    [/^Mappen för filer ligger i repot/, ['--filer', iRepot, '--konto', ID.konton.scout], miljo],
    [/körs aldrig i produktionen/, ratt, { ...miljo, NODE_ENV: 'production' }],
    [/SCOUT_STUDIO_ADRESS saknas/, ratt, {}],
    [/^Databasens adress måste kräva TLS/, ratt, { SCOUT_STUDIO_ADRESS: `postgresql://studio:${LOSENORD}@127.0.0.1:1/prov` }],
    [/ligger inte på den egna datorn/, ratt, { SCOUT_STUDIO_ADRESS: adress('databas.example') }],
    [/ligger inte på den egna datorn/, ratt, { SCOUT_STUDIO_ADRESS: adress('localhost.example') }],
    [/ska ha rollen studio/, ratt, { SCOUT_STUDIO_ADRESS: adress('127.0.0.1', 'migrator') }],
    [/ska ha rollen studio/, ratt, { SCOUT_STUDIO_ADRESS: adress('localhost', 'webb') }],
    // Alla spärrar är passerade, men ingen databas svarar på port 1.
    [/^Det gick inte: otillganglig/, [...ratt, '--docka', mapp, '--godkann-dockan', '--bord', mapp], miljo],
  ];
  for (const [svar, argument, varden] of fall) {
    const { kod, ut } = kommando(argument, varden);
    assert.equal(kod, 1, ut);
    assert.match(ut, svar);
  }
  for (const plats of [mapp, dirname(iRepot)]) assert.ok(!(await readdir(plats)).includes('filer'), 'inget skrevs');
});

/** En riktig databas där kontot finns, och det som kommandot behöver för att nå den. */
async function riktig(t: TestContext) {
  const databas = await nyProvdatabas(t);
  await laggInFixtur(databas.admin);
  const mapp = await tillfallig(t);
  const certifikat = join(mapp, 'ca.crt');
  await writeFile(certifikat, databas.ca);
  const miljo = { SCOUT_STUDIO_ADRESS: databas.adress('studio'), NODE_EXTRA_CA_CERTS: certifikat };
  const med = (konto: string) => ['--filer', join(mapp, 'filer'), '--konto', konto];
  return { databas, mapp, miljo, med };
}

test('kommandot säger vilken version som saknas i en databas från före raderingens spärr', async (t) => {
  const { databas, miljo, med } = await riktig(t);
  // Som en databas som är installerad till och med 061. Listan är fast, så provet stänger av spärren.
  await databas.admin.query(`DROP VIEW studio.locked_scene_assets;
    ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER; DELETE FROM ops.schema_migrations WHERE version = 66;
    ALTER TABLE ops.schema_migrations ENABLE TRIGGER USER`);
  const { kod, ut } = kommando(med(ID.konton.scout), miljo);
  assert.deepEqual([kod, ut.trim()], [1, 'Schemat saknar version 066. Kör installationen.']);
});

test('kommandot säger till om kontot inte finns, och läser mappen med bilder ur miljön', async (t) => {
  const { mapp, miljo, med } = await riktig(t);

  const okant = kommando(med('00000000-0000-4000-8000-0000000000ff'), miljo);
  assert.deepEqual([okant.kod, okant.ut.trim()], [1, 'Kontot finns inte i databasen. Inget lades in.']);

  // Mappen finns men är tom, och det är inget fel.
  const { kod, ut } = kommando(med(ID.konton.scout), { ...miljo, SCOUT_RUMSBILDER: mapp });
  assert.equal(kod, 0, ut);
  const rader = ut.trim().split(/\r?\n/);
  for (const { namn } of RUMMEN) assert.ok(rader.includes(`${namn}: saknas, bilden finns inte i mappen`), namn);
  // Det som skrivs i kommandoraden går före.
  const { ut: annan } = kommando([...med(ID.konton.scout), '--bilder', join(mapp, 'fel')], { ...miljo, SCOUT_RUMSBILDER: mapp });
  assert.match(annan, /: saknas, mappen med bilder finns inte/);
});

// En databas som redan finns ---------------------------------------------------------------------------------------

const MALET = ['--vard', '127.0.0.1', '--databas', 'prov'];
const KONTOT = ['--konto', ID.konton.scout];

test('en databas som redan finns: varje fel i flaggorna eller adressen nekas innan något ansluts', () => {
  const miljo = { SCOUT_STUDIO_ADRESS: adress('127.0.0.1') };
  // Den här datorn, men inte ett av de två namnen. Så når provet aldrig nätet, inte ens när en spärr är borta.
  const annan = ['--vard', '127.0.0.2', '--databas', 'prov', ...KONTOT];
  const require = (vard: string) => ({ SCOUT_STUDIO_ADRESS: adress(vard).replace('verify-full', 'require') });
  const fall: [RegExp, readonly string[], Record<string, string>][] = [
    [/^--vard och --databas anges tillsammans/, ['--vard', '127.0.0.1', ...KONTOT], miljo],
    [/^--vard och --databas anges tillsammans/, ['--databas', 'prov', '--filer', 'filer', ...KONTOT], miljo],
    [/^--filer gäller bara den egna datorn/, [...MALET, ...KONTOT, '--filer', join(tmpdir(), 'filer')], miljo],
    [/^--filer gäller bara den egna datorn/, [...MALET, ...KONTOT, '--filer', join(tmpdir(), 'filer'), '--lager', LAGRET], miljo],
    [/^--bilder och --docka kräver --lager/, [...MALET, ...KONTOT, '--bilder', tmpdir()], miljo],
    [/^--bilder och --docka kräver --lager/, [...MALET, ...KONTOT, '--docka', tmpdir()], miljo],
    [/^--bord kräver --lager/, [...MALET, ...KONTOT, '--bord', tmpdir()], miljo],
    [/^--godkann-dockan gäller dockan i mappen efter --docka/, [...MALET, ...KONTOT, '--lager', LAGRET, '--godkann-dockan'], miljo],
    [/^Värden efter --lager är inte ett publikt lager/, [...MALET, ...KONTOT, '--lager', 'lager.example'], miljo],
    [/^Skriv: node /, MALET, miljo],
    [/^Kontots id har fel form/, [...MALET, '--konto', 'scout-admin'], miljo],
    [/körs aldrig i produktionen/, [...MALET, ...KONTOT], { ...miljo, NODE_ENV: 'production' }],
    [/SCOUT_STUDIO_ADRESS saknas/, [...MALET, ...KONTOT], {}],
    [/^Värden i SCOUT_STUDIO_ADRESS är en annan/, ['--vard', 'localhost', '--databas', 'prov', ...KONTOT], miljo],
    [/^Värden i SCOUT_STUDIO_ADRESS är en annan/, ['--vard', 'databas.example', '--databas', 'prov', ...KONTOT], miljo],
    [/^Databasen i SCOUT_STUDIO_ADRESS är en annan/, ['--vard', '127.0.0.1', '--databas', 'Prov', ...KONTOT], miljo],
    [/ska ha rollen studio/, [...MALET, ...KONTOT], { SCOUT_STUDIO_ADRESS: adress('127.0.0.1', 'migrator') }],
    [/ska ha sslmode=verify-full/, annan, require('127.0.0.2')],
    // Alla spärrar är passerade, men ingen databas svarar på port 1.
    [/^Det gick inte: otillganglig/, annan, { SCOUT_STUDIO_ADRESS: adress('127.0.0.2') }],
    [/^Det gick inte: otillganglig/, [...MALET, ...KONTOT], require('127.0.0.1')],
    [/^Det gick inte: otillganglig/, [...MALET, ...KONTOT, '--lager', LAGRET, '--bilder', tmpdir()], miljo],
    // Filen prövas innan något ansluts.
    [/^Bordets 3D-fil finns inte/, [...MALET, ...KONTOT, '--lager', LAGRET, '--bord', join(tmpdir(), 'scout-finns-inte')], miljo],
  ];
  for (const [svar, argument, varden] of fall) {
    const { kod, ut } = kommando(argument, varden);
    assert.equal(kod, 1, ut);
    assert.match(ut, svar);
  }
});

test('en databas som redan finns: svarar den ett annat namn, en annan inloggning eller utan en version läggs inget in', async (t) => {
  const [{ pool, som }, utanFiler] = [await nyPglite(t), await tillfallig(t)];
  await laggInFixtur(pool);
  const namn = await databasensNamn(pool);
  const kor = (roll: 'studio' | 'migrator' | 'webb', databas = namn) =>
    laggInIDatabasen({ pool: som(roll), mal: { vard: 'databas.example', databas }, skapadAv: ID.konton.scout });
  const fore = await allt(pool, utanFiler);
  await assert.rejects(kor('studio', 'en_annan'), { name: 'Stopp', message: /^Databasen svarar att den är en annan/ });
  // migrator äger tabellerna och hade kunnat skriva i dem.
  for (const roll of ['migrator', 'webb'] as const) await assert.rejects(kor(roll), { kod: 'fel_roll' }, roll);
  await pool.query(`ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER; DELETE FROM ops.schema_migrations WHERE version = 66;
    ALTER TABLE ops.schema_migrations ENABLE TRIGGER USER`);
  await assert.rejects(kor('studio'), { kod: 'saknar_schema' });
  assert.deepEqual(await allt(pool, utanFiler), fore);
});

test('en databas som redan finns får borden, bakgrunderna, riggen, dealern och startscenen men inga rum, och en körning till ändrar inget', async (t) => {
  const { databas, mapp, miljo } = await riktig(t);
  const { vard, databas: namn } = provaAdress(miljo.SCOUT_STUDIO_ADRESS);
  // Mappen med bilder i miljön läses inte här.
  const kor = (konto: string) => kommando(['--vard', vard, '--databas', namn, '--konto', konto], { ...miljo, SCOUT_RUMSBILDER: mapp });
  /** Demokommandots krav på startscenen, läst som rollen webb. */
  const scenen = () => transaktion(databas.som('webb'), async (tx) =>
    provaScen(await lasScenunderlag(tx, STARTSCEN.sceneId, STARTSCEN.version, null), {
      handlingar: [], tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 },
    }));
  /** Alla filer utom riggens, som ligger i repot. */
  const filerna = async () => (await databas.admin.query('SELECT id FROM studio.assets WHERE id <> $1 ORDER BY id', [RIGG.filId])).rows;
  const [fore, filerFore] = [await allt(databas.admin, mapp), await filerna()];

  const okant = kor('00000000-0000-4000-8000-0000000000ff');
  assert.deepEqual([okant.kod, okant.ut.trim()], [1, 'Kontot finns inte i databasen. Inget lades in.']);
  assert.deepEqual(await allt(databas.admin, mapp), fore);
  await assert.rejects(scenen(), { kod: 'saknas' });

  const rader = (inlagt: string, inlagd: string) => [
    `Mål: värd ${vard}, databas ${namn}, roll studio`,
    ...BORDEN.map((bord) => `Bordet ${bord.namn}: ${inlagt}`), `Skon: ${inlagd}`, `Slasken: ${inlagd}`,
    ...FASTA.map((bakgrund) => `Bakgrunden ${bakgrund.namn}: ${inlagd}`), `Riggen: ${inlagd}`, `Standarddealern: ${inlagd}`,
    `Scenen ${STARTSCEN.namn}: ${inlagd}`, ...VANTAR,
  ];
  const forst = kor(ID.konton.scout);
  assert.deepEqual([forst.kod, forst.ut.trim().split(/\r?\n/)], [0, rader('inlagt', 'inlagd')]);
  const { godkand, brister } = await scenen();
  assert.deepEqual([godkand, brister], [true, []]);
  assert.deepEqual(await filerna(), filerFore, 'ingen annan fil är registrerad');
  const { rows: riggfilen } = await databas.admin.query('SELECT kind, store FROM studio.assets WHERE id = $1', [RIGG.filId]);
  assert.deepEqual(riggfilen, [{ kind: 'rigg', store: 'repo' }]);
  assert.deepEqual(await readdir(mapp), ['ca.crt'], 'ingen fil är skriven');
  // Scenerna med dockan väntar, så bara startscenen är ny.
  const nyaScener = (await databas.admin.query('SELECT id FROM studio.scenes WHERE id <> ALL ($1::uuid[])', [Object.values(ID.scener)])).rows;
  assert.deepEqual(nyaScener, [{ id: STARTSCEN.sceneId }]);
  const nyaVersioner = (await databas.admin.query('SELECT scene_id FROM studio.scene_versions WHERE scene_id <> ALL ($1::uuid[])', [Object.values(ID.scener)])).rows;
  assert.deepEqual(nyaVersioner, [{ scene_id: STARTSCEN.sceneId }]);

  const efter = await allt(databas.admin, mapp);
  const igen = kor(ID.konton.scout);
  assert.deepEqual([igen.kod, igen.ut.trim().split(/\r?\n/)], [0, rader('fanns redan', 'fanns redan')]);
  assert.deepEqual(await allt(databas.admin, mapp), efter);
});
