// Proven av kommandot som filmar dockan: node verktyg/prov.ts prov/klick/startat/film
// Rutorna är påhittade, så att bara FFmpeg behövs: ruta n är en vit rand vars plats säger n. Sist ritar Chrome provdockan på riktigt.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { after, test, type TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { Fyrhorning, KortId } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { overTaket } from '@scout/innehall-filmklipp/kontroll';
import { kortIRuta } from '@scout/innehall-filmklipp/kortspar';
import { lasFilm, medRutor } from '@scout/tjanster-dealerworker/film/ffmpeg';
import { filmaDockan, lasFilmmapp, planeraTagning, type Ritare } from '@scout/tjanster-dealerworker/filma';
import { lasDockfiler } from '@scout/tjanster-dealerworker/jobb/dockan';
import { filma, lasVal, oppnaRitare } from '../../filma-dockan.ts';
import { provbord } from '../../provdocka/index.ts';
import { skrivDockmapp } from '../../startprogram/dockmapp.ts';

const FINNS = ['ffmpeg', 'ffprobe'].every((program) => spawnSync(program, ['-version']).status === 0);
// I CI hoppas inget över: saknas programmet där blir proven röda.
const val = { skip: !FINNS && !process.env.CI && 'FFmpeg finns inte på datorn' };

const rot = await mkdtemp(join(tmpdir(), 'scout-filma-prov-'));
after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
const ny = async (namn: string): Promise<string> => {
  await mkdir(join(rot, namn));
  return join(rot, namn);
};
const korning = { mapp: await ny('hemma'), tid: 180_000 };
const dockmappen = await ny('docka');
await skrivDockmapp(dockmappen);
const docka = await lasDockfiler(dockmappen);

const BILD = { bredd: 1280, hojd: 720 };
const RAND = 5;

/** Ruta n har en rand från punkt 5n. `vid` körs före varje ruta. */
function pahittad(vid: (nr: number) => void = () => {}): Ritare {
  let nr = 0;
  return async () => {
    vid(nr);
    const ut = new Uint8Array(BILD.bredd * BILD.hojd * 4);
    for (let y = 300; y < 420; y++) ut.fill(255, (y * BILD.bredd + nr * RAND) * 4, (y * BILD.bredd + (nr + 1) * RAND) * 4);
    nr += 1;
    return ut;
  };
}

/** Numren på rutorna i filmen, lästa ur bilden och ur masken. */
function lasNummer(fil: string, rutor: number): Promise<number[]> {
  return medRutor(fil, { bredd: BILD.bredd, hojd: BILD.hojd * 2, fran: 0, till: rutor - 1, form: 'gray' }, korning, async (alla) => {
    const svar: number[] = [];
    for await (const ruta of alla) {
      const [iBilden, iMasken] = [360, BILD.hojd + 360].map((y) => {
        const ljusa = [...ruta.subarray(y * BILD.bredd, (y + 1) * BILD.bredd).entries()].filter(([, ljus]) => ljus > 128).map(([x]) => x);
        return Math.round((ljusa.reduce((summa, x) => summa + x, 0) / ljusa.length - (RAND - 1) / 2) / RAND);
      });
      assert.equal(iBilden, iMasken, 'bilden och masken är inte samma ruta');
      svar.push(iBilden!);
    }
    return svar;
  });
}

// Filmen görs en gång, och de andra fallen får en kopia: en hel tagning är det som tar tid.
const filmen = join(rot, 'film');
let gjord: ReturnType<typeof filmaDockan> | undefined;
let sist: readonly number[] = [];
const enFilm = (): ReturnType<typeof filmaDockan> => (gjord ??= filmaDockan({ docka, ut: filmen, rita: pahittad(), korning, vidRuta: (...nu) => void (sist = nu) }));
async function kopia(ut: string): ReturnType<typeof lasFilmmapp> {
  await enFilm();
  await cp(filmen, ut, { recursive: true });
  return lasFilmmapp(ut);
}

const fran = (forsta: number, sista: number): number[] => Array.from({ length: sista - forsta + 1 }, (_, i) => forsta + i);

