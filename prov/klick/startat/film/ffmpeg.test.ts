// Proven av film/ffmpeg.ts i dealerworkern: node verktyg/prov.ts prov/klick/startat/film
// FFmpeg ritar filmerna själv i en tillfällig mapp. Varje ruta bär sitt nummer som en ljusnivå.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { lasFilm, medRutor, skrivFilm, type Filmfakta } from '@scout/tjanster-dealerworker/film/ffmpeg';

const FINNS = ['ffmpeg', 'ffprobe'].every((program) => spawnSync(program, ['-version']).status === 0);
// I CI hoppas inget över: saknas programmet där blir proven röda.
const val = { skip: !FINNS && !process.env.CI && 'FFmpeg finns inte på datorn' };

const mapp = mkdtempSync(join(tmpdir(), 'scout-film-'));
after(() => rmSync(mapp, { recursive: true, force: true }));
const korning = { mapp, tid: 60_000 };
const vag = (namn: string): string => join(mapp, namn);
const ffmpeg = (...argument: string[]): void => void execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...argument], { cwd: mapp });

const ANTAL = 30;
const MATT = { bredd: 64, hojd: 48 };
const HELA: Filmfakta = { ...MATT, rutor: ANTAL, takt: { taljare: 30, namnare: 1 }, jamnTakt: true, ljud: false };
/** Det filen får med sig från en telefon: ljud, plats och namn. */
const TELEFON = ['-f', 'lavfi', '-i', 'sine=d=1', '-metadata', 'location=+00.0000+000.0000/', '-metadata', 'title=provfilm'];

/** Ruta n har ljuset 16 + 7n i filmens skala, och den översta fjärdedelen är svart så att en vridning syns. */
function rita(namn: string, ...mer: string[]): string {
  const bild = `color=black:s=64x48:r=30:d=1,format=yuv420p,geq=lum='if(lt(Y,12),16,16+7*N)':cb=128:cr=128`;
  ffmpeg('-f', 'lavfi', '-i', bild, ...mer, '-c:v', 'libx264', '-crf', '4', '-color_range', 'tv', '-fps_mode', 'passthrough', vag(namn));
  return vag(namn);
}

/** Rutans nummer ur en punkt. En punkt i rgb och gray går från 0 till 255. */
const nummer = (ljus = -1): number => Math.round((ljus * 219) / 255 / 7);
/** Punkten mitt i bilden, som aldrig ligger i det svarta. */
const mitten = (ruta: Uint8Array): number => nummer(ruta[24 * 64 + 32]);
const fran = (forsta: number, sista: number): number[] => Array.from({ length: sista - forsta + 1 }, (_, i) => forsta + i);

/** Numren på rutorna som filmen ger. */
const lasNummer = (fil: string, forsta: number, sista: number): Promise<number[]> =>
  medRutor(fil, { ...MATT, fran: forsta, till: sista, form: 'gray' }, korning, async (rutor) => {
    const svar: number[] = [];
    for await (const ruta of rutor) {
      assert.equal(ruta.length, 64 * 48);
      svar.push(mitten(ruta));
    }
    return svar;
  });

async function* enfargade(antal: number, storlek = 64 * 48 * 3): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < antal; i += 1) yield new Uint8Array(storlek).fill(100);
}

test('jämn takt: uppgifterna stämmer, och första och sista rutan är de valda', val, async () => {
  const fil = rita('jamn.mp4', ...TELEFON);
  assert.deepEqual(await lasFilm(fil, korning), { ...HELA, ljud: true });
  for (const [forsta, sista] of [[0, 0], [7, 12], [29, 29], [0, 29]] as const) {
    assert.deepEqual(await lasNummer(fil, forsta, sista), fran(forsta, sista));
  }
});

