// Filmläsningen till en tagning, film/tagningen.ts i dealerworkern: node verktyg/prov.ts prov/klick/startat/film
// FFmpeg ritar filmerna själv: ett grönt fält med en ruta mitt i, och ingen människa. Rutan blir ljusare för varje bild, så att en
// stillbild säger vilken bild den är tagen ur. Jobbet runt om provas i dealerworkern, med en riktig databas.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { lasFilmfil } from '@scout/innehall-filmklipp/filmfil';
import { valjStillbilder } from '@scout/innehall-filmklipp/stillbilder';
import { provaTagningsfilm } from '@scout/innehall-filmklipp/tagningsjobb';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasTagningsfilm } from '@scout/tjanster-dealerworker/film/tagningen';

const FINNS = ['ffmpeg', 'ffprobe'].every((program) => spawnSync(program, ['-version']).status === 0);
// I CI hoppas inget över: saknas programmet där blir proven röda.
const val = { skip: !FINNS && !process.env.CI && 'FFmpeg finns inte på datorn' };

const mapp = mkdtempSync(join(tmpdir(), 'scout-tagning-'));
after(() => rmSync(mapp, { recursive: true, force: true }));
const korning = { mapp, tid: 120_000 };
const vag = (namn: string): string => join(mapp, namn);
const ffmpeg = (...argument: string[]): Buffer => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...argument], { cwd: mapp, maxBuffer: 64 * 1024 * 1024 });

const ANTAL = 30;
const [GRON, GRA] = [`0x${GRONT.slice(1)}`, '0x808080'];
/** Bild n har rutans ljus 8n. Ritas liten och förstoras, för uttrycket räknas en gång per punkt. */
function rita(namn: string, { grund = GRON, matt = '1280:720', filter = '' }: { grund?: string; matt?: string; filter?: string } = {}): string {
  const mitten = (annars: string): string => `'if(between(X,60,99)*between(Y,30,59),8*N,${annars}(X,Y))'`;
  const bild = `color=${grund}:s=160x90:r=30000/1001,format=gbrp,geq=r=${mitten('r')}:g=${mitten('g')}:b=${mitten('b')},scale=${matt}:flags=neighbor${filter}`;
  ffmpeg('-f', 'lavfi', '-i', bild, '-frames:v', String(ANTAL), '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough', vag(namn));
  return vag(namn);
}

/** Prövar stillbildens mått och svarar med vilken ruta i filmen den är tagen ur. */
function lasBild(webp: Uint8Array, bredd: number, hojd: number): number {
  writeFileSync(vag('bild.webp'), webp);
  const punkter = ffmpeg('-i', vag('bild.webp'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
  assert.equal(punkter.length, bredd * hojd * 3, 'bildens mått');
  return Math.round(punkter[(Math.floor(hojd / 2) * bredd + Math.floor(bredd / 2)) * 3 + 1]! / 8);
}

const underlag = (fil: string): Promise<void> => assert.rejects(lasTagningsfilm(fil, { foljd: [] }, korning), { name: 'Jobbstopp', kod: 'underlag', message: 'underlag' });

test('filmen blir fakta, det gröna, ett snitt och rätt bild på rätt ruta', val, async () => {
  const enFilm = LISTA.rader.find(({ handling }) => handling !== undefined)!;
  const { fakta: { gront, ...fakta }, snitt, bilder } = await lasTagningsfilm(rita('hel.mp4'), { foljd: [enFilm.avtryck] }, korning);
  assert.deepEqual(fakta, { rutor: ANTAL, bilderPerSekund: 30, bild: { bredd: 1280, hojd: 720 } }, '29,97 bilder per sekund blir 30, och alla rutor är kvar');
  assert.deepEqual(snitt?.led.map(({ forsta, sista, handling }) => [forsta, sista, handling]), [[0, ANTAL - 1, enFilm.handling]]);

  assert.deepEqual([gront?.kolumner, gront?.rader], [32, 18]);
  for (const [i, tal] of [...Buffer.from(GRONT.slice(1), 'hex')].entries()) assert.ok(Math.abs(gront!.farger[i]! - tal) <= 8, `färg ${i}: ${gront!.farger[i]}`);

  assert.deepEqual(bilder.map(({ ruta }) => ruta), valjStillbilder(ANTAL, snitt));
  assert.ok(bilder.some(({ ruta }) => ruta === 1) && bilder.some(({ ruta }) => ruta === ANTAL - 2), 'rutorna intill snitten');
  for (const { ruta, webp } of bilder) assert.equal(lasBild(webp, 640, 360), ruta);
});

test('en liten film förstoras inte, och utan grön bakgrund och följd saknas det gröna och snittet', val, async () => {
  const { fakta, snitt, bilder } = await lasTagningsfilm(rita('gra.mov', { grund: GRA, matt: '160:90' }), { foljd: [] }, korning);
  assert.deepEqual([fakta.gront, fakta.bild, snitt], [null, { bredd: 160, hojd: 90 }, null]);
  assert.equal(lasBild(bilder.at(-1)!.webp, 160, 90), ANTAL - 1);
});

/** Webbläsarens prövning, på samma fil. */
const iWebblasaren = async (fil: string): Promise<string | null> => {
  const allt = readFileSync(fil);
  return provaTagningsfilm(await lasFilmfil(allt.length, async (fran, langd) => allt.subarray(fran, fran + langd)));
};

test('en fast takt som filens tidsenhet avrundar duger både i webbläsaren och i jobbet', val, async () => {
  for (const [tidsenhet, takt] of [['1000', '24'], ['1000', '30'], ['600', '30000/1001']] as const) {
    const namn = `avrundad-${tidsenhet}-${takt.slice(0, 2)}.mp4`;
    ffmpeg('-f', 'lavfi', '-i', `color=${GRON}:s=160x90:r=${takt}`, '-frames:v', String(ANTAL), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-video_track_timescale', tidsenhet, vag(namn));
    assert.equal(await iWebblasaren(vag(namn)), null, namn);
    assert.equal((await lasTagningsfilm(vag(namn), { foljd: [] }, korning)).fakta.rutor, ANTAL, namn);
  }
});

test('ojämn takt, en trasig fil och en fil utan bild duger inte, och felet säger aldrig filens namn', val, async () => {
  const ojamn = rita('ojamn.mp4', { matt: '160:90', filter: ",setpts='(N+floor(N/3))/30/TB'" });
  await underlag(ojamn);
  assert.match((await iWebblasaren(ojamn))!, /ojämn takt/);
  const avhuggen = rita('avhuggen.mp4', { matt: '160:90' });
  truncateSync(avhuggen, 2_000);
  await underlag(avhuggen);
  writeFileSync(vag('text.mp4'), 'det här är ingen film');
  await underlag(vag('text.mp4'));
  ffmpeg('-f', 'lavfi', '-i', 'sine=d=1', vag('ljud.mp4'));
  await underlag(vag('ljud.mp4'));
});

test('ett avbrott är inget fel på filmen', val, async () => {
  const fil = rita('avbruten.mp4', { matt: '160:90' });
  await assert.rejects(lasTagningsfilm(fil, { foljd: [] }, { ...korning, avbryt: AbortSignal.abort() }), { name: 'Stegfel', skal: 'avbrutet' });
});
