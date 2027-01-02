// Byggkedjan i Python, i avbilden: node tjanster/dealerworker/python/prov/kedjan.ts, från repots rot
//
// Jobbet pythonkedjan i CI. Bygger samma avbild som jobbet dealerworker, visar att nätet är stängt för varje Pythonsteg, kör
// förlagans egna prov, och kör steget kropp på en docka som provet gör själv. Tiden och minnet skrivs ut. Kräver docker, som
// finns på CI:s Linux.
//
// Ingen bild och ingen film av en person ligger bakom dockan, och alla containrar är utan nät. Inget läses ur miljön.
import { spawn, spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { PLATSER } from '../kor.ts';
import type { Kroppsmatt } from './kroppsprov.ts';

/** Kortare än jobbets tio minuter, så att steget som hängde får ett namn. Provet i verktyg/ci.test.ts håller det. */
export const LANGSTA_TID = 540_000;
/** Tjänstens maskin: 2 GB utan växlingsminne och en kärna. */
export const MASKINEN = ['--memory', '2g', '--memory-swap', '2g', '--cpus', '1'] as const;
const MINNE = 2 * 1024 ** 3;

const ROT = dirname(join(import.meta.dirname, '../../../../package.json'));

const AVBILD = 'scout-dealerworker:kedjan';
const VOLYM = 'scout-dealerworker-kedjan';
const PROVEN = 'tjanster/dealerworker/python/prov';
/** Bara det här ur miljön följer med till docker. */
const FAR_FOLJA_MED = ['PATH', 'HOME', 'TMPDIR', 'XDG_RUNTIME_DIR', 'DOCKER_HOST', 'DOCKER_CONFIG', 'DOCKER_CONTEXT'];
const MILJO = Object.fromEntries(FAR_FOLJA_MED.flatMap((namn) => (process.env[namn] === undefined ? [] : [[namn, process.env[namn]]])));

class Provfel extends Error {}
const containrar = new Set<string>();

type Svar = { kod: number | null; ut: string; svar: string };
async function docker(argument: readonly string[], { visa = false, tidMs = 60_000 } = {}): Promise<Svar> {
  const ror = visa ? 'inherit' : 'pipe';
  const barn = spawn('docker', argument, { cwd: ROT, env: MILJO, stdio: ['ignore', ror, ror], windowsHide: true });
  let [ut, svar] = ['', ''];
  barn.stdout?.setEncoding('utf8').on('data', (bit: string) => {
    ut += bit;
    svar += bit;
  });
  barn.stderr?.setEncoding('utf8').on('data', (bit: string) => (ut += bit));
  const klocka = setTimeout(() => barn.kill('SIGKILL'), tidMs);
  const kod = await new Promise<number | null>((klar) => void barn.once('close', klar).once('error', () => klar(null)));
  clearTimeout(klocka);
  return { kod, ut, svar };
}

/** Kör ett prov i avbilden, utan nät. Proven ligger aldrig i avbilden: de monteras in på sin plats, skrivskyddade. Svaret är sista raden som är JSON. */
async function iAvbilden<T>(namn: string, kommando: readonly string[], { flaggor = [] as readonly string[], tidMs = 120_000 } = {}): Promise<T> {
  const container = `scout-dealerworker-kedjan-${namn}`;
  containrar.add(container);
  const monterat = ['--volume', `${join(ROT, PROVEN)}:/app/${PROVEN}:ro`, '--volume', `${VOLYM}:/data`];
  const { kod, ut, svar } = await docker(['run', '--name', container, '--network', 'none', ...monterat, ...flaggor, AVBILD, ...kommando], { tidMs });
  if (kod !== 0) {
    const tog = (await docker(['inspect', '--format', '{{.State.OOMKilled}}', container])).svar.trim() === 'true';
    throw new Provfel(`${namn} ${kod === null ? `blev inte klart på ${tidMs / 1000} sekunder` : `slutade med ${kod}`}. Minnet ${tog ? 'tog slut' : 'tog inte slut'}.\n${ut}`);
  }
  const rad = svar.trim().split('\n').at(-1) ?? '';
  try {
    return JSON.parse(rad.replace(/^SVAR /, '')) as T;
  } catch {
    throw new Provfel(`${namn} svarade inte med en rad JSON:\n${ut}`);
  }
}

const tal = (varde: number, delat: number): string => (varde / delat).toFixed(1).replace('.', ',');
const PYTHON = [PLATSER.rigg, '-I', '-B'];
const prov = (fil: string): string => `/app/${PROVEN}/${fil}`;

/** Stegen i ordning. Varje steg ger raden som skrivs ut. */
const STEGEN: readonly (readonly [namn: string, kor: () => Promise<string>])[] = [
  ['bygger avbilden', async () => {
    const bygge = await docker(['build', '--file', 'tjanster/dealerworker/Dockerfile', '--tag', AVBILD, '.'], { visa: true, tidMs: 360_000 });
    if (bygge.kod !== 0) throw new Provfel('Avbilden gick inte att bygga. Felet står ovanför.');
    // En ny volym får samma ägare som /data i avbilden, så användaren node får skriva i den.
    await docker(['volume', 'create', VOLYM]);
    return 'Avbilden är byggd.';
  }],
  ['prövar att nätet är stängt', async () => {
    const { program, vagar } = await iAvbilden<{ program: number; vagar: number }>('nat', [...PYTHON, prov('natprov.py'), PLATSER.matning]);
    return `Nätet: ${vagar} vägar ut är stängda i ${program} Pythonmiljöer. Utan spärren går de.`;
  }],
  ['prövar att ett steg startas utan nät', async () => {
    const { nekade } = await iAvbilden<{ nekade: number }>('dorren', ['node', prov('dorrprov.ts'), '/data']);
    return `Dörren: ett steg genom korSteg nekas nätet i ${nekade} Pythonmiljöer.`;
  }],
  ['kör förlagans egna prov', async () => {
    const svar = await iAvbilden<{ filer: number; prov: number }>('proven', [...PYTHON, prov('korprov.py')]);
    return `Förlagans prov: ${svar.prov} prov i ${svar.filer} filer.`;
  }],
  ['gör dockan', async () => {
    const svar = await iAvbilden<{ punkter: number; trianglar: number; byte: number }>('dockan', [...PYTHON, prov('pahittad_docka.py'), '/data/docka.glb', '/data/docka.json']);
    return `Dockan: ${svar.trianglar} trianglar, ${tal(svar.byte, 1e6)} MB.`;
  }],
  ['bygger kropp och skelett', async () => {
    const svar = await iAvbilden<Kroppsmatt>('kropp', ['node', prov('kroppsprov.ts'), '/data'], { flaggor: MASKINEN, tidMs: 420_000 });
    return [
      `Kropp och skelett: ${svar.leder} leder och ${svar.ansiktsformer} ansiktsformer. Längst från sin plats sitter ${svar.langst.led}, ${tal(svar.langst.ifran, 0.001)} mm.`,
      `Tid och minne: ${tal(svar.ms, 1000)} s med en kärna, högst ${svar.minne === null ? 'okänt' : tal(svar.minne, 1e6)} MB i containern av ${tal(MINNE, 1e6)}.`,
      ...svar.steg.map(({ steg, sekunder }) => `  ${steg}: ${tal(sekunder, 1)} s`),
    ].join('\n');
  }],
];

if (import.meta.main) {
  let nu = 'start';
  const stada = (): void => {
    if (containrar.size > 0) spawnSync('docker', ['rm', '--force', ...containrar], { env: MILJO, stdio: 'ignore', timeout: 30_000 });
    spawnSync('docker', ['volume', 'rm', '--force', VOLYM], { env: MILJO, stdio: 'ignore', timeout: 30_000 });
  };
  setTimeout(() => {
    console.error(`Jobbet blev inte klart på ${LANGSTA_TID / 60_000} minuter. Det stod i steget: ${nu}.`);
    stada();
    process.exit(1);
  }, LANGSTA_TID).unref();
  try {
    for (const [namn, kor] of STEGEN) {
      console.log(`\n== ${(nu = namn)}`);
      const start = performance.now();
      console.log(`${await kor()}\n(${tal(performance.now() - start, 1000)} s)`);
    }
    console.log('\nKedjan är grön.');
  } catch (fel) {
    console.error(fel instanceof Provfel ? `\nFel i steget ${nu}: ${fel.message}` : `\nOväntat fel i steget ${nu}: ${(fel as Error)?.stack}`);
    process.exitCode = 1;
  } finally {
    stada();
  }
}