test('ojämn takt, som från en telefon: samma rutor, och takten sägs vara ojämn', val, async () => {
  // Var tredje ruta följs av ett hål. I MKV säger filhuvudet ändå att takten är jämn.
  for (const namn of ['ojamn.mp4', 'ojamn.mkv']) {
    const fil = rita(namn, '-vf', "setpts='(N+floor(N/3))/30/TB'");
    const { rutor, jamnTakt } = await lasFilm(fil, korning);
    assert.deepEqual({ rutor, jamnTakt }, { rutor: ANTAL, jamnTakt: false }, namn);
    assert.deepEqual(await lasNummer(fil, 7, 12), fran(7, 12), namn);
  }
  // MKV avrundar tiderna till hela millisekunder. Det är ingen ojämn takt.
  assert.deepEqual(await lasFilm(rita('jamn.mkv'), korning), HELA);
});

test('en lång film: tiderna är mer än en megabyte text, och rutorna och takten stämmer ändå', val, async () => {
  // Samma sekund om och om igen utan ny kodning. Den fina tidsenheten gör varje tid lång, så 60 000 rutor räcker.
  const varv = 2_000;
  const fint = ['-video_track_timescale', '600000000'];
  ffmpeg('-stream_loop', String(varv - 1), '-i', rita('sekund.mp4', '-bf', '0', ...fint), '-c', 'copy', ...fint, vag('lang.mp4'));
  assert.deepEqual(await lasFilm(vag('lang.mp4'), { ...korning, tid: 300_000 }), { ...HELA, rutor: varv * ANTAL });
});

test('en vriden film får måtten och rutorna som man ser dem', val, async () => {
  ffmpeg('-display_rotation', '90', '-i', rita('ovriden.mp4'), '-c', 'copy', vag('vriden.mp4'));
  assert.deepEqual(await lasFilm(vag('vriden.mp4'), korning), { ...HELA, bredd: 48, hojd: 64 });
  const ruta = await medRutor(vag('vriden.mp4'), { bredd: 48, hojd: 64, fran: 20, till: 20, form: 'rgba' }, korning, async (rutor) => {
    for await (const enda of rutor) return enda;
    return assert.fail('Ingen ruta kom.');
  });
  assert.equal(ruta.length, 48 * 64 * 4);
  // Ett varv moturs: det svarta överst i filen ligger nu till vänster.
  const punkt = (x: number, y: number): number => nummer(ruta[(y * 48 + x) * 4]);
  assert.deepEqual([punkt(3, 4), punkt(3, 60), punkt(44, 4), punkt(44, 60)], [0, 0, 20, 20]);
});

test('slutar filmen före den sista valda rutan är det ett fel, och mottagaren blir aldrig klar', val, async () => {
  const fil = rita('kort.mp4');
  let mottagna = 0;
  let klar = false;
  const lasning = medRutor(fil, { ...MATT, fran: 25, till: 30, form: 'rgb24' }, korning, async (rutor) => {
    for await (const ruta of rutor) mottagna += ruta.length / (64 * 48 * 3);
    klar = true;
  });
  await assert.rejects(lasning, /5 rutor av 6/);
  assert.deepEqual([mottagna, klar], [5, false]);
  await assert.rejects(lasNummer(fil, 5, 4), /går inte att läsa/);
});

test('en spellista som heter .mp4 nekas, fast filmen den pekar på finns', val, async () => {
  rita('malet.mp4');
  writeFileSync(vag('concat.mp4'), 'ffconcat version 1.0\nfile malet.mp4\n');
  writeFileSync(vag('hls.mp4'), '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nmalet.mp4\n#EXT-X-ENDLIST\n');
  // Utan spärren läser programmet listan. Annars hade provet inte visat något.
  execFileSync('ffprobe', ['-v', 'error', 'concat.mp4'], { cwd: mapp });
  for (const namn of ['concat.mp4', 'hls.mp4']) {
    await assert.rejects(lasFilm(vag(namn), korning), { name: 'Stegfel', skal: 'slutkod' }, namn);
    await assert.rejects(lasNummer(vag(namn), 0, 0), { name: 'Stegfel', skal: 'slutkod' }, namn);
  }
});