test('fyra klipp ur en enda tagning: ändarna är tagningens rutor, och samma docka ger samma filer', val, async () => {
  const post = await enFilm();
  const { rutor } = post.uppgift;
  assert.deepEqual(sist, [rutor, rutor]);
  assert.deepEqual(await lasNummer(join(filmen, 'tagning.mp4'), rutor), fran(0, rutor - 1));

  const last = await lasFilmmapp(filmen);
  assert.deepEqual(last.post, post);
  assert.equal(last.klipp.length, 4);
  let skarv = 0;
  for (const [i, { namn, uppgift: { klipp, spar } }] of last.klipp.entries()) {
    const plats = i + 1;
    const rad = docka.bakade.find(({ rad: { handling, mal } }) => handling === 'ge-kort' && mal.plats === plats && mal.kort === 1)!.rad;
    const { forsta, sista } = klipp.tagning!;
    // Klippen har skarvrutan gemensam, och allt om ankarna kommer ur rörelsen.
    assert.equal(forsta, skarv, namn);
    skarv = sista;
    assert.deepEqual([klipp.plats, klipp.hand, klipp.kort, klipp.rutor, klipp.fran, klipp.till], [plats, 1, 1, rad.rutor, rad.fran, rad.till]);
    assert.deepEqual([klipp.metod, klipp.kvalitet, klipp.genomskinlighet, overTaket(klipp)], ['docka-filmad', null, 'mask', false]);
    const fakta = await lasFilm(join(filmen, `${namn}.mp4`), korning);
    assert.deepEqual([fakta.bredd, fakta.hojd, fakta.rutor, fakta.takt, fakta.jamnTakt], [1280, 1440, rad.rutor, { taljare: 30, namnare: 1 }, true]);
    assert.deepEqual(await lasNummer(join(filmen, `${namn}.mp4`), rad.rutor), fran(forsta, sista), namn);
    // Där kortet släpps ligger det på sin plats på bordet.
    const ligger = kortIRuta(spar!, 1, klipp.slappruta!)!;
    for (const [nr, horn] of kortHorn(kortplats(`P${plats}H1C1` as KortId)).entries()) {
      assert.ok(Math.hypot(ligger[nr]![0] - horn[0], ligger[nr]![2] - horn[2]) < 0.005, `${namn}: kortet ligger fel`);
    }
  }
  assert.equal(skarv, rutor - 1);

  // En gång till på samma plats: posten har alla filernas avtryck, och inget ligger kvar bredvid.
  assert.deepEqual(await filmaDockan({ docka, ut: filmen, rita: pahittad(), korning }), post);
  assert.deepEqual(await readdir(rot).then((alla) => alla.filter((namn) => namn.startsWith('film'))), ['film']);
});

test('ett fel, ett avbrott och en körning som dog lämnar inget halvt, och den förra filmen är orörd', val, async () => {
  const plats = await ny('avbrott');
  const ut = join(plats, 'film');
  const resten = `${ut}.halv-${randomUUID()}`;
  await mkdir(resten);
  await writeFile(join(resten, 'tagning.mp4'), 'halv');
  const trasig = { docka, ut, korning, rita: pahittad((nr) => assert.ok(nr < 5, 'ritaren dog')) };
  await assert.rejects(filmaDockan(trasig), /ritaren dog/);
  assert.deepEqual(await readdir(plats), []);

  const forra = await kopia(ut);
  await assert.rejects(filmaDockan(trasig), /ritaren dog/);
  const stopp = new AbortController();
  const rita = pahittad((nr) => void (nr === 5 && stopp.abort()));
  await assert.rejects(filmaDockan({ docka, ut, rita, korning: { ...korning, avbryt: stopp.signal } }));
  // En ruta i fel storlek är också ett fel, aldrig en film som ser konstig ut.
  await assert.rejects(filmaDockan({ docka, ut, rita: async () => new Uint8Array(4), korning }), /4 byte/);
  assert.deepEqual(await readdir(plats), ['film']);
  assert.deepEqual(await lasFilmmapp(ut), forra);

  // Datorn stängdes av precis när den förra filmen hade flyttats undan: nästa körning lägger tillbaka den.
  await rename(ut, `${ut}.gammal-${randomUUID()}`);
  await assert.rejects(filmaDockan(trasig), /ritaren dog/);
  assert.deepEqual(await lasFilmmapp(ut), forra);
});

test('något annat än en filmmapp skrivs aldrig över, och en mapp som är ändrad går inte att läsa', val, async () => {
  const annat = await ny('annat');
  await writeFile(join(annat, 'anteckning.txt'), 'kvar');
  await assert.rejects(filmaDockan({ docka, ut: annat, rita: () => assert.fail('ritade'), korning }), /något annat än en film/);
  assert.deepEqual(await readdir(annat), ['anteckning.txt']);
  // Filmer ligger aldrig i Git, så platsen har inget förval.
  assert.throws(() => lasVal([]), /Säg var filmen ska ligga/);
  await assert.rejects(filma({ ut: join(import.meta.dirname, 'film') }, () => {}), /ligger i repot/);

  const ut = join(rot, 'andrad');
  const { klipp: [forsta] } = await kopia(ut);
  await writeFile(join(ut, `${forsta!.namn}.mp4`), 'en annan film');
  await assert.rejects(lasFilmmapp(ut), (fel: Error) => /annan än den som uppgifterna gäller/.test(fel.message) && !fel.message.includes(forsta!.namn));
  await rm(join(ut, `${forsta!.namn}.mp4`));
  await assert.rejects(lasFilmmapp(ut), /saknas/);
});

/** Laddas före kommandot. Ett meddelande är Ctrl+C: Windows har ingen signal som går att skicka till en annan process. */
const CTRL_C = `data:text/javascript,${encodeURIComponent("process.on('message', () => process.emit('SIGINT')); process.channel.unref();")}`;

