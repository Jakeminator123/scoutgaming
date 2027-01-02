// Klippen ur en tagning, film/kapa.ts i dealerworkern: node verktyg/prov.ts prov/klick/startat/film
// FFmpeg ritar filmerna själv: ett grönt fält med en grå ruta mitt i, och ingen människa. Rutan blir ljusare för varje bild, så att
// klippets rutor säger vilka bilder de är tagna ur. Jobbet runt om provas i dealerworkern, med en riktig databas.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { GRONT as SKARMEN } from '@scout/innehall-bakgrunder/fasta';
import { lasFilm } from '@scout/tjanster-dealerworker/film/ffmpeg';
import { kapaFilmen, type Kapled } from '@scout/tjanster-dealerworker/film/kapa';

const FINNS = ['ffmpeg', 'ffprobe'].every((program) => spawnSync(program, ['-version']).status === 0);
// I CI hoppas inget över: saknas programmet där blir proven röda.
const val = { skip: !FINNS && !process.env.CI && 'FFmpeg finns inte på datorn' };

const mapp = mkdtempSync(join(tmpdir(), 'scout-klippen-'));
after(() => rmSync(mapp, { recursive: true, force: true }));
const korning = { mapp, tid: 120_000 };
const vag = (namn: string): string => join(mapp, namn);
const ffmpeg = (...argument: string[]): Buffer => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...argument], { cwd: mapp, maxBuffer: 64 * 1024 * 1024 });

const ANTAL = 30;
const BILD = { bredd: 160, hojd: 90 };
const GRON = [...Buffer.from(SKARMEN.slice(1), 'hex')];
const GRONT = { form: 1, kolumner: 1, rader: 1, farger: GRON } as const;
/** Rutans ljus i bild n. Aldrig nära svart, för mörkt intill det gröna kan vara en skugga. */
const ljuset = (n: number): number => 60 + 6 * n;
const [VANSTER, HOGER, OVRE, NEDRE] = [60, 99, 30, 59];

/** Ett plagg i en annan grön ton än skärmen. Skärmens egen hade varit en glipa att se igenom, och den får finnas. */
const PLAGG = [120, 200, 30] as const;
/** I bilderna `hal` har den grå rutan ett grönt plagg på sig. */
function rita(namn: string, hal: readonly [number, number] | null = null): string {
  const inne = (kant: number): string => `between(X,${VANSTER + kant},${HOGER - kant})*between(Y,${OVRE + kant},${NEDRE - kant})`;
  const fargen = (i: 0 | 1 | 2): string => {
    const gratt = hal ? `if(between(N,${hal[0]},${hal[1]})*${inne(6)},${PLAGG[i]},60+6*N)` : '60+6*N';
    return `'if(${inne(0)},${gratt},${GRON[i]})'`;
  };
  const bild = `color=black:s=${BILD.bredd}x${BILD.hojd}:r=30000/1001,format=gbrp,geq=r=${fargen(0)}:g=${fargen(1)}:b=${fargen(2)}`;
  ffmpeg('-f', 'lavfi', '-i', bild, '-frames:v', String(ANTAL), '-c:v', 'libx264', '-crf', '4', '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough', vag(namn));
  return vag(namn);
}

type Svar = { readonly nr: number; readonly film: Uint8Array | null };
async function kapa(fil: string, led: readonly Kapled[]): Promise<readonly Svar[]> {
  const svar: Svar[] = [];
  await kapaFilmen(fil, { gront: GRONT, bild: BILD, bilderPerSekund: 30, led }, korning, async (nr, film) => void svar.push({ nr, film }));
  return svar;
}

