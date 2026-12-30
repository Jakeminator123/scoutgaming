// Kör databasproven mot ett gemensamt kluster: node prov/databas/kor.ts [--del 2/4] [mapp ...]
// Utan mapp körs varje paket som har @scout/prov-databas bland sina beroenden, och prov/databas själv.
// Med --del körs var n:te fil, så att CI kan dela proven på flera jobb: delarna tar tillsammans varje fil en gång.
// Ett överhoppat prov, todo, ett avbrutet prov, en fil utan prov, en fil som avslutar sig i förtid och noll filer är fel.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { loggensFel, startaKluster } from './kluster.ts';
import { grundlagg } from './mall.ts';
import { rensadMiljo } from './miljo.ts';
import { MILJONAMN } from './provdatabas.ts';
import { kravHelKorning, type Utfall } from './utfall.ts';

const PAKET = '@scout/prov-databas';
const HOPPA_OVER = new Set(['node_modules', '.next', 'dist', '.git', '.vercel', '.claude', 'nystart']);
/**
 * Längsta tid för hela körningen. I CI är den kortare än jobbets tio minuter, så att filen som hänger får ett namn.
 * På en egen dator går flera arbetskopior ofta samtidigt, och samma prov tar då flera gånger så lång tid.
 */
const LANGSTA_TID = process.env.CI ? 540_000 : 1_500_000;
/** Gäller varje prov för sig. Node avbryter annars aldrig ett prov som väntar på något som inte kommer. */
const LANGSTA_PROV = 300_000;

/** Provfilerna i en mapp. Med stopp går sökningen inte in i ett annat paket. */
function provfilerI(rot: string, mapp: string, stopp = false): string[] {
  return readdirSync(join(rot, mapp), { withFileTypes: true }).flatMap((post) => {
    const sokvag = posix.join(mapp, post.name);
    if (post.isFile()) return post.name.endsWith('.test.ts') ? [sokvag] : [];
    if (!post.isDirectory() || HOPPA_OVER.has(post.name)) return [];
    return stopp && existsSync(join(rot, sokvag, 'package.json')) ? [] : provfilerI(rot, sokvag, stopp);
  });
}

function paketMedDatabas(rot: string, mapp = '.'): string[] {
  const har: string[] = [];
  const fil = join(rot, mapp, 'package.json');
  if (existsSync(fil)) {
    const paket = JSON.parse(readFileSync(fil, 'utf8')) as Record<string, Record<string, string> | undefined>;
    if (String(paket.name) === PAKET || paket.dependencies?.[PAKET] || paket.devDependencies?.[PAKET]) har.push(mapp);
  }
  for (const post of readdirSync(join(rot, mapp), { withFileTypes: true })) {
    if (post.isDirectory() && !HOPPA_OVER.has(post.name)) har.push(...paketMedDatabas(rot, posix.join(mapp, post.name)));
  }
  return har;
}

/** Kastar om en mapp ligger utanför repot, inte finns eller saknar provfil. En tom körning ser annars grön ut. */
export function hittaDatabasprov(rot: string, mappar: readonly string[] = []): string[] {
  const filer = new Set<string>();
  const valda = mappar.length > 0 ? mappar : paketMedDatabas(rot);
  for (const vald of valda) {
    const mapp = vald.replaceAll('\\', '/').replace(/\/+$/, '');
    if (!/^[\w.@[\]()/-]+$/.test(mapp) || /^[-/]|(?:^|\/)\.\.(?:\/|$)/.test(mapp)
      || mapp.split('/').some((del) => HOPPA_OVER.has(del))) throw new Error(`Ogiltig mapp: ${vald}`);
    if (!statSync(join(rot, mapp), { throwIfNoEntry: false })?.isDirectory()) throw new Error(`Mappen ${vald} finns inte.`);
    const hittade = provfilerI(rot, posix.normalize(mapp), mappar.length === 0);
    if (hittade.length === 0) throw new Error(`Hittade inga provfiler i ${vald}.`);
    for (const fil of hittade) filer.add(fil);
  }
  if (filer.size === 0) throw new Error('Hittade inga databasprov.');
  return [...filer].sort();
}