test('Ctrl+C mitt i filmningen: kommandot städar själv, både bredvid platsen och i datorns mapp för tillfälliga filer', val, async (t) => {
  const [plats, tillfalligt] = [await ny('ctrl-c'), await ny('tillfalligt')];
  const barn = spawn(process.execPath, ['--import', CTRL_C, join(import.meta.dirname, '../../filma-dockan.ts'), '--ut', join(plats, 'film')], {
    env: { ...process.env, TEMP: tillfalligt, TMP: tillfalligt, TMPDIR: tillfalligt }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], windowsHide: true,
  });
  t.after(() => barn.kill('SIGKILL'));
  let sagt = '';
  for (const ror of [barn.stdout!, barn.stderr!]) ror.setEncoding('utf8').on('data', (bit: string) => void (sagt += bit));
  const slut = once(barn, 'close') as Promise<[number | null]>;
  const egna = async (): Promise<string[]> => (await readdir(tillfalligt)).filter((namn) => namn.startsWith('scout-filma-'));

  // Den första rutan är på väg in i filmen när den halva mappen har en fil.
  const filmar = async (): Promise<boolean> => {
    const [halv] = await readdir(plats);
    return halv !== undefined && (await readdir(join(plats, halv))).length > 0;
  };
  while (barn.exitCode === null && !(await filmar())) await setTimeout(50);
  if (!process.env.CI && /behöver Google Chrome/.test(sagt)) return t.skip('Chrome finns inte på datorn');
  assert.equal(barn.exitCode, null, `kommandot slutade före avbrottet: ${sagt}`);
  assert.equal((await egna()).length, 1);
  barn.send('Ctrl+C');
  const [kod] = await slut;
  assert.equal(kod, 1, sagt);
  assert.match(sagt, /Avbryter och städar …\s+Filmningen avbröts\. Ingen ny film är sparad\.\s*$/);
  assert.deepEqual([await readdir(plats), await egna()], [[], []], 'något halvt ligger kvar');
});

/** Chrome med provdockan, eller null på en dator som inte har den. I CI är det ett fel. */
async function chrome(t: TestContext): Promise<Ritare | null> {
  try {
    const { rita, stang } = await oppnaRitare({ docka: docka.docka.innehall, bord: provbord(), bild: BILD });
    t.after(stang);
    return rita;
  } catch (fel) {
    if (process.env.CI || !/behöver Google Chrome/.test(String(fel))) throw fel;
    t.skip('Chrome finns inte på datorn');
    return null;
  }
}

test('Chrome ritar dockan utan bakgrund: hon syns, skuggan är halv, och kortet framför henne är ett hål', async (t) => {
  const rita = await chrome(t);
  if (!rita) return;
  const { rutor: [ruta] } = await planeraTagning(docka);
  const punkt = (bild: Uint8Array, x: number, y: number): readonly number[] => [...bild.subarray((y * BILD.bredd + x) * 4, (y * BILD.bredd + x) * 4 + 4)];
  const utan = await rita({ stallning: ruta!.stallning, kort: null });
  assert.equal(utan.length, BILD.bredd * BILD.hojd * 4);
  for (const [x, y] of [[0, 0], [1279, 0], [0, 719], [1279, 719], [640, 600]] as const) assert.deepEqual(punkt(utan, x, y), [0, 0, 0, 0], `${x}, ${y}`);

  // Ett kort upprätt mitt framför bröstet.
  const [x, y, z] = [0, 0.14, -1.5];
  const { bredd, hojd } = MATT.kort;
  const kort: Fyrhorning = [[x - bredd / 2, y - hojd / 2, z], [x + bredd / 2, y - hojd / 2, z], [x + bredd / 2, y + hojd / 2, z], [x - bredd / 2, y + hojd / 2, z]];
  const mitt = tillBild([x, y, z], MATT.kamera)!;
  const [px, py] = [mitt.x, mitt.y].map((v) => Math.round((v * BILD.bredd) / MATT.kamera.bild.bredd)) as [number, number];
  const med = await rita({ stallning: ruta!.stallning, kort });
  assert.equal(punkt(utan, px, py)[3], 255, 'dealern syns inte');
  assert.deepEqual(punkt(med, px, py), [0, 0, 0, 0], 'kortet är inget hål');
  assert.equal(punkt(med, px, py - 90)[3], 255, 'hålet är större än kortet');

  // Skuggan på bordet är svart och delvis täckt.
  let skugga = 0;
  for (let i = 0; i < utan.length; i += 4) if (utan[i + 3]! > 60 && utan[i + 3]! < 100 && utan[i]! + utan[i + 1]! + utan[i + 2]! === 0) skugga += 1;
  assert.ok(skugga > 500, `bara ${skugga} punkter har skugga`);
  // Samma ruta en gång till är samma bild, också efter en annan.
  assert.deepEqual(await rita({ stallning: ruta!.stallning, kort: null }), utan);
});