/** Klippets rutor som rgb, var och en dubbelt så hög som bilden: dealern på svart överst och masken under. */
function rutorna(film: Uint8Array): readonly Buffer[] {
  writeFileSync(vag('klippet.mp4'), film);
  const punkter = ffmpeg('-i', vag('klippet.mp4'), '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
  const storlek = BILD.bredd * BILD.hojd * 2 * 3;
  assert.equal(punkter.length % storlek, 0, 'klippets mått');
  return Array.from({ length: punkter.length / storlek }, (_, i) => punkter.subarray(i * storlek, (i + 1) * storlek));
}
const punkten = (ruta: Buffer, x: number, y: number): readonly number[] => [...ruta.subarray((y * BILD.bredd + x) * 3, (y * BILD.bredd + x) * 3 + 3)];
const nara = (punkt: readonly number[], tal: number, vad: string): void => assert.ok(punkt.every((ett) => Math.abs(ett - tal) <= 3), `${vad}: ${punkt} i stället för ${tal}`);
/** Vilka bilder i filmen klippets rutor är tagna ur. */
const bilderna = ({ film }: Svar): readonly number[] => rutorna(film!).map((ruta) => Math.round((punkten(ruta, 80, 45)[1]! - 60) / 6));
const foljd = (forsta: number, sista: number): readonly number[] => Array.from({ length: sista - forsta + 1 }, (_, i) => forsta + i);

/** Led 1 och 2 delar ruta 9, och mellan led 2 och 3 finns rutor som inget klipp tar. */
const LEDEN: readonly Kapled[] = [{ nr: 1, forsta: 2, sista: 9 }, { nr: 2, forsta: 9, sista: 15 }, { nr: 4, forsta: 18, sista: 28 }];

test('varje klipp har precis sina rutor, skarvrutan finns i båda, och masken ligger under bilden', val, async () => {
  const svar = await kapa(rita('hel.mp4'), LEDEN);
  assert.deepEqual(svar.map(({ nr }) => nr), [1, 2, 4], 'ledens egna nummer, i ordning');
  for (const [i, { forsta, sista }] of LEDEN.entries()) assert.deepEqual(bilderna(svar[i]!), foljd(forsta, sista), `klipp ${i + 1}`);

  writeFileSync(vag('fakta.mp4'), svar[0]!.film!);
  assert.deepEqual(await lasFilm(vag('fakta.mp4'), korning), {
    bredd: BILD.bredd, hojd: 2 * BILD.hojd, rutor: 8, takt: { taljare: 30, namnare: 1 }, jamnTakt: true, ljud: false,
  });
  for (const [i, ruta] of rutorna(svar[1]!.film!).entries()) {
    nara(punkten(ruta, 80, 45), ljuset(9 + i), 'dealern');
    nara(punkten(ruta, 10, 10), 0, 'bakgrunden är svart');
    nara(punkten(ruta, 80, BILD.hojd + 45), 255, 'masken på dealern');
    nara(punkten(ruta, 10, BILD.hojd + 10), 0, 'masken på bakgrunden');
  }
});

test('samma led ger samma byte i ett nytt försök, också när bara det ledet läses', val, async () => {
  const fil = rita('igen.mp4');
  const [, forst] = await kapa(fil, LEDEN);
  const [ensamt] = await kapa(fil, [LEDEN[1]!]);
  assert.ok(Buffer.from(forst!.film!).equals(ensamt!.film!));
});

test('ett led med hål ger inget klipp, och de andra blir klara också när hålet är sist', val, async () => {
  const mitt = await kapa(rita('hal.mp4', [11, 12]), LEDEN);
  assert.deepEqual(mitt.map(({ nr, film }) => [nr, film === null]), [[1, false], [2, true], [4, false]]);
  assert.deepEqual(bilderna(mitt[2]!), foljd(18, 28));
  const sist = await kapa(rita('hal-sist.mp4', [20, 21]), LEDEN);
  assert.deepEqual(sist.map(({ film }) => film === null), [false, false, true]);
  assert.deepEqual(readdirSync(mapp).filter((namn) => namn.startsWith('klipp-')), [], 'inget klipp ligger kvar i mappen');
});

test('ett fel när klippet sparas går ut som det är, och nästa klipp görs aldrig', val, async () => {
  const fel = new Error('klippet gick inte att spara');
  const gjorda: number[] = [];
  const svar = kapaFilmen(rita('fel.mp4'), { gront: GRONT, bild: BILD, bilderPerSekund: 30, led: LEDEN }, korning, async (nr) => {
    gjorda.push(nr);
    throw fel;
  });
  await assert.rejects(svar, (kastat) => kastat === fel);
  assert.deepEqual(gjorda, [1]);
});

test('en trasig film och en film som är för kort duger inte, och ett avbrott är inget fel på filmen', val, async () => {
  const underlag = { name: 'Jobbstopp', kod: 'underlag', message: 'underlag' };
  const fil = rita('kort.mp4');
  await assert.rejects(kapa(fil, [{ nr: 1, forsta: 20, sista: ANTAL }]), underlag);
  await assert.rejects(kapaFilmen(fil, { gront: GRONT, bild: BILD, bilderPerSekund: 30, led: LEDEN }, { ...korning, avbryt: AbortSignal.abort() }, async () => {}),
    { name: 'Stegfel', skal: 'avbrutet' });
  truncateSync(fil, 2_000);
  await assert.rejects(kapa(fil, LEDEN), underlag);
});