/**
 * Del i av n: var n:te fil ur den sorterade listan, från plats i. Delarna 1 till n tar tillsammans varje fil precis en
 * gång. En del utan filer är ett fel: en tom körning ser annars grön ut.
 */
export function valjDel(filer: readonly string[], del: string): string[] {
  const [, i, n] = /^([1-9]\d?)\/([1-9]\d?)$/.exec(del)?.map(Number) ?? [];
  if (i === undefined || n === undefined || i > n) throw new Error(`Ogiltig del: ${del}. Skriv till exempel --del 2/4.`);
  const valda = filer.filter((_, plats) => plats % n === i - 1);
  if (valda.length === 0) throw new Error(`Del ${del} har inga provfiler.`);
  return valda;
}

/** Kör filerna med node --test i rensad miljö och kräver att varje prov kördes och blev grönt. */
export async function korProvfiler(
  rot: string,
  filer: readonly string[],
  { miljo = {}, tyst = false }: { miljo?: Record<string, string>; tyst?: boolean } = {},
): Promise<Utfall> {
  if (filer.length === 0) throw new Error('Inga provfiler att köra.');
  const mapp = mkdtempSync(join(tmpdir(), 'scout-provrapport-'));
  const rapport = join(mapp, 'utfall');
  // Node läser argumenten som sökmönster. Utan skyddet hoppas ett prov i en mapp som [bord] över utan fel.
  const ordagrant = filer.map((fil) => fil.replace(/[?*()[\]]/g, '[$&]'));
  const barn = spawn(process.execPath, [
    '--test', `--test-timeout=${LANGSTA_PROV}`,
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    `--test-reporter=${new URL('./utfall.ts', import.meta.url).href}`, `--test-reporter-destination=${rapport}`,
    ...ordagrant,
  ], { cwd: rot, env: { ...rensadMiljo(), ...miljo }, stdio: ['ignore', tyst ? 'ignore' : 'inherit', 'inherit'], windowsHide: true });
  const klocka = setTimeout(() => barn.kill('SIGKILL'), LANGSTA_TID);
  try {
    const [kod, signal] = (await once(barn, 'exit')) as [number | null, string | null];
    const utfall = kravHelKorning(existsSync(rapport) ? readFileSync(rapport, 'utf8') : '', filer);
    if (kod !== 0) throw new Error(`node --test slutade med ${signal ?? kod}.`);
    return utfall;
  } finally {
    clearTimeout(klocka);
    rmSync(mapp, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function main(argument: readonly string[]): Promise<void> {
  const rot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const medDel = argument[0] === '--del';
  const alla = hittaDatabasprov(rot, argument.slice(medDel ? 2 : 0));
  const filer = medDel ? valjDel(alla, argument[1] ?? '') : alla;
  if (medDel) console.log(`Del ${argument[1]}: ${filer.length} av ${alla.length} provfiler.`);
  // Ett avbrott med Ctrl+C ska gå genom process.exit(), så att klustret städas.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit(1));
  const kluster = await startaKluster({ fsync: false });
  try {
    const nyckelfil = join(kluster.mapp, 'provkluster.json');
    writeFileSync(nyckelfil, JSON.stringify(await grundlagg(kluster)), { mode: 0o600 });
    const { tests } = await korProvfiler(rot, filer, { miljo: { [MILJONAMN]: nyckelfil } });
    console.log(`Databasproven är gröna: ${tests} prov i ${filer.length} filer.`);
  } catch (fel) {
    const logg = loggensFel(kluster.mapp);
    if (logg) console.error(`Databasens senaste fel (många är väntade, proven provar nekanden):\n${logg}`);
    throw fel;
  } finally {
    await kluster.stang();
  }
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (fel) {
    console.error((fel as Error).message);
    process.exitCode = 1;
  }
}