test('in och ut: samma rutor i samma takt, utan ljud, plats och namn', val, async () => {
  const kalla = rita('kalla.mp4', ...TELEFON);
  const takt = { taljare: 30_000, namnare: 1001 };
  const antal = await medRutor(kalla, { ...MATT, fran: 3, till: 22, form: 'rgb24' }, korning, (rutor) =>
    skrivFilm(vag('klipp.mp4'), { ...MATT, takt, form: 'rgb24', crf: 4 }, rutor, korning),
  );
  assert.equal(antal, 20);
  assert.deepEqual(await lasFilm(vag('klipp.mp4'), korning), { ...HELA, rutor: 20, takt });
  assert.deepEqual(await lasNummer(vag('klipp.mp4'), 0, 19), fran(3, 22));

  const uppgifter = (fil: string): string => execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', fil], { encoding: 'utf8' });
  assert.match(uppgifter(kalla), /provfilm/);
  assert.match(uppgifter(kalla), /TAG:location/);
  assert.doesNotMatch(uppgifter(vag('klipp.mp4')), /provfilm|TAG:location/);
  for (const rad of ['codec_name=h264', 'pix_fmt=yuv420p', 'color_range=tv', 'color_space=bt709', 'color_transfer=bt709', 'color_primaries=bt709']) {
    assert.ok(uppgifter(vag('klipp.mp4')).split(/\r?\n/).includes(rad), rad);
  }
  // Början ligger före bilderna, så att filmen spelar medan den hämtas.
  const innehall = readFileSync(vag('klipp.mp4'));
  assert.ok(innehall.indexOf('moov') > 0 && innehall.indexOf('moov') < innehall.indexOf('mdat'));
});

test('ett fel eller ett avbrott lämnar ingen halv fil, och rör inte filmen som redan finns', val, async () => {
  const form = { ...MATT, takt: { taljare: 30, namnare: 1 }, form: 'rgb24', crf: 20 } as const;
  assert.equal(await skrivFilm(vag('hel.mp4'), form, enfargade(3), korning), 3);
  const fore = { filer: readdirSync(mapp).sort(), hel: readFileSync(vag('hel.mp4')) };

  async function* felStorlek(): AsyncGenerator<Uint8Array> {
    yield* enfargade(5);
    yield* enfargade(1, 64 * 48 * 3 - 1);
  }
  async function* trasig(): AsyncGenerator<Uint8Array> {
    yield* enfargade(5);
    throw new Error('källan gick sönder');
  }
  const avbrott = new AbortController();
  let halvaFiler = 0;
  async function* avbruten(): AsyncGenerator<Uint8Array> {
    yield* enfargade(5);
    // Filen skapas när kodaren har fått sina första rutor. Först då finns det något att städa.
    while (readdirSync(mapp).length === fore.filer.length) yield* enfargade(1);
    halvaFiler = readdirSync(mapp).filter((namn) => namn.endsWith('.tmp')).length;
    avbrott.abort();
    yield* enfargade(1);
  }
  await assert.rejects(skrivFilm(vag('hel.mp4'), form, felStorlek(), korning), /Ruta 5 har 9215 byte och inte 9216/);
  await assert.rejects(skrivFilm(vag('ny.mp4'), form, trasig(), korning), /källan gick sönder/);
  await assert.rejects(skrivFilm(vag('ny.mp4'), form, avbruten(), { ...korning, avbryt: avbrott.signal }), { skal: 'avbrutet' });
  await assert.rejects(skrivFilm(vag('ny.mp4'), form, enfargade(0), korning));
  assert.equal(halvaFiler, 1);
  assert.deepEqual({ filer: readdirSync(mapp).sort(), hel: readFileSync(vag('hel.mp4')) }, fore);
});
