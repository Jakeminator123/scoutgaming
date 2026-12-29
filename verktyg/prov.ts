// Kör alla provfiler: node verktyg/prov.ts [mapp]
// Prov räknas, inte bara filer: en provfil utan ett enda kört prov är ett fel, och det är också ett prov som hoppas över.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { lasImporter } from './granser.ts';

const HOPPA_OVER = new Set(['node_modules', '.next', 'dist', '.git', '.vercel', '.claude']);
const KOD = /\.(?:[cm]?[jt]s|[jt]sx)$/i;

/** Prov som får hoppas över: fil och namn, med skälet i en kommentar. */
const FAR_HOPPAS_OVER = new Set([
  // Utan basgren, alltså lokalt och på main, finns ingen PR att läsa.
  'verktyg/repo.test.ts: repot: storlek och filtyper i varje commit i PR:en',
]);

/** Mappar vars prov bara körs när en mapp anges. Formen prövas alltid, också där. */
const BARA_MED_MAPP = [
  // Proven öppnar en startad sida i datorns Chrome, och den finns inte överallt där hela körningen går.
  { mapp: 'prov/klick/startat/', kors: 'node verktyg/prov.ts prov/klick' },
];

/** Sant om filen hämtar något som skapar prov. En hjälpfil får hämta till exempel after. */
const skaparProv = (kod: string): boolean =>
  lasImporter(kod).importer.some(
    ({ mal, typ, namn }) => mal === 'node:test' && !typ && (!namn || namn.some((n) => ['test', 'it', 'describe', 'suite', 'default'].includes(n))),
  );

export function hittaProv(rot: string, start = '.'): { filer: string[]; fel: string[] } {
  const filer: string[] = [];
  const fel: string[] = [];
  const las = (mapp: string): void => {
    const fore = filer.length;
    for (const post of readdirSync(posix.join(rot, mapp), { withFileTypes: true })) {
      const sokvag = posix.join(mapp, post.name);
      if (post.isDirectory()) {
        if (!HOPPA_OVER.has(post.name) && sokvag !== 'nystart') las(sokvag);
      } else if (post.name.endsWith('.test.ts')) filer.push(sokvag);
      else if (KOD.test(post.name) && skaparProv(readFileSync(posix.join(rot, sokvag), 'utf8'))) {
        fel.push(`${sokvag} har prov men körs inte. En provfil slutar på .test.ts.`);
      }
    }
    if (posix.basename(mapp) === 'prov' && filer.length === fore) {
      fel.push(`${mapp}/ har ingen provfil. En provfil slutar på .test.ts.`);
    }
  };
  las(posix.normalize(start));
  if (filer.length === 0) fel.push(`Hittade inga provfiler i ${start}.`);
  return { filer: filer.sort(), fel };
}

/** Kör filerna, var och en i en egen process, och ger alla skäl till att körningen inte är godkänd. */
async function korProv(filer: string[]): Promise<string[]> {
  const fel: string[] = [];
  const korda = new Map(filer.map((fil) => [resolve(fil), 0]));
  const strom = run({ files: [...korda.keys()], concurrency: true });
  for (const handelse of ['test:pass', 'test:fail'] as const) {
    strom.on(handelse, ({ name, file = '', skip, todo, details }) => {
      const fil = resolve(file);
      const plats = `${relative('.', fil).replaceAll('\\', '/')}: ${name}`;
      if (skip !== undefined || todo !== undefined) {
        if (!FAR_HOPPAS_OVER.has(plats)) fel.push(`${plats}: provet hoppas över. Kör det eller ta bort det.`);
      } else if (handelse === 'test:fail') fel.push(`${plats}: rött.`);
      // Node lägger till ett eget prov med filens namn när filen inte kör något.
      else if (details.type !== 'suite' && resolve(name) !== fil) korda.set(fil, (korda.get(fil) ?? 0) + 1);
    });
  }
  strom.compose(spec).pipe(process.stdout);
  await new Promise((klar, avbruten) => strom.once('end', klar).once('error', avbruten));
  for (const [fil, antal] of korda) {
    if (antal === 0) fel.push(`${relative('.', fil).replaceAll('\\', '/')}: inget prov gick igenom. Filen saknar prov, eller så avslutas den för tidigt.`);
  }
  return fel;
}

if (import.meta.main) {
  if (process.argv.length > 3) {
    console.error('Ange högst en mapp. Utan mapp körs alla prov.');
    process.exit(1);
  }
  const start = (process.argv[2] ?? '.').replaceAll('\\', '/').replace(/\/+$/, '');
  if (!existsSync(start)) {
    console.error(`Mappen ${start} finns inte.`);
    process.exit(1);
  }
  const { filer, fel } = hittaProv(process.cwd().replaceAll('\\', '/'), start);
  let attKora = filer;
  for (const { mapp, kors } of process.argv[2] === undefined ? BARA_MED_MAPP : []) {
    const antal = attKora.filter((fil) => fil.startsWith(mapp)).length;
    if (antal === 0) continue;
    console.log(`Provfiler i ${mapp} som inte körs här: ${antal}. De körs med: ${kors}`);
    attKora = attKora.filter((fil) => !fil.startsWith(mapp));
    if (attKora.length === 0) fel.push('Hittade inga andra provfiler.');
  }
  if (fel.length === 0) fel.push(...(await korProv(attKora)));
  if (fel.length > 0) {
    console.error(`\n${fel.join('\n')}`);
    process.exitCode = 1;
  }
}
